/**
 * Writing a prepared bundle to disk.
 *
 * Installing is additive: an existing skill directory is never replaced, because
 * silently overwriting a user's hand-edited skill is the one outcome that must
 * not happen. The written SKILL.md is normalized so the harness accepts it —
 * the directory name is the identity, so a disagreeing `name:` is corrected.
 *
 * Two policies decide *where* and *how* the bundle lands:
 *
 * - the **home** picks the layout the harness scans: `~/.dsh/skills` and
 *   `<workspace>/.dsh/skills` for `dsh`, `~/.agents/skills` and
 *   `<workspace>/.agents/skills` for `agents`;
 * - the **mode** decides whether the files are written (a copy) or a directory
 *   link is created that points at the source folder (a link). A link keeps the
 *   skill and its source in one place, so editing the source edits the skill —
 *   which is wrong for a global install (the source may move) and right for a
 *   workspace install (the source is the project's own folder).
 *
 * A link can only point at something that stays put. A zip or a GitHub download
 * has no lasting source directory, so those fall back to a copy with a warning
 * instead of failing the install.
 *
 * @module dsh-plugin-manager/host/install/writer
 */

import { lstat, mkdir, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { InstallHome, InstallMode } from '../../shared/settings.js'
import type { InstallResult } from '../../shared/types.js'
import { isSkillName } from '../../shared/constants.js'
import { parseFrontmatter, serializeFrontmatter } from '../frontmatter/index.js'
import type { PreparedBundle } from './sources.js'

/** Where a bundle should land. */
export type InstallTarget = 'global' | 'workspace'

/** Input for one install. */
export interface InstallRequest {
  readonly target: InstallTarget
  readonly workspaceRoot: string | null
  readonly name: string
  readonly bundle: PreparedBundle
  readonly dshHome: string
  readonly agentsHome: string
  /** Which home layout to write into. Defaults to `dsh`. */
  readonly home?: InstallHome
  /** Copy the files or link the source directory. Defaults to `copy`. */
  readonly mode?: InstallMode
  /**
   * The absolute host directory the bundle was read from.
   *
   * Only a link install needs it: it is the target of the link. An archive or a
   * GitHub download has none, which is what makes those fall back to a copy.
   */
  readonly linkSource?: string | null
}

/** The resolved destination of one install. */
export interface InstallDestination {
  /** The skills directory that will hold the bundle. */
  readonly root: string
  /** The bundle's own directory. */
  readonly directory: string
  /** Whether the directory is a link to the source. */
  readonly linked: boolean
  /** Warnings generated while resolving (a link that had to become a copy). */
  readonly warnings: readonly string[]
}

/**
 * The skills directory for an install target.
 *
 * @param request - the install request.
 * @returns the absolute directory that holds skills of that target and home.
 */
export function destinationRoot(
  request: Pick<InstallRequest, 'target' | 'workspaceRoot' | 'dshHome' | 'agentsHome'> & {
    readonly home?: InstallHome
  },
): string {
  const home: InstallHome = request.home ?? 'dsh'
  if (request.target === 'global') {
    const base = home === 'agents' ? request.agentsHome : request.dshHome
    return path.join(base, 'skills')
  }
  if (request.workspaceRoot === null || request.workspaceRoot === '') {
    throw new Error('install: a workspace install needs a workspace')
  }
  // A workspace's agent layout lives beside its `.dsh` one; both are scanned by
  // the harness, so the choice is the user's, not ours.
  return path.join(request.workspaceRoot, home === 'agents' ? '.agents' : '.dsh', 'skills')
}

/**
 * Normalize the bundle's SKILL.md: force the directory name as `name` and make
 * sure a description survives, so the harness does not silently drop the result.
 *
 * @param files - the prepared bundle files.
 * @param name - the destination skill name.
 * @returns the rewritten file list.
 */
function normalizeSkillFile(
  files: PreparedBundle['files'],
  name: string,
): { files: PreparedBundle['files']; note: string | null } {
  const index = files.findIndex((file) => file.relativePath === 'SKILL.md')
  if (index === -1) throw new Error('install: bundle has no SKILL.md')

  const original = (files[index] as { data: Buffer }).data.toString('utf8')
  const parsed = parseFrontmatter(original)
  const declared = typeof parsed.data['name'] === 'string' ? parsed.data['name'].trim() : ''
  const description = typeof parsed.data['description'] === 'string' ? parsed.data['description'].trim() : ''

  let note: string | null = null
  if (declared !== name) note = `install: rewrote frontmatter name "${declared}" to "${name}"`

  const data: Record<string, unknown> = { ...parsed.data, name }
  if (description === '') data['description'] = `Skill ${name}`

  const rewritten = serializeFrontmatter({ data, body: parsed.body, hasFrontmatter: true })
  const next = [...files]
  next[index] = { relativePath: 'SKILL.md', data: Buffer.from(rewritten, 'utf8') }
  return { files: next, note }
}

/** Whether a directory has any entry besides hidden ones. */
async function isEmptyElsewhere(directory: string): Promise<boolean> {
  const entries = await readdir(directory).catch(() => undefined)
  if (entries === undefined) return true
  return entries.every((entry) => entry.startsWith('.'))
}

/**
 * Resolve where one install lands, applying the link policy.
 *
 * A link is only honest when the source directory will still exist later and is
 * not the destination itself. Everything else is a copy, and the reason is
 * reported as a warning rather than as a failure.
 *
 * @param request - the install request.
 * @returns the destination plus the policy warnings.
 */
export async function resolveDestination(request: InstallRequest): Promise<InstallDestination> {
  const root = destinationRoot(request)
  const directory = path.join(root, request.name)
  const wanted: InstallMode = request.mode ?? 'copy'
  const linkSource = request.linkSource ?? null
  const warnings: string[] = []

  if (wanted !== 'link') return { root, directory, linked: false, warnings }

  if (linkSource === null || linkSource === '') {
    warnings.push('install: this source has no lasting folder to link to, so it was copied instead')
    return { root, directory, linked: false, warnings }
  }

  const source = path.resolve(linkSource)
  if (source === path.resolve(directory)) {
    // Linking a folder onto itself is what a re-install of a link would try.
    warnings.push('install: the source is already the destination, so it was left as it is')
    return { root, directory, linked: false, warnings }
  }

  const info = await stat(source).catch(() => undefined)
  if (info === undefined || !info.isDirectory()) {
    warnings.push('install: the source folder is gone, so the skill was copied instead')
    return { root, directory, linked: false, warnings }
  }

  return { root, directory, linked: true, warnings }
}

/**
 * Write one link install: a directory link pointing at the source.
 *
 * @param directory - where the link is created.
 * @param source - the directory it points at.
 */
async function linkDirectory(directory: string, source: string): Promise<void> {
  await mkdir(path.dirname(directory), { recursive: true })
  // On Windows a directory link needs the flag that makes it a junction-like
  // symlink rather than a file symlink; `'junction'` is resolved by the OS, so it
  // works without developer mode, but it also requires an absolute target, which
  // `path.resolve` already gave us.
  const type = process.platform === 'win32' ? 'junction' : 'dir'
  await symlink(path.resolve(source), directory, type)
}

/**
 * Write one prepared bundle into a target root.
 *
 * @param request - what to install and where.
 * @returns what was installed or skipped, plus any warnings.
 */
export async function writeBundle(request: InstallRequest): Promise<InstallResult> {
  if (!isSkillName(request.name)) {
    throw new Error('install: name must be kebab-case')
  }

  const destination = await resolveDestination(request)
  const warnings = [...request.bundle.warnings, ...destination.warnings]

  // `lstat` first: a link whose target was deleted fails `stat`, and treating
  // that as "nothing there" would make the link creation fail with EEXIST.
  const link = await lstat(destination.directory).catch(() => undefined)
  const existing = await stat(destination.directory).catch(() => undefined)
  if (link !== undefined && existing === undefined) {
    // A dangling link is a leftover of an install whose source moved. Replacing
    // it cannot destroy a skill, because a link holds none of its own files.
    await rm(destination.directory, { force: true })
  } else if (existing !== undefined) {
    // An empty directory left behind by a failed write is reusable; anything
    // else is a real skill and must not be replaced.
    if (!(existing.isDirectory() && (await isEmptyElsewhere(destination.directory)))) {
      return { installed: [], skipped: [{ name: request.name, reason: 'exists' }], warnings: [] }
    }
    await rm(destination.directory, { recursive: true, force: true })
  }

  if (destination.linked) {
    const source = request.linkSource
    if (source === undefined || source === null) throw new Error('install: a link install needs a source folder')
    await linkDirectory(destination.directory, source)
    // A link cannot be renamed from here: rewriting its SKILL.md would edit the
    // user's own folder, which is the one thing a link install must not do. The
    // harness takes the directory as the identity, so the skill still works; the
    // mismatch is only worth mentioning.
    const sourceName = path.basename(path.resolve(source))
    if (sourceName !== request.name) {
      warnings.push(
        `install: linked as "${request.name}" but SKILL.md still lives in "${sourceName}"; the link was not rewritten`,
      )
    }
    return {
      installed: [{ name: request.name, path: path.join(destination.directory, 'SKILL.md') }],
      skipped: [],
      warnings,
    }
  }

  const { files, note } = normalizeSkillFile(request.bundle.files, request.name)
  if (note !== null) warnings.push(note)

  await mkdir(destination.directory, { recursive: true })
  for (const file of files) {
    // Defend against a crafted archive path that survived validation.
    const target = path.resolve(destination.directory, file.relativePath)
    if (
      !target.startsWith(path.resolve(destination.directory) + path.sep)
      && target !== path.resolve(destination.directory)
    ) {
      throw new Error(`install: refusing to write outside the bundle: ${file.relativePath}`)
    }
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, file.data)
  }

  return {
    installed: [{ name: request.name, path: path.join(destination.directory, 'SKILL.md') }],
    skipped: [],
    warnings,
  }
}
