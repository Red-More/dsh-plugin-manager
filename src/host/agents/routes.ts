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
import { isAgentName } from '../../shared/agent-constants.js'
import type { AgentCategory, AgentDetail, AgentsPayload } from '../../shared/agent-types.js'
import type { Route } from '../routes/index.js'
import { RouteError, isLoopbackRequest, messageOf, queryParam, readJsonBody, writeJson } from '../routes/http.js'
import type { AgentCatalog } from './catalog.js'
import type { AgentStore } from './store.js'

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
 * Whether a body-bearing request declares a JSON content type.
 *
 * A cross-site "simple" POST with `text/plain` is not preflighted by the
 * browser, so the declared media type is the only thing refusing it before the
 * body is parsed.
 */
function hasJsonContentType(request: IncomingMessage): boolean {
  const header = request.headers['content-type']
  if (typeof header !== 'string') return false
  const mediaType = header.split(';', 1)[0]?.trim().toLowerCase() ?? ''
  return mediaType === 'application/json' || mediaType.endsWith('+json')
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
    if (!isLoopbackRequest(request)) {
      writeJson(response, 403, { error: 'forbidden: this route only accepts local same-origin requests' })
      return
    }
    const method = (request.method ?? 'GET').toUpperCase()
    if (method !== 'GET' && method !== 'HEAD' && !hasJsonContentType(request)) {
      writeJson(response, 403, { error: 'forbidden: a JSON content type is required' })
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
      // Draft validation failures are the user's to fix, not a server fault.
      throw new RouteError(400, messageOf(error))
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
      const message = messageOf(error)
      throw new RouteError(message.includes('未找到') ? 404 : 400, message)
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
      const message = messageOf(error)
      throw new RouteError(message.includes('未找到') ? 404 : 400, message)
    }
  })

  const table: Array<{ path: string; handler: Route['handler'] }> = [
    { path: ROUTES.agents, handler: list },
    { path: ROUTES.agentRead, handler: read },
    { path: ROUTES.agentSave, handler: save },
    { path: ROUTES.agentDelete, handler: remove },
    { path: ROUTES.agentCopy, handler: copy },
  ]

  return table.map((route) => ({
    kind: 'exact' as const,
    path: route.path,
    auth: 'anonymous' as const,
    handler: route.handler,
  }))
}
