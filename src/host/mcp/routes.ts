/**
 * HTTP routes for the self-owned MCP module.
 *
 * Every route reads or mutates the plugin's repository and its own config
 * files (`mcp.json` / `.agent/mcp.json`). None of them calls the official
 * Connectors service, the official MCP manager, or the profile configuration.
 *
 * @module dsh-plugin-manager/host/mcp/routes
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { JSON_BODY_MAX, ROUTES } from '../../shared/constants.js'
import { MCP_BODY_MAX, MCP_NAME_MAX, isMcpName } from '../../shared/mcp-constants.js'
import type { McpDefinition } from '../../shared/mcp-types.js'
import type { Route } from '../routes/index.js'
import {
  RouteError,
  isLoopbackRequest,
  messageOf,
  queryParam,
  readJsonBody,
  writeJson,
} from '../routes/http.js'
import { normalizeDefinition } from './definition.js'
import type { McpManager } from './manager.js'

/** Everything the MCP routes need. */
export interface McpRouteDeps {
  readonly manager: McpManager
  /** Resolves once the initial repository/config load settled. */
  readonly ready: Promise<void>
  /** The workspace shown when a caller names none. */
  readonly defaultWorkspace: () => string
  /** Whether the MCP module is switched on in settings. */
  readonly enabled?: (() => boolean) | undefined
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
async function resolveWorkspace(deps: McpRouteDeps, raw: unknown): Promise<string> {
  const explicit = asWorkspace(raw)
  if (explicit !== undefined) return explicit
  return deps.defaultWorkspace()
}

/** Build the MCP route table. */
export function createMcpRoutes(deps: McpRouteDeps): Route[] {
  const wrap = (
    handler: (request: IncomingMessage, response: ServerResponse, url: URL) => Promise<void>,
  ): Route['handler'] => async (request, response) => {
    if (!isLoopbackRequest(request)) {
      writeJson(response, 403, { error: 'forbidden: this route only accepts local same-origin requests' })
      return
    }
    if (deps.enabled !== undefined && !deps.enabled()) {
      writeJson(response, 403, { error: 'the MCP module is disabled in settings' })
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

  const readBody = async (request: IncomingMessage, limit = MCP_BODY_MAX): Promise<Record<string, unknown>> => {
    const body = await readJsonBody(request, limit)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    return body
  }

  const definitionOfBody = (body: Record<string, unknown>): McpDefinition => {
    const definition = normalizeDefinition(body['definition'])
    if (definition === null) throw new RouteError(400, 'the definition is incomplete for its transport')
    return definition
  }

  const list = wrap(async (_request, response, url) => {
    await deps.ready
    const workspace = await resolveWorkspace(deps, queryParam(url.searchParams, 'workspace'))
    writeJson(response, 200, await deps.manager.list(workspace))
  })

  const save = wrap(async (request, response) => {
    const body = await readBody(request)
    const name = typeof body['name'] === 'string' ? body['name'].trim() : ''
    if (!isMcpName(name)) {
      throw new RouteError(400, `name must match [A-Za-z0-9_-] and be at most ${MCP_NAME_MAX} characters`)
    }
    const definition = definitionOfBody(body)
    const scope = body['scope'] === 'workspace' ? 'workspace' : 'global'
    const workspace = scope === 'workspace' ? await resolveWorkspace(deps, body['workspace']) : undefined
    const original = typeof body['original'] === 'string' && body['original'].trim() !== ''
      ? body['original'].trim()
      : undefined
    await deps.ready
    const result = await deps.manager.save({
      name,
      description: typeof body['description'] === 'string' ? body['description'] : '',
      definition,
      scope,
      ...(workspace === undefined ? {} : { workspace }),
      ...(original === undefined ? {} : { original }),
    })
    if (!result.ok) throw new RouteError(409, result.error)
    writeJson(response, 200, { name: result.name })
  })

  const remove = wrap(async (request, response) => {
    const body = await readBody(request)
    const name = typeof body['name'] === 'string' ? body['name'].trim() : ''
    if (!isMcpName(name)) throw new RouteError(400, 'name must be a legal server name')
    const workspace = asWorkspace(body['workspace'])
    await deps.ready
    const result = await deps.manager.remove(name, workspace)
    if (!result.ok) throw new RouteError(result.error === 'no such MCP server' ? 404 : 400, result.error ?? 'remove failed')
    writeJson(response, 200, { ok: true, name, removed: result.removed })
  })

  const setGlobal = wrap(async (request, response) => {
    if (request.method !== 'POST') throw new RouteError(405, 'POST is required')
    const body = await readBody(request, JSON_BODY_MAX)
    if (typeof body['enabled'] !== 'boolean') throw new RouteError(400, 'enabled must be a boolean')
    await deps.ready
    const result = await deps.manager.setGlobal(body['enabled'])
    writeJson(response, 200, {
      ok: true,
      enabled: result.enabled,
      servers: result.servers,
      globalEnabled: deps.manager.globalEnabled(),
    })
  })

  const setWorkspace = wrap(async (request, response) => {
    const body = await readBody(request)
    const name = typeof body['name'] === 'string' ? body['name'].trim() : ''
    if (!isMcpName(name)) throw new RouteError(400, 'name must be a legal server name')
    if (typeof body['enabled'] !== 'boolean') throw new RouteError(400, 'enabled must be a boolean')
    const workspace = await resolveWorkspace(deps, body['workspace'])
    await deps.ready
    try {
      const result = await deps.manager.setWorkspace(workspace, name, body['enabled'])
      writeJson(response, 200, {
        ok: true,
        workspace: result.workspace,
        name: result.name,
        enabled: result.enabled,
        fileExists: result.fileExists,
        entries: result.entries,
      })
    } catch (error) {
      throw new RouteError(400, messageOf(error))
    }
  })

  const clearWorkspace = wrap(async (request, response) => {
    const body = await readBody(request, JSON_BODY_MAX)
    const workspace = await resolveWorkspace(deps, body['workspace'])
    await deps.ready
    try {
      const result = await deps.manager.clearWorkspace(workspace)
      writeJson(response, 200, { ok: true, workspace: result.workspace, deleted: result.deleted })
    } catch (error) {
      throw new RouteError(400, messageOf(error))
    }
  })

  const probe = wrap(async (request, response) => {
    const body = await readBody(request)
    const name = typeof body['name'] === 'string' ? body['name'].trim() : ''
    if (!isMcpName(name)) throw new RouteError(400, 'name must be a legal server name')
    const definition = definitionOfBody(body)
    await deps.ready
    writeJson(response, 200, await deps.manager.probe(name, definition))
  })

  const reconnect = wrap(async (request, response) => {
    const body = await readBody(request, JSON_BODY_MAX)
    const name = typeof body['name'] === 'string' ? body['name'].trim() : ''
    if (!isMcpName(name)) throw new RouteError(400, 'name must be a legal server name')
    await deps.ready
    await deps.manager.reconnect(name)
    writeJson(response, 200, { ok: true, name })
  })

  const config = wrap(async (_request, response, url) => {
    await deps.ready
    const workspace = await resolveWorkspace(deps, queryParam(url.searchParams, 'workspace'))
    writeJson(response, 200, await deps.manager.config(workspace))
  })

  const table: Array<{ path: string; handler: Route['handler'] }> = [
    { path: ROUTES.mcpList, handler: list },
    { path: ROUTES.mcpSave, handler: save },
    { path: ROUTES.mcpDelete, handler: remove },
    { path: ROUTES.mcpSetGlobal, handler: setGlobal },
    { path: ROUTES.mcpSetWorkspace, handler: setWorkspace },
    { path: ROUTES.mcpClearWorkspace, handler: clearWorkspace },
    { path: ROUTES.mcpProbe, handler: probe },
    { path: ROUTES.mcpReconnect, handler: reconnect },
    { path: ROUTES.mcpConfig, handler: config },
  ]
  return table.map((route) => ({
    kind: 'exact' as const,
    path: route.path,
    auth: 'anonymous' as const,
    handler: route.handler,
  }))
}
