/**
 * The `/mcp/*` route handlers.
 *
 * They follow the skill routes exactly: same prefix, same loopback fence, same
 * `RouteError` shape, same `{ error }` reply. That is deliberate — one client can
 * talk to both halves with one error convention, and a failure in either module
 * reads the same in the panel.
 *
 * Every write goes through the store and then re-reconciles the runtime, so the
 * next read reports what the model actually sees rather than what was stored.
 *
 * @module dsh-plugin-manager/host/mcp/routes
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { JSON_BODY_MAX, ROUTES } from '../../shared/constants.js'
import { MCP_BODY_MAX, MCP_NAME_MAX, isMcpName, mcpOverrideKey } from '../../shared/mcp-constants.js'
import type { McpDefinition, McpScope } from '../../shared/mcp-types.js'
import type { Lifecycle } from '../lifecycle.js'
import type { RouteDeps, Route } from '../routes/index.js'
import { RouteError, queryParam, readJsonBody, writeJson } from '../routes/http.js'
import type { OverrideStore } from '../store/override-store.js'
import { canonicalWorkspaceRoot } from '../store/override-store.js'
import type { McpCatalog } from './catalog.js'
import type { McpRuntime } from './runtime.js'
import { normalizeDefinition } from './store.js'
import type { McpStore } from './store.js'

/** Everything the MCP handlers need. */
export interface McpRouteDeps {
  readonly store: McpStore
  readonly storeReady: Promise<void>
  readonly overrides: OverrideStore
  readonly catalog: McpCatalog
  readonly runtime: McpRuntime
  readonly lifecycle: Lifecycle
  /** The workspace shown when a caller names none. */
  readonly defaultWorkspace: () => string
  /** Drop every derived cache and tell observers the roster changed. */
  readonly invalidate: () => void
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

/** Read one scope value, refusing anything else. */
function scopeOf(raw: unknown): McpScope {
  if (raw === 'global' || raw === 'workspace') return raw
  throw new RouteError(400, "scope must be 'global' or 'workspace'")
}

/**
 * Build the MCP route table.
 *
 * @param deps - the store, the catalog, the runtime and host hooks.
 * @returns every MCP route the plugin registers.
 */
export function createMcpRoutes(deps: McpRouteDeps): Route[] {
  /** Wrap a handler so thrown errors become consistent JSON replies. */
  const wrap = (
    handler: (request: IncomingMessage, response: ServerResponse, url: URL) => Promise<void>,
  ): Route['handler'] => async (request, response) => {
    try {
      await handler(request, response, new URL(request.url ?? '/', 'http://localhost'))
    } catch (error) {
      if (error instanceof RouteError) {
        writeJson(response, error.status, { error: error.message })
        return
      }
      deps.warn(error)
      writeJson(response, 500, { error: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * Reconcile after a write.
   *
   * The runtime has to be brought in line before the reply leaves, otherwise the
   * panel's immediate re-read would report the state before the change.
   */
  const settle = async (): Promise<void> => {
    deps.invalidate()
    try {
      await deps.runtime.reconcile()
    } catch (error) {
      deps.warn(`mcp: reconcile failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const list = wrap(async (_request, response, url) => {
    await deps.storeReady
    // A list call is a request for the current state: reconcile first so a
    // definition edited outside this panel is reflected.
    await deps.lifecycle.run()
    const workspace = await resolveWorkspace(deps, queryParam(url.searchParams, 'workspace'))
    await deps.runtime.reconcile()
    writeJson(response, 200, await deps.catalog.build(workspace))
  })

  const save = wrap(async (request, response) => {
    const body = await readJsonBody(request, MCP_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const name = typeof body['name'] === 'string' ? body['name'].trim() : ''
    if (!isMcpName(name)) {
      throw new RouteError(400, `name must match [A-Za-z0-9_-] and be at most ${MCP_NAME_MAX} characters`)
    }
    const scope = scopeOf(body['scope'])
    const definition = normalizeDefinition(body['definition'])
    if (definition === null) throw new RouteError(400, 'the definition is incomplete for its transport')
    const workspace = scope === 'workspace' ? await resolveWorkspace(deps, body['workspace']) : undefined
    if (scope === 'workspace' && workspace !== undefined) {
      const canonical = await canonicalWorkspaceRoot(workspace)
      if (deps.lifecycle.isPaused(canonical)) {
        throw new RouteError(409, 'this workspace has a retired configuration; restore or discard it first')
      }
    }

    await deps.storeReady
    const result = await deps.store.save({
      ...(typeof body['original'] === 'string' && body['original'] !== '' ? { original: body['original'] } : {}),
      name,
      description: typeof body['description'] === 'string' ? body['description'] : '',
      definition,
      scope,
      ...(workspace !== undefined ? { workspaceRoot: workspace } : {}),
    })
    if (!result.ok) throw new RouteError(409, result.error)

    // An edited definition may need a fresh connection; a rename needs the old
    // instance gone. Restarting is cheap and always correct.
    if (typeof body['original'] === 'string' && body['original'] !== '' && body['original'] !== name) {
      await deps.runtime.restart(String(body['original']))
    }
    await settle()
    writeJson(response, 200, { name: result.record.name })
  })

  const remove = wrap(async (request, response) => {
    const body = await readJsonBody(request, MCP_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const name = typeof body['name'] === 'string' ? body['name'].trim() : ''
    if (!isMcpName(name)) throw new RouteError(400, 'name must be a legal server name')

    await deps.storeReady
    if (!deps.store.has(name)) throw new RouteError(404, 'no such MCP server')
    const record = deps.store.get(name)

    // Deleting a definition must also drop the workspace layer that pointed at it,
    // or a later definition with the same name would inherit a stale override.
    if (record !== undefined && record.workspaceRoot !== null) {
      await deps.overrides.set(record.workspaceRoot, mcpOverrideKey(name), 'default')
    }
    for (const root of deps.overrides.all()) {
      if (root.name !== mcpOverrideKey(name)) continue
      await deps.overrides.set(root.workspaceRoot, mcpOverrideKey(name), 'default')
    }
    await deps.store.remove(name)
    await deps.runtime.reconcile()
    await settle()
    writeJson(response, 200, { ok: true, name })
  })

  const setGlobal = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const name = typeof body['name'] === 'string' ? body['name'].trim() : ''
    if (!isMcpName(name)) throw new RouteError(400, 'name must be a legal server name')
    const enabled = body['enabled']
    if (typeof enabled !== 'boolean') throw new RouteError(400, 'expected { name, enabled }')

    await deps.storeReady
    if (!deps.store.has(name)) throw new RouteError(404, 'no such MCP server')

    const workspace = await resolveWorkspace(deps, body['workspace'])
    const scope = await canonicalWorkspaceRoot(workspace)
    if (deps.lifecycle.isPaused(scope)) {
      throw new RouteError(409, 'this workspace has a retired configuration; restore or discard it first')
    }

    // A global flip also clears the workspace override, for the same reason the
    // skill split button does: an override left behind would keep deciding the
    // row and the button would appear to do nothing.
    await deps.overrides.set(scope, mcpOverrideKey(name), 'default')
    await deps.store.setEnabled(name, enabled)
    await settle()
    writeJson(response, 200, { ok: true, name, enabled, workspace })
  })

  const setOverride = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const name = typeof body['name'] === 'string' ? body['name'].trim() : ''
    if (!isMcpName(name)) throw new RouteError(400, 'name must be a legal server name')
    const override = body['override']
    if (override !== 'enabled' && override !== 'disabled' && override !== 'default') {
      throw new RouteError(400, "expected override: 'enabled' | 'disabled' | 'default'")
    }

    await deps.storeReady
    const record = deps.store.get(name)
    if (record === undefined) throw new RouteError(404, 'no such MCP server')

    const workspace = await resolveWorkspace(deps, body['workspace'])
    const scope = await canonicalWorkspaceRoot(workspace)
    if (deps.lifecycle.isPaused(scope)) {
      throw new RouteError(409, 'this workspace has a retired configuration; restore or discard it first')
    }
    // A workspace definition belongs to exactly one workspace, so an override that
    // claims to apply elsewhere would be a switch over nothing.
    if (record.scope === 'workspace' && record.workspaceRoot !== scope && override !== 'default') {
      throw new RouteError(400, 'this server belongs to another workspace')
    }

    await deps.overrides.set(scope, mcpOverrideKey(name), override)
    await settle()
    writeJson(response, 200, { ok: true, name, override, workspace })
  })

  const probe = wrap(async (request, response) => {
    const body = await readJsonBody(request, MCP_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const name = typeof body['name'] === 'string' ? body['name'].trim() : ''
    if (!isMcpName(name)) throw new RouteError(400, 'name must be a legal server name')
    const definition = normalizeDefinition(body['definition'])
    if (definition === null) throw new RouteError(400, 'the definition is incomplete for its transport')
    writeJson(response, 200, await deps.runtime.probe(name, definition as McpDefinition))
  })

  const reconnect = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const name = typeof body['name'] === 'string' ? body['name'].trim() : ''
    if (!isMcpName(name)) throw new RouteError(400, 'name must be a legal server name')
    await deps.storeReady
    if (!deps.store.has(name)) throw new RouteError(404, 'no such MCP server')
    await deps.runtime.restart(name)
    await settle()
    writeJson(response, 200, { ok: true, name })
  })

  const table: Array<{ path: string; handler: Route['handler'] }> = [
    { path: ROUTES.mcpList, handler: list },
    { path: ROUTES.mcpSave, handler: save },
    { path: ROUTES.mcpDelete, handler: remove },
    { path: ROUTES.mcpSetGlobal, handler: setGlobal },
    { path: ROUTES.mcpSetOverride, handler: setOverride },
    { path: ROUTES.mcpProbe, handler: probe },
    { path: ROUTES.mcpReconnect, handler: reconnect },
  ]

  return table.map((route) => ({
    kind: 'exact' as const,
    path: route.path,
    auth: 'anonymous' as const,
    handler: route.handler,
  }))
}

/** Re-exported so the host entry does not import two modules for one type. */
export type { RouteDeps }
