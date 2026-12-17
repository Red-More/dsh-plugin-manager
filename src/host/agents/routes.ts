/**
 * The `/agents`, `/agent*` route handlers.
 *
 * They follow the skill and MCP route modules exactly: same prefix, same
 * loopback fence, same `RouteError` shape, same `{ error }` reply. The agent
 * module owns its own table for the same reason the MCP module does: a skill
 * write must never touch a card, and an agent card is not a skill.
 *
 * The list route never carries a prompt body. Only `GET /agent` returns one,
 * for the one card being previewed or edited.
 *
 * @module dsh-plugin-manager/host/agents/routes
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { JSON_BODY_MAX, ROUTES } from '../../shared/constants.js'
import { agentOverrideKey, isAgentName } from '../../shared/agent-constants.js'
import type { AgentCategory, AgentDetail, AgentsPayload } from '../../shared/agent-types.js'
import { canonicalWorkspaceRoot } from '../store/override-store.js'
import type { OverrideStore } from '../store/override-store.js'
import type { Lifecycle } from '../lifecycle.js'
import type { Route } from '../routes/index.js'
import { RouteError, isLoopbackRequest, messageOf, queryParam, readJsonBody, writeJson } from '../routes/http.js'
import type { AgentCatalog } from './catalog.js'
import { AgentStoreError, type AgentStore } from './store.js'

/** Everything the agent route handlers need. */
export interface AgentRouteDeps {
  readonly catalog: AgentCatalog
  readonly store: AgentStore
  /**
   * Whether delegation is wired right now.
   *
   * A getter rather than a boolean: the tools and subagent services activate on
   * their own schedule, so the answer at route-registration time is not the
   * answer the panel asks for later.
   */
  readonly delegationReady: () => boolean
  /** Why delegation is off, when it is; shown to the user verbatim. */
  readonly delegationNotes?: () => readonly string[]
  /** The workspace shown when a caller names none. */
  readonly defaultWorkspace: () => string
  readonly warn: (message: unknown) => void
  /** The shared override store, for the workspace layer. */
  readonly overrides?: OverrideStore | undefined
  /** The workspace lifecycle, for the paused/restore state shared by all modules. */
  readonly lifecycle?: Lifecycle | undefined
  /** Whether the agents module is switched on in settings. */
  readonly enabled?: (() => boolean) | undefined
}

/** Resolve an absolute workspace from a caller-supplied value. */
function asWorkspace(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.trim() === '') return undefined
  const value = raw.trim()
  if (!path.isAbsolute(value)) return undefined
  return path.resolve(value)
}

/** Resolve the workspace for a call: explicit wins, else the default. */
async function resolveWorkspace(deps: AgentRouteDeps, raw: unknown): Promise<string> {
  const explicit = asWorkspace(raw)
  if (explicit !== undefined) return explicit
  return deps.defaultWorkspace()
}

/** Read an optional trimmed string field from a request body. */
function optionalField(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key]
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

/**
 * Map a store error to the status the route should answer with.
 *
 * Validation failures are the user's to fix (400), a missing card is 404, an
 * existing destination is a conflict (409), a read-only source is forbidden
 * (403), and anything else — a filesystem failure during the write — stays a
 * server fault (500) instead of being reported as bad input.
 */
function statusOf(error: AgentStoreError): number {
  switch (error.code) {
    case 'invalid':
      return 400
    case 'not-found':
      return 404
    case 'conflict':
      return 409
    case 'read-only':
      return 403
    default:
      return 500
  }
}

/**
 * Build the agent route table.
 *
 * @param deps - the catalog, the store and host hooks.
 * @returns every agent route the plugin registers.
 */
export function createAgentRoutes(deps: AgentRouteDeps): Route[] {
  /** Wrap a handler so thrown errors become consistent JSON replies. */
  const wrap = (
    handler: (request: IncomingMessage, response: ServerResponse, url: URL) => Promise<void>,
  ): Route['handler'] => async (request, response) => {
    // These routes write files in the user's workspace and home. `anonymous`
    // means the shell's local origin may call them without a session, not that
    // any cross-site page in the user's browser may.
    // `isLoopbackRequest` also enforces the JSON content-type rule for
    // body-bearing methods, so there is no second local copy of that check.
    if (!isLoopbackRequest(request)) {
      writeJson(response, 403, { error: 'forbidden: this route only accepts local same-origin requests' })
      return
    }
    if (deps.enabled !== undefined && !deps.enabled()) {
      writeJson(response, 403, { error: 'the agents module is disabled in settings' })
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

  const list = wrap(async (_request, response, url) => {
    const workspace = await resolveWorkspace(deps, queryParam(url.searchParams, 'workspace'))
    // Override keys and the paused check use one canonical spelling.
    const scope = await canonicalWorkspaceRoot(workspace)
    const paused = deps.lifecycle?.isPaused(scope) === true
    if (paused) deps.catalog.invalidate(workspace)
    // Reading the panel is the user asking for the truth, so drop a stale cache
    // for this workspace first: a card edited in another window must show up
    // on refresh, while other workspaces keep their scans.
    deps.catalog.invalidate(workspace)
    const merged = await deps.catalog.inspectFor(workspace)
    const payload: AgentsPayload = {
      workspace,
      cards: merged.cards,
      warnings: merged.warnings,
      shadowedCount: merged.shadowedCount,
      delegationReady: deps.delegationReady(),
      ...(deps.delegationNotes === undefined ? {} : { delegationNotes: deps.delegationNotes() }),
      ...(deps.lifecycle === undefined ? {} : { restorable: deps.lifecycle.restorable(scope) }),
    }
    writeJson(response, 200, payload)
  })

  const read = wrap(async (_request, response, url) => {
    const name = queryParam(url.searchParams, 'name')
    if (name === undefined || !isAgentName(name)) throw new RouteError(400, 'name must be kebab-case')
    const workspace = await resolveWorkspace(deps, queryParam(url.searchParams, 'workspace'))

    const merged = await deps.catalog.inspectFor(workspace)
    const card = merged.cards.find((candidate) => candidate.name === name && candidate.shadowedBy === null)
    if (card === undefined) throw new RouteError(404, `no agent named "${name}"`)

    // The detail route is the one place a body may cross this boundary.
    const body = await deps.catalog.bodyOf(workspace, name)
    if (body === undefined) throw new RouteError(404, `cannot read the body of "${name}"`)
    const detail: AgentDetail = { ...card, body }
    writeJson(response, 200, detail)
  })

  const save = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')

    const name = String(body['name'] ?? '')
    if (!isAgentName(name)) throw new RouteError(400, 'name must be kebab-case')

    const scope: AgentCategory = body['scope'] === 'global' ? 'global' : 'workspace'
    const description = String(body['description'] ?? '').trim()
    if (description === '') throw new RouteError(400, 'description is required')

    const workspace = await resolveWorkspace(deps, body['workspace'])
    try {
      const result = await deps.store.save(scope, workspace, {
        name,
        description,
        whenToUse: optionalField(body, 'whenToUse'),
        model: optionalField(body, 'model'),
        team: body['team'] === true,
        members: optionalField(body, 'members'),
        body: String(body['body'] ?? ''),
        existingPath: optionalField(body, 'existingPath'),
      })
      writeJson(response, 200, result)
    } catch (error) {
      if (error instanceof AgentStoreError) throw new RouteError(statusOf(error), error.message)
      throw error
    }
  })

  const remove = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const name = String(body['name'] ?? '')
    if (!isAgentName(name)) throw new RouteError(400, 'name must be kebab-case')

    const workspace = await resolveWorkspace(deps, body['workspace'])
    try {
      const result = await deps.store.remove(workspace, name)
      writeJson(response, 200, result)
    } catch (error) {
      if (error instanceof AgentStoreError) throw new RouteError(statusOf(error), error.message)
      throw error
    }
  })

  const copy = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const name = String(body['name'] ?? '')
    if (!isAgentName(name)) throw new RouteError(400, 'name must be kebab-case')
    const scope: AgentCategory = body['scope'] === 'global' ? 'global' : 'workspace'

    const workspace = await resolveWorkspace(deps, body['workspace'])
    try {
      const result = await deps.store.copy(workspace, name, scope)
      writeJson(response, 200, result)
    } catch (error) {
      if (error instanceof AgentStoreError) throw new RouteError(statusOf(error), error.message)
      throw error
    }
  })

  /**
   * Flip the global layer of one card.
   *
   * Matches `/set-global` and `/mcp/set-global`: the card's own frontmatter is
   * written and the workspace override for the workspace in view is cleared, so
   * a leftover override never keeps deciding the row.
   */
  const setGlobal = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const name = String(body['name'] ?? '')
    if (!isAgentName(name)) throw new RouteError(400, 'name must be kebab-case')
    const enabled = body['enabled']
    if (typeof enabled !== 'boolean') throw new RouteError(400, 'expected { name, enabled }')

    const workspace = await resolveWorkspace(deps, body['workspace'])
    const scope = await canonicalWorkspaceRoot(workspace)
    if (deps.lifecycle?.isPaused(scope) === true) {
      throw new RouteError(409, 'this workspace has a retired configuration; restore or discard it first')
    }
    try {
      const result = await deps.store.setGlobal(workspace, name, enabled)
      if (deps.overrides !== undefined) {
        await deps.overrides.set(scope, agentOverrideKey(name), 'default')
      }
      writeJson(response, 200, { ok: true, ...result, workspace })
    } catch (error) {
      if (error instanceof AgentStoreError) throw new RouteError(statusOf(error), error.message)
      throw error
    }
  })

  /**
   * Write or clear the workspace layer of one card.
   *
   * A retired configuration is paused until the user answers; writing now would
   * create an override nobody can see take effect.
   */
  const setOverride = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const name = String(body['name'] ?? '')
    if (!isAgentName(name)) throw new RouteError(400, 'name must be kebab-case')
    const override = body['override']
    if (override !== 'enabled' && override !== 'disabled' && override !== 'default') {
      throw new RouteError(400, "expected override: 'enabled' | 'disabled' | 'default'")
    }
    if (deps.overrides === undefined) throw new RouteError(503, 'the override store is unavailable in this composition')

    const workspace = await resolveWorkspace(deps, body['workspace'])
    const scope = await canonicalWorkspaceRoot(workspace)
    if (deps.lifecycle?.isPaused(scope) === true) {
      throw new RouteError(409, 'this workspace has a retired configuration; restore or discard it first')
    }
    await deps.overrides.set(scope, agentOverrideKey(name), override)
    deps.catalog.invalidate(workspace)
    writeJson(response, 200, { ok: true, name, override, workspace })
  })

  const table: Array<{ path: string; handler: Route['handler'] }> = [
    { path: ROUTES.agents, handler: list },
    { path: ROUTES.agentRead, handler: read },
    { path: ROUTES.agentSave, handler: save },
    { path: ROUTES.agentDelete, handler: remove },
    { path: ROUTES.agentCopy, handler: copy },
    { path: ROUTES.agentSetGlobal, handler: setGlobal },
    { path: ROUTES.agentSetOverride, handler: setOverride },
  ]

  return table.map((route) => ({
    kind: 'exact' as const,
    path: route.path,
    auth: 'anonymous' as const,
    handler: route.handler,
  }))
}
