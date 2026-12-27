/**
 * The `/rules`, `/rule*` route handlers.
 *
 * They follow the skill, MCP and agent route modules exactly: same prefix,
 * same loopback fence, same `RouteError` shape, same `{ error }` reply. The
 * rules module owns its own table for the same reason the others do: a rule
 * write must never touch a skill, a server definition or an agent card.
 *
 * The list route never carries a rule body. Only `GET /rule` returns one, for
 * the one rule being previewed or edited.
 *
 * @module dsh-plugin-manager/host/rules/routes
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { JSON_BODY_MAX, ROUTES } from '../../shared/constants.js'
import { RULES_BUDGET_BYTES, isRuleName, ruleOverrideKey } from '../../shared/rules-constants.js'
import type { RuleDetail, RuleMode, RulesPayload } from '../../shared/rules-types.js'
import { isRuleMode } from '../../shared/rules-types.js'
import { RouteError, isLoopbackRequest, messageOf, queryParam, readJsonBody, writeJson } from '../routes/http.js'
import type { Route } from '../routes/index.js'
import { canonicalWorkspaceRoot } from '../store/override-store.js'
import type { OverrideStore } from '../store/override-store.js'
import type { Lifecycle } from '../lifecycle.js'
import type { RulesRead } from './catalog.js'
import { RuleStoreError, type RuleStore } from './store.js'

/** Everything the rule route handlers need. */
export interface RuleRouteDeps {
  /** Read the rules in scope for one workspace. */
  readonly read: (workspaceRoot: string) => Promise<RulesRead>
  /** The workspace shown when a caller names none. */
  readonly defaultWorkspace: () => string
  /**
   * The directory one session works in, when a caller names a session.
   *
   * The mention menu asks for the rules of *its* session, and a session's
   * directory is not the panel's workspace: a user can have the panel open on
   * one project while a chat runs in another.
   */
  readonly cwdOfSession?: ((sessionId: string) => string | null) | undefined
  /** The global rules directory, reported so the panel can name it. */
  readonly globalDir: string
  /** The write side for one workspace; a write is always scoped to a directory. */
  readonly storeFor: (workspaceRoot: string) => RuleStore
  /** Whether the rules module is switched on in settings. */
  readonly enabled?: (() => boolean) | undefined
  /** Whether the module can inject at all in this composition. */
  readonly injectionReady: () => boolean
  /** Why injection is unavailable, shown to the user verbatim. */
  readonly injectionNotes: () => readonly string[]
  /** Whether the on-demand loader tool is registered. */
  readonly loaderReady: () => boolean
  /** Why the loader tool is unavailable, shown to the user verbatim. */
  readonly loaderNotes: () => readonly string[]
  /** Ceiling on one injected frame, in bytes. */
  readonly budgetBytes?: number
  /** The shared override store, for the workspace layer. */
  readonly overrides?: OverrideStore | undefined
  /** The workspace lifecycle, for the paused state shared by all modules. */
  readonly lifecycle?: Lifecycle | undefined
  readonly warn: (message: unknown) => void
}

/** Resolve an absolute workspace from a caller-supplied value. */
function asWorkspace(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.trim() === '') return undefined
  const value = raw.trim()
  if (!path.isAbsolute(value)) return undefined
  return path.resolve(value)
}

/** Map a store error to the status the route should answer with. */
function statusOf(error: RuleStoreError): number {
  switch (error.code) {
    case 'invalid':
      return 400
    case 'not-found':
      return 404
    case 'conflict':
      return 409
    default:
      return 500
  }
}

/**
 * Build the rule route table.
 *
 * @param deps - the read, the store and host hooks.
 * @returns every rule route the plugin registers.
 */
export function createRuleRoutes(deps: RuleRouteDeps): Route[] {
  /** Wrap a handler so thrown errors become consistent JSON replies. */
  const wrap = (
    handler: (request: IncomingMessage, response: ServerResponse, url: URL) => Promise<void>,
  ): Route['handler'] => async (request, response) => {
    // These routes write files in the user's workspace and home. `anonymous`
    // means the shell's local origin may call them without a session, not that
    // any cross-site page in the user's browser may.
    if (!isLoopbackRequest(request)) {
      writeJson(response, 403, { error: 'forbidden: this route only accepts local same-origin requests' })
      return
    }
    if (deps.enabled !== undefined && !deps.enabled()) {
      writeJson(response, 403, { error: 'the rules module is disabled in settings' })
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

  /** The workspace for a call: explicit wins, else the default. */
  const resolveWorkspace = (raw: unknown): string => asWorkspace(raw) ?? deps.defaultWorkspace()

  /** The directory a call reads rules for: an explicit workspace, else a session's, else the default. */
  const resolveDirectory = (workspace: unknown, session: unknown): string => {
    const explicit = asWorkspace(workspace)
    if (explicit !== undefined) return explicit
    if (typeof session === 'string' && session !== '' && deps.cwdOfSession !== undefined) {
      const fromSession = deps.cwdOfSession(session)
      if (fromSession !== null && fromSession !== '') return fromSession
    }
    return deps.defaultWorkspace()
  }

  const list = wrap(async (_request, response, url) => {
    await deps.lifecycle?.run()
    const workspace = resolveDirectory(
      queryParam(url.searchParams, 'workspace'),
      queryParam(url.searchParams, 'session'),
    )
    const read = await deps.read(workspace)
    const payload: RulesPayload = {
      workspace,
      rules: read.rules.map((rule) => rule.row),
      warnings: read.warnings,
      globalDir: deps.globalDir,
      projectRoot: read.projectRoot,
      totalBytes: read.rules.reduce((sum, rule) => sum + rule.row.bytes, 0),
      budgetBytes: deps.budgetBytes ?? RULES_BUDGET_BYTES,
      injectionReady: deps.injectionReady(),
      injectionNotes: deps.injectionNotes(),
      loaderReady: deps.loaderReady(),
      loaderNotes: deps.loaderNotes(),
      ...(deps.lifecycle === undefined
        ? {}
        : { restorable: deps.lifecycle.restorable(await canonicalWorkspaceRoot(workspace)) }),
    }
    writeJson(response, 200, payload)
  })

  const read = wrap(async (_request, response, url) => {
    const rulePath = queryParam(url.searchParams, 'path')
    if (rulePath === undefined) throw new RouteError(400, 'expected ?path=')
    const workspace = resolveWorkspace(queryParam(url.searchParams, 'workspace'))
    const found = (await deps.read(workspace)).rules.find((rule) => rule.ref.path === path.resolve(rulePath))
    if (found === undefined) throw new RouteError(404, `no rule at "${rulePath}"`)
    const detail: RuleDetail = { ...found.row, body: found.parsed.body, frontmatter: found.parsed.frontmatter }
    writeJson(response, 200, detail)
  })

  const save = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')

    const name = String(body['name'] ?? '').trim()
    if (!isRuleName(name)) throw new RouteError(400, 'name must be kebab-case')
    const mode = body['mode']
    if (!isRuleMode(mode)) throw new RouteError(400, "mode must be 'always', 'smart' or 'manual'")
    const scope = body['scope']
    if (scope !== undefined && scope !== 'global' && scope !== 'project') {
      throw new RouteError(400, "scope must be 'global' or 'project'")
    }
    const rulePath = typeof body['path'] === 'string' && body['path'].trim() !== ''
      ? body['path'].trim()
      : undefined
    const scopeDir = typeof body['scopeDir'] === 'string' && body['scopeDir'].trim() !== ''
      ? body['scopeDir'].trim()
      : undefined

    try {
      const result = await deps.storeFor(resolveWorkspace(body['workspace'])).save({
        name,
        mode: mode as RuleMode,
        description: typeof body['description'] === 'string' ? body['description'] : '',
        body: String(body['body'] ?? ''),
        ...(rulePath === undefined ? {} : { existingPath: rulePath }),
        ...(scope === undefined ? {} : { scope }),
        ...(scopeDir === undefined ? {} : { scopeDir }),
        ...(typeof body['frontmatter'] === 'string' ? { frontmatter: body['frontmatter'] } : {}),
      })
      writeJson(response, 200, result)
    } catch (error) {
      if (error instanceof RuleStoreError) throw new RouteError(statusOf(error), error.message)
      throw error
    }
  })

  const remove = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const rulePath = body['path']
    if (typeof rulePath !== 'string' || rulePath.trim() === '') throw new RouteError(400, 'path is required')
    try {
      writeJson(response, 200, await deps.storeFor(resolveWorkspace(body['workspace'])).remove(rulePath.trim()))
    } catch (error) {
      if (error instanceof RuleStoreError) throw new RouteError(statusOf(error), error.message)
      throw error
    }
  })

  /** Resolve a rule by path for the two enablement routes. */
  const requireRule = async (rulePath: string, workspace: string) => {
    const found = (await deps.read(workspace)).rules.find((rule) => rule.ref.path === path.resolve(rulePath))
    if (found === undefined) throw new RouteError(404, `no rule at "${rulePath}"`)
    if (found.row.invalid) throw new RouteError(409, `the rule is invalid: ${found.row.problem ?? 'cannot be applied'}`)
    return found
  }

  /**
   * Flip the global layer of one rule.
   *
   * Mirrors `/set-global`, `/mcp/set-global` and `/agent-set-global`: the rule
   * file is rewritten and the workspace override for the workspace in view is
   * cleared, so a leftover override never keeps deciding the row.
   */
  const setGlobal = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const rulePath = typeof body['path'] === 'string' ? body['path'].trim() : ''
    if (rulePath === '') throw new RouteError(400, 'path is required')
    const enabled = body['enabled']
    if (typeof enabled !== 'boolean') throw new RouteError(400, 'expected { path, enabled }')

    const workspace = resolveWorkspace(body['workspace'])
    const scope = await canonicalWorkspaceRoot(workspace)
    if (deps.lifecycle?.isPaused(scope) === true) {
      throw new RouteError(409, 'this workspace has a retired configuration; restore or discard it first')
    }
    const existing = await requireRule(rulePath, workspace)
    try {
      const result = await deps.storeFor(workspace).setGlobal(rulePath, enabled)
      if (deps.overrides !== undefined) {
        await deps.overrides.set(scope, ruleOverrideKey(existing.parsed.name), 'default')
      }
      writeJson(response, 200, { ok: true, ...result, workspace })
    } catch (error) {
      if (error instanceof RuleStoreError) throw new RouteError(statusOf(error), error.message)
      throw error
    }
  })

  /**
   * Write or clear the workspace layer of one rule.
   *
   * A retired configuration is paused until the user answers; writing now would
   * create an override nobody can see take effect.
   */
  const setOverride = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const rulePath = typeof body['path'] === 'string' ? body['path'].trim() : ''
    if (rulePath === '') throw new RouteError(400, 'path is required')
    const override = body['override']
    if (override !== 'enabled' && override !== 'disabled' && override !== 'default') {
      throw new RouteError(400, "expected override: 'enabled' | 'disabled' | 'default'")
    }
    if (deps.overrides === undefined) throw new RouteError(503, 'the override store is unavailable in this composition')

    const workspace = resolveWorkspace(body['workspace'])
    const scope = await canonicalWorkspaceRoot(workspace)
    if (deps.lifecycle?.isPaused(scope) === true) {
      throw new RouteError(409, 'this workspace has a retired configuration; restore or discard it first')
    }
    const existing = await requireRule(rulePath, workspace)
    await deps.overrides.set(scope, ruleOverrideKey(existing.parsed.name), override)
    writeJson(response, 200, { ok: true, name: existing.parsed.name, override, workspace })
  })

  const table: Array<{ path: string; handler: Route['handler'] }> = [
    { path: ROUTES.rules, handler: list },
    { path: ROUTES.ruleRead, handler: read },
    { path: ROUTES.ruleSave, handler: save },
    { path: ROUTES.ruleDelete, handler: remove },
    { path: ROUTES.ruleSetGlobal, handler: setGlobal },
    { path: ROUTES.ruleSetOverride, handler: setOverride },
  ]

  return table.map((route) => ({
    kind: 'exact' as const,
    path: route.path,
    auth: 'anonymous' as const,
    handler: route.handler,
  }))
}
