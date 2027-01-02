/**
 * Route handlers grouped by the resource they act on.
 *
 * Each group owns one concern — reading the catalog, mutating one skill,
 * installing a new one — so a change to, say, install never touches the catalog
 * handlers. The route table at the end is the only place that knows HTTP verbs
 * and paths.
 *
 * @module dsh-plugin-manager/host/routes
 */

import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  CONTENT_MAX,
  INSTALL_BODY_MAX,
  JSON_BODY_MAX,
  ROUTES,
  VERSION,
  isSkillName,
} from '../../shared/constants.js'
import {
  isSkillSource,
  type BrowsePayload,
  type DetectPayload,
  type InstallResult,
  type OverrideMemory,
  type ReadPayload,
} from '../../shared/types.js'
import {
  installDefaultFor,
  isInstallHome,
  isInstallMode,
  parseSettingsPatch,
  type InstallDefault,
  type Settings,
} from '../../shared/settings.js'
import { frontmatterFields, parseFrontmatter, serializeFrontmatter, withModelInvocation } from '../frontmatter/index.js'
import {
  type PreparedBundle,
  destinationRoot,
  detectInGithub,
  detectInFolder,
  detectInZip,
  openFolderSource,
  openZipSource,
  prepareFromGithub,
  writeBundle,
  type SkillSource,
} from '../install/index.js'
import type { Catalog } from '../catalog.js'
import type { Cleanup } from '../cleanup.js'
import type { Lifecycle } from '../lifecycle.js'
import type { OverrideStore } from '../store/override-store.js'
import { canonicalWorkspaceRoot } from '../store/override-store.js'
import type { SettingsStore } from '../store/settings-store.js'
import {
  RouteError,
  isLoopbackRequest,
  messageOf,
  queryParam,
  readJsonBody,
  writeJson,
} from './http.js'

/** Everything the handlers need from the plugin entry. */
export interface RouteDeps {
  readonly catalog: Catalog
  readonly store: OverrideStore
  readonly storeReady: Promise<void>
  readonly settingsStore: SettingsStore
  readonly settingsReady: Promise<void>
  readonly lifecycle: Lifecycle
  readonly cleanup: Cleanup
  readonly dshHome: string
  readonly agentsHome: string
  /** The workspace the panel is showing, before an explicit override. */
  readonly defaultWorkspace: () => string
  /** Whether the skills module is switched on in settings. */
  readonly skillsEnabled?: (() => boolean) | undefined
  /** Called after preferences were saved, so host modules can react. */
  readonly onSettingsChange?: ((settings: Settings) => void) | undefined
  /** Called after workspace configuration was restored or cleaned up. */
  readonly onMcpStateChanged?: (() => void) | undefined
  /**
   * Drop every skill cache and tell observers the catalog changed.
   *
   * `/list` and `/workspaces` are the panel's "read the truth now" calls: the
   * user pressed refresh, switched page, or came back to the panel. Serving the
   * discovery cached at some earlier moment is what made the refresh button look
   * dead whenever the change happened outside this plugin.
   */
  readonly invalidate: () => void
  readonly warn: (message: unknown) => void
}

/** One registered route. */
export interface Route {
  readonly kind: 'exact'
  readonly path: string
  readonly auth: 'anonymous'
  handler(request: IncomingMessage, response: ServerResponse): Promise<void>
}

/** Resolve an absolute workspace from a caller-supplied value. */
function asWorkspace(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.trim() === '') return undefined
  const value = raw.trim()
  if (!path.isAbsolute(value)) return undefined
  return path.resolve(value)
}

/** Resolve the workspace for a call: explicit wins, else the default. */
async function resolveWorkspace(deps: RouteDeps, raw: unknown): Promise<string> {
  const explicit = asWorkspace(raw)
  if (explicit !== undefined) return explicit
  return deps.defaultWorkspace()
}

/**
 * Build the route table.
 *
 * @param deps - catalog, store and host hooks.
 * @returns every route the plugin registers.
 */
export function createRoutes(deps: RouteDeps): Route[] {
  /** Wrap a handler so thrown errors become consistent JSON replies. */
  const wrap = (
    handler: (request: IncomingMessage, response: ServerResponse, url: URL) => Promise<void>,
  ): Route['handler'] => async (request, response) => {
    // The plugin's routes are registered `anonymous` because the shell opens them
    // on its own loopback origin, not because any page may call them. Without this
    // fence a cross-site page in the user's browser could drive every write route.
    if (!isLoopbackRequest(request)) {
      writeJson(response, 403, { error: 'forbidden: this route only accepts local same-origin requests' })
      return
    }
    try {
      await handler(request, response, new URL(request.url ?? '/', 'http://localhost'))
    } catch (error) {
      if (error instanceof RouteError) {
        writeJson(response, error.status, { error: error.message })
        return
      }
      deps.warn(error)
      writeJson(response, 500, { error: messageOf(error) })
    }
  }

  /** Refuse skill-specific routes while the skills module is switched off. */
  const requireSkills = (): void => {
    if (deps.skillsEnabled !== undefined && !deps.skillsEnabled()) {
      throw new RouteError(403, 'the skills module is disabled in settings')
    }
  }

  // ------------------------------------------------------------------ catalog

  const list = wrap(async (_request, response, url) => {
    requireSkills()
    await deps.settingsReady
    // A list call is a request for the current state, not the last one this
    // process happened to compute: drop the discovery cache first.
    deps.invalidate()
    // Lazy lifecycle pass: retirement, purge and restore state are current by
    // the time the payload leaves.
    await deps.lifecycle.run()
    const workspace = await resolveWorkspace(deps, queryParam(url.searchParams, 'workspace'))
    await deps.storeReady
    writeJson(response, 200, await deps.catalog.build(workspace))
  })

  const workspaces = wrap(async (_request, response, url) => {
    requireSkills()
    await deps.settingsReady
    deps.invalidate()
    const workspace = await resolveWorkspace(deps, queryParam(url.searchParams, 'workspace'))
    writeJson(response, 200, {
      workspace,
      workspaces: await deps.catalog.workspaces(workspace),
    })
  })

  // ---------------------------------------------------------------- settings

  /**
   * Read or replace preferences.
   *
   * One path serves both verbs because the route table is addressed by path
   * only; `GET` reads, any write verb posts a validated patch.
   */
  const settings = wrap(async (request, response) => {
    await deps.settingsReady
    if (request.method === 'POST') {
      const body = await readJsonBody(request, JSON_BODY_MAX)
      if (body === null) throw new RouteError(400, 'invalid JSON body')
      const parsed = parseSettingsPatch(body)
      if (!parsed.ok) throw new RouteError(400, parsed.error)
      const saved = await deps.settingsStore.update(parsed.patch)
      deps.onSettingsChange?.(saved)
      writeJson(response, 200, saved)
      return
    }
    await deps.lifecycle.run()
    writeJson(response, 200, deps.settingsStore.get())
  })

  /**
   * Answer the restore question for one retired workspace.
   *
   * Restoring re-activates the overrides immediately; declining keeps the
   * retention countdown running and stops asking.
   */
  const restore = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const rawRoot = body['root']
    if (typeof rawRoot !== 'string' || !path.isAbsolute(rawRoot)) {
      throw new RouteError(400, 'root must be an absolute path')
    }
    const decision = body['restore']
    if (typeof decision !== 'boolean') throw new RouteError(400, 'restore must be a boolean')
    await deps.storeReady
    await deps.settingsReady
    await deps.lifecycle.decide(path.resolve(rawRoot), decision)
    deps.onMcpStateChanged?.()
    deps.invalidate()
    writeJson(response, 200, { root: path.resolve(rawRoot), restored: decision })
  })

  /**
   * Report and remove records that cannot take effect any more.
   *
   * `GET` returns the stats the settings dialog renders; `POST` deletes one
   * category and reports how many records went away.
   */
  const cleanup = wrap(async (request, response) => {
    await deps.storeReady
    await deps.settingsReady
    if (request.method === 'POST') {
      const body = await readJsonBody(request, JSON_BODY_MAX)
      if (body === null) throw new RouteError(400, 'invalid JSON body')
      const kind = body['kind']
      if (kind !== 'missing-roots' && kind !== 'stale-skills') {
        throw new RouteError(400, "kind must be 'missing-roots' or 'stale-skills'")
      }
      const result = await deps.cleanup.remove(kind)
      deps.onMcpStateChanged?.()
      deps.invalidate()
      writeJson(response, 200, result)
      return
    }
    await deps.lifecycle.run()
    writeJson(response, 200, await deps.cleanup.report())
  })

  const read = wrap(async (_request, response, url) => {
    requireSkills()
    const name = queryParam(url.searchParams, 'name')
    const skillPath = queryParam(url.searchParams, 'path')
    if (name === undefined || !isSkillName(name) || skillPath === undefined) {
      throw new RouteError(400, 'expected ?name=&path=')
    }
    const workspace = await resolveWorkspace(deps, queryParam(url.searchParams, 'workspace'))
    const skill = await deps.catalog.find(workspace, name, skillPath)
    if (skill === undefined) throw new RouteError(404, 'skill not found at that path')
    if (skill.path === null) throw new RouteError(400, 'this skill has no editable file')

    const parsed = parseFrontmatter(await readFile(skill.path, 'utf8'))
    const payload: ReadPayload = {
      name: skill.name,
      path: skill.path,
      description: skill.description,
      whenToUse: skill.whenToUse,
      content: parsed.body,
      frontmatter: frontmatterFields(parsed.data),
      fileWritable: skill.fileWritable,
      overrideWritable: skill.overrideWritable,
    }
    writeJson(response, 200, payload)
  })

  const browse = wrap(async (_request, response, url) => {
    requireSkills()
    const requested = queryParam(url.searchParams, 'path')
    const target = requested === undefined
      ? process.env['USERPROFILE'] ?? process.env['HOME'] ?? process.cwd()
      : asWorkspace(requested)
    if (target === undefined) throw new RouteError(400, 'path must be absolute')

    const info = await stat(target).catch(() => undefined)
    if (info === undefined || !info.isDirectory()) throw new RouteError(404, 'not a directory')

    const entries: Array<{ name: string; path: string }> = []
    for (const entry of await readdir(target, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        entries.push({ name: entry.name, path: path.join(target, entry.name) })
        continue
      }
      if (!entry.isSymbolicLink()) continue
      const real = await stat(path.join(target, entry.name)).catch(() => undefined)
      if (real?.isDirectory() === true) entries.push({ name: entry.name, path: path.join(target, entry.name) })
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))

    const crumbs: Array<{ name: string; path: string }> = []
    let cursor = path.resolve(target)
    for (;;) {
      crumbs.unshift({ name: path.basename(cursor) || cursor, path: cursor })
      const parent = path.dirname(cursor)
      if (parent === cursor) break
      cursor = parent
    }

    const payload: BrowsePayload = {
      path: path.resolve(target),
      crumbs,
      entries,
      hasSkill: existsSync(path.join(target, 'SKILL.md')),
    }
    writeJson(response, 200, payload)
  })

  // -------------------------------------------------------------------- skill

  /** Load one skill and insist it is writable with the given kind of edit. */
  const requireSkill = async (workspace: string, name: string, skillPath: unknown) => {
    if (!isSkillName(name)) throw new RouteError(400, 'name must be kebab-case')
    if (typeof skillPath !== 'string' || skillPath.trim() === '') {
      throw new RouteError(400, 'path is required')
    }
    const skill = await deps.catalog.find(workspace, name, skillPath)
    if (skill === undefined) throw new RouteError(404, 'skill not found at that path')
    return skill
  }

  const setGlobal = wrap(async (request, response) => {
    requireSkills()
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const { name, path: skillPath, enabled } = body
    if (typeof enabled !== 'boolean') throw new RouteError(400, 'expected { name, path, enabled }')

    const workspace = await resolveWorkspace(deps, body['workspace'])
    const skill = await requireSkill(workspace, String(name), skillPath)
    if (!skill.fileWritable || skill.path === null) throw new RouteError(400, 'this skill has no writable file')

    const text = await readFile(skill.path, 'utf8')
    await writeFile(skill.path, withModelInvocation(text, enabled), 'utf8')
    deps.invalidate()
    writeJson(response, 200, { ok: true, name: skill.name, path: skill.path, enabled })
  })

  const setOverride = wrap(async (request, response) => {
    requireSkills()
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const { name, override } = body
    if (!isSkillName(String(name))) throw new RouteError(400, 'name must be kebab-case')
    if (override !== 'enabled' && override !== 'disabled' && override !== 'default') {
      throw new RouteError(400, "expected override: 'enabled' | 'disabled' | 'default'")
    }

    const workspace = await resolveWorkspace(deps, body['workspace'])
    // Override keys are canonical; the paused check must use the same spelling.
    const scope = await canonicalWorkspaceRoot(workspace)
    // A retired configuration is paused until the user answers; writing now
    // would create an override nobody can see take effect.
    if (deps.lifecycle.isPaused(scope)) {
      throw new RouteError(409, 'this workspace has a retired configuration; restore or discard it first')
    }
    // Enabling per workspace needs a body the shadow provider can serve; it
    // historically accepted a missing file and did nothing, which looked broken.
    if (override === 'enabled') {
      const skill = await deps.catalog.find(workspace, String(name))
      if (skill === undefined) throw new RouteError(404, 'skill not found')
      if (!skill.hasFile) {
        throw new RouteError(400, 'this skill is provider-backed, so it cannot be enabled per workspace')
      }
    }

    // Remember what the row looked like, so a `disabled` override that hides a
    // provider-backed skill from the registry can still be rendered and undone.
    const memory: OverrideMemory = {}
    if (typeof body['description'] === 'string' && body['description'] !== '') {
      Object.assign(memory, { description: body['description'] })
    }
    if (typeof body['whenToUse'] === 'string' && body['whenToUse'] !== '') {
      Object.assign(memory, { whenToUse: body['whenToUse'] })
    }
    if (typeof body['provider'] === 'string' && body['provider'] !== '') {
      Object.assign(memory, { provider: body['provider'] })
    }
    if (typeof body['path'] === 'string' && body['path'] !== '') {
      Object.assign(memory, { path: body['path'] })
    }
    if (isSkillSource(body['source'])) {
      Object.assign(memory, { source: body['source'] })
    }

    await deps.storeReady
    await deps.store.set(workspace, String(name), override, memory)
    deps.invalidate()
    writeJson(response, 200, { ok: true, name, workspace, override })
  })

  const create = wrap(async (request, response) => {
    requireSkills()
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const { target, name, description, whenToUse, content } = body
    if (target !== 'global' && target !== 'workspace') throw new RouteError(400, "target must be 'global' or 'workspace'")
    if (!isSkillName(String(name))) throw new RouteError(400, 'name must be kebab-case')
    if (typeof description !== 'string' || description.trim() === '') throw new RouteError(400, 'description is required')

    const bodyText = typeof content === 'string' ? content : ''
    if (bodyText.length > CONTENT_MAX) throw new RouteError(400, `content exceeds ${CONTENT_MAX} bytes`)

    const home = body['home'] === undefined ? 'dsh' : body['home']
    if (!isInstallHome(home)) throw new RouteError(400, "home must be 'dsh' or 'agents'")

    const workspace = await resolveWorkspace(deps, body['workspace'])
    const root = destinationRoot({
      target,
      workspaceRoot: workspace,
      dshHome: deps.dshHome,
      agentsHome: deps.agentsHome,
      home,
    })
    const directory = path.join(root, String(name))
    if (existsSync(directory)) throw new RouteError(409, `skill '${String(name)}' already exists`)

    await mkdir(directory, { recursive: true })
    const data: Record<string, unknown> = { name, description: description.trim() }
    if (typeof whenToUse === 'string' && whenToUse.trim() !== '') data['whenToUse'] = whenToUse.trim()
    const text = serializeFrontmatter({
      data,
      body: bodyText === '' ? `# ${String(name)}\n\n${description.trim()}\n` : bodyText,
      hasFrontmatter: true,
    })
    const filePath = path.join(directory, 'SKILL.md')
    await writeFile(filePath, text, 'utf8')
    deps.invalidate()
    writeJson(response, 200, { ok: true, name, path: filePath, root })
  })

  const update = wrap(async (request, response) => {
    requireSkills()
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const { name, description, whenToUse, content } = body
    if (typeof description !== 'string' || description.trim() === '') throw new RouteError(400, 'description is required')
    const bodyText = typeof content === 'string' ? content : ''
    if (bodyText.length > CONTENT_MAX) throw new RouteError(400, `content exceeds ${CONTENT_MAX} bytes`)

    const workspace = await resolveWorkspace(deps, body['workspace'])
    const skill = await requireSkill(workspace, String(name), body['path'])
    if (!skill.fileWritable || skill.path === null) throw new RouteError(400, 'this skill file cannot be edited')

    const parsed = parseFrontmatter(await readFile(skill.path, 'utf8'))
    const data: Record<string, unknown> = { ...parsed.data, name: skill.name, description: description.trim() }
    if (typeof whenToUse === 'string' && whenToUse.trim() !== '') data['whenToUse'] = whenToUse.trim()
    else delete data['whenToUse']

    await writeFile(skill.path, serializeFrontmatter({ data, body: bodyText, hasFrontmatter: true }), 'utf8')
    deps.invalidate()
    writeJson(response, 200, { ok: true, name: skill.name, path: skill.path })
  })

  const remove = wrap(async (request, response) => {
    requireSkills()
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const { name } = body

    const workspace = await resolveWorkspace(deps, body['workspace'])
    const skill = await requireSkill(workspace, String(name), body['path'])
    if (!skill.hasFile) throw new RouteError(400, 'provider-backed skills cannot be deleted here')

    const target = skill.dir ?? skill.path
    if (target === null) throw new RouteError(400, 'this skill has no file to delete')

    // A linked skill is a link to a folder the user owns somewhere else, so
    // deleting it removes the link and nothing else: the source folder is not
    // ours to move or destroy.
    if (skill.linked) {
      await rm(target, { recursive: true, force: true })
      deps.invalidate()
      writeJson(response, 200, { ok: true, name: skill.name, trashed: target, unlinked: true })
      return
    }

    // Deleting moves the bundle into a sibling `.trash` folder, never destroys it.
    const trash = path.join(path.dirname(target), '.trash')
    await mkdir(trash, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const moved = path.join(trash, `${skill.name}-${stamp}`)
    await rename(target, moved)
    deps.invalidate()
    writeJson(response, 200, { ok: true, name: skill.name, trashed: moved })
  })

  // ------------------------------------------------------------------ install

  /**
   * Resolve one install's policy: the requested home/mode, or the settings
   * default for the chosen target.
   *
   * Resolving it per install rather than caching it means a change in the
   * settings dialog applies to the very next upload, which is what the setting
   * promises.
   */
  const installPolicy = (
    target: 'global' | 'workspace',
    rawHome: unknown,
    rawMode: unknown,
  ): InstallDefault => {
    if (rawHome !== undefined && !isInstallHome(rawHome)) {
      throw new RouteError(400, "home must be 'dsh' or 'agents'")
    }
    if (rawMode !== undefined && !isInstallMode(rawMode)) {
      throw new RouteError(400, "mode must be 'copy' or 'link'")
    }
    const fallback = installDefaultFor(deps.settingsStore.get(), target)
    return {
      home: isInstallHome(rawHome) ? rawHome : fallback.home,
      mode: isInstallMode(rawMode) ? rawMode : fallback.mode,
    }
  }

  /** Parse one requested install item: a source root and the name to use. */
  const installItems = (raw: unknown): Array<{ sourcePath: string; name: string }> => {
    if (!Array.isArray(raw) || raw.length === 0) return []
    const items: Array<{ sourcePath: string; name: string }> = []
    for (const entry of raw) {
      const record = typeof entry === 'object' && entry !== null ? (entry as Record<string, unknown>) : {}
      const sourcePath = typeof record['sourcePath'] === 'string' ? record['sourcePath'].trim() : ''
      const name = typeof record['name'] === 'string' ? record['name'].trim() : ''
      if (!isSkillName(name)) throw new RouteError(400, 'every install item needs a kebab-case name')
      items.push({ sourcePath, name })
    }
    return items
  }

  /**
   * Inspect a source without writing anything.
   *
   * The upload dialog asks this as soon as the user picks a source, so it can
   * show every skill the source holds and prefill their names. All three sources
   * answer the same shape, which is what lets the dialog own one list instead of
   * a form per source type. Nothing here touches disk, so a wrong path costs a
   * 400 and no cleanup.
   */
  const detect = wrap(async (request, response) => {
    requireSkills()
    await deps.settingsReady
    const body = await readJsonBody(request, INSTALL_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body, or the archive exceeds the size limit')
    const sourceType = body['sourceType']

    let scan
    try {
      if (sourceType === 'folder') {
        const folderPath = typeof body['folderPath'] === 'string' ? body['folderPath'].trim() : ''
        if (folderPath === '') throw new Error('install: no folder was provided')
        scan = await detectInFolder(folderPath, typeof body['hintName'] === 'string' ? body['hintName'] : undefined)
      } else if (sourceType === 'zip') {
        const encoded = typeof body['zipBase64'] === 'string' ? body['zipBase64'] : ''
        if (encoded === '') throw new Error('install: no archive was provided')
        scan = await detectInZip(Buffer.from(encoded, 'base64'))
      } else if (sourceType === 'github') {
        const githubUrl = typeof body['githubUrl'] === 'string' ? body['githubUrl'].trim() : ''
        if (githubUrl === '') throw new Error('install: no URL was provided')
        scan = await detectInGithub(githubUrl)
      } else {
        throw new RouteError(400, "sourceType must be 'github', 'folder' or 'zip'")
      }
    } catch (error) {
      if (error instanceof RouteError) throw error
      throw new RouteError(400, messageOf(error))
    }

    const payload: DetectPayload = {
      skills: scan.skills,
      warnings: scan.warnings,
      source: scan.source,
    }
    writeJson(response, 200, payload)
  })

  const install = wrap(async (request, response) => {
    requireSkills()
    await deps.settingsReady
    const body = await readJsonBody(request, INSTALL_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body, or the archive exceeds the size limit')
    const { target, sourceType } = body
    if (target !== 'global' && target !== 'workspace') throw new RouteError(400, "target must be 'global' or 'workspace'")
    if (sourceType !== 'github' && sourceType !== 'folder' && sourceType !== 'zip') {
      throw new RouteError(400, "sourceType must be 'github', 'folder' or 'zip'")
    }

    const workspace = await resolveWorkspace(deps, body['workspace'])
    const policy = installPolicy(target, body['home'], body['mode'])

    // Failures below are user-input problems (a bad URL, a missing folder, a
    // rejected archive), so they answer 400 with the reason rather than 500.
    let source: SkillSource | null = null
    let githubBundle: PreparedBundle | null = null
    const folderPath = typeof body['folderPath'] === 'string' ? body['folderPath'].trim() : ''
    const zipBase64 = typeof body['zipBase64'] === 'string' ? body['zipBase64'] : ''

    try {
      if (sourceType === 'github') {
        githubBundle = await prepareFromGithub(String(body['githubUrl'] ?? ''))
      } else if (sourceType === 'folder') {
        source = await openFolderSource(folderPath)
      } else {
        if (zipBase64 === '') throw new Error('install: no archive was provided')
        source = openZipSource(Buffer.from(zipBase64, 'base64'))
      }
    } catch (error) {
      throw new RouteError(400, messageOf(error))
    }

    /** Install one name from one prepared bundle. */
    const installOne = async (
      name: string,
      bundle: PreparedBundle,
      linkSource: string | null,
    ): Promise<InstallResult> =>
      writeBundle({
        target,
        workspaceRoot: workspace,
        name,
        bundle,
        dshHome: deps.dshHome,
        agentsHome: deps.agentsHome,
        home: policy.home,
        mode: policy.mode,
        linkSource,
      })

    const installed: InstallResult['installed'][number][] = []
    const skipped: InstallResult['skipped'][number][] = []
    const warnings: string[] = []
    const absorb = (result: InstallResult): void => {
      installed.push(...result.installed)
      skipped.push(...result.skipped)
      warnings.push(...result.warnings)
    }

    if (githubBundle !== null) {
      // A GitHub download has no folder to link to, so a link request degrades
      // to a copy inside the writer, with a warning.
      const name = String(body['name'] ?? '')
      if (!isSkillName(name)) throw new RouteError(400, 'name must be kebab-case')
      absorb(await installOne(name, githubBundle, null))
    } else if (source !== null) {
      const items = installItems(body['items'])
      /**
       * The folder a detected bundle lives in, resolved to a host path.
       *
       * This is what a link install points at, so it must be absolute and must
       * refer to the actual source — never the destination. A ZIP has no such
       * folder at all, which is why `linkSource` stays null for it and the
       * writer degrades the request to a copy.
       */
      const linkTargetOf = (sourcePath: string): string | null => {
        if (sourceType !== 'folder' || folderPath === '') return null
        const root = path.resolve(folderPath)
        const relative = sourcePath === '' || sourcePath === '.' ? '' : sourcePath
        return relative === '' ? root : path.join(root, relative)
      }
      try {
        if (items.length > 0) {
          for (const item of items) {
            absorb(
              await installOne(item.name, await source.prepare(item.sourcePath), linkTargetOf(item.sourcePath)),
            )
          }
        } else {
          // An older client sends one `name` and no item list; scan the source
          // and install its single bundle under that name.
          const name = String(body['name'] ?? '')
          if (!isSkillName(name)) throw new RouteError(400, 'name must be kebab-case')
          const scan = await source.scan()
          const only = scan.skills[0]
          if (only === undefined) throw new Error('install: the source contains no SKILL.md')
          absorb(await installOne(name, await source.prepare(only.dir), linkTargetOf(only.dir)))
        }
      } catch (error) {
        if (error instanceof RouteError) throw error
        throw new RouteError(400, messageOf(error))
      }
    }

    deps.invalidate()
    writeJson(response, 200, { installed, skipped, warnings } satisfies InstallResult)
  })

  // ------------------------------------------------------------------- system

  const health = wrap(async (_request, response) => {
    writeJson(response, 200, { ok: true, plugin: 'skill-manager', version: VERSION })
  })

  const table: Array<{ path: string; handler: Route['handler'] }> = [
    { path: ROUTES.health, handler: health },
    { path: ROUTES.list, handler: list },
    { path: ROUTES.workspaces, handler: workspaces },
    { path: ROUTES.settings, handler: settings },
    { path: ROUTES.restore, handler: restore },
    { path: ROUTES.cleanup, handler: cleanup },
    { path: ROUTES.read, handler: read },
    { path: ROUTES.browse, handler: browse },
    { path: ROUTES.setGlobal, handler: setGlobal },
    { path: ROUTES.setOverride, handler: setOverride },
    { path: ROUTES.create, handler: create },
    { path: ROUTES.update, handler: update },
    { path: ROUTES.delete, handler: remove },
    { path: ROUTES.install, handler: install },
    { path: ROUTES.detect, handler: detect },
  ]

  return table.map((route) => ({ kind: 'exact' as const, path: route.path, auth: 'anonymous' as const, handler: route.handler }))
}

export { messageOf } from './http.js'
