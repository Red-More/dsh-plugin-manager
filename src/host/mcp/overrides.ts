/**
 * HTTP routes for the MCP workspace layer.
 *
 * These routes only read and write the `mcp:<serverName>` records in the
 * shared override store. Server definitions, credentials, switches, probes and
 * restarts remain owned by the official Connectors and MCP manager services,
 * so no second server store exists here.
 *
 * @module dsh-plugin-manager/host/mcp/overrides
 */

import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { JSON_BODY_MAX, ROUTES } from '../../shared/constants.js'
import {
  isMcpOverrideKey,
  isMcpServerName,
  mcpNameFromOverrideKey,
  mcpOverrideKey,
} from '../../shared/mcp-constants.js'
import type {
  McpEnforcementStatus,
  McpMountStatus,
  McpOverridesPayload,
  McpPruneOverridesResult,
  McpSetOverrideResult,
  McpSetGlobalResult,
} from '../../shared/mcp-types.js'
import type { OverrideValue } from '../../shared/types.js'
import type { Lifecycle } from '../lifecycle.js'
import type { Route } from '../routes/index.js'
import {
  RouteError,
  isLoopbackRequest,
  messageOf,
  queryParam,
  readJsonBody,
  writeJson,
} from '../routes/http.js'
import type { OverrideStore } from '../store/override-store.js'
import type { McpVisibility } from './visibility.js'

/** Everything the MCP override routes need from the plugin entry. */
export interface McpOverrideRouteDeps {
  readonly store: OverrideStore
  /** Resolves once the initial store load and lifecycle pass settled. */
  readonly ready: Promise<void>
  readonly lifecycle: Pick<Lifecycle, 'run' | 'isPaused' | 'restorable'>
  /** The workspace shown when a caller names none. */
  readonly defaultWorkspace: () => string
  /** Whether the host can enforce the workspace layer in live sessions. */
  readonly enforcement: () => McpEnforcementStatus
  /** The logical global switch and visible-workspace state. */
  readonly visibility: McpVisibility
  /** Official row names when the Host is following them; drives orphan detection. */
  readonly officialServerNames?: (() => { readonly names: readonly string[]; readonly complete: boolean } | undefined) | undefined
  /** Transient mount reconciliation status of one server. */
  readonly mountStatus?: ((name: string) => McpMountStatus | undefined) | undefined
  /** Clear an external-switch notice after the user changes the server here. */
  readonly clearMountNotice?: ((name: string) => void) | undefined
  /** Called after records changed, so live Agents pick the new state up. */
  readonly onChanged?: (() => void) | undefined
  readonly warn: (message: unknown) => void
}

/** What pruning needs from its caller. */
export interface McpPruneDeps {
  readonly store: OverrideStore
  /** Forget the logical global state of a server whose last override was removed. */
  readonly removeGlobal?: ((name: string) => Promise<void>) | undefined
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
async function resolveWorkspace(deps: McpOverrideRouteDeps, raw: unknown): Promise<string> {
  const explicit = asWorkspace(raw)
  if (explicit !== undefined) return explicit
  return deps.defaultWorkspace()
}

/**
 * Read the MCP overrides of one workspace.
 *
 * Only valid `mcp:<serverName>` records with a non-`default` value are
 * returned; another module's key or a malformed name is never exposed.
 *
 * @param store - the shared override store.
 * @param workspaceRoot - the workspace in view.
 * @returns a server-name → override map.
 */
export function readMcpOverrides(
  store: OverrideStore,
  workspaceRoot: string,
): Record<string, Exclude<OverrideValue, 'default'>> {
  const result: Record<string, Exclude<OverrideValue, 'default'>> = {}
  for (const [name, value] of store.entriesFor(workspaceRoot)) {
    if (!isMcpOverrideKey(name)) continue
    const server = mcpNameFromOverrideKey(name)
    if (server !== null) result[server] = value
  }
  return result
}

/**
 * Remove `mcp:<name>` overrides for servers outside `keep`.
 *
 * Only `mcp:` records with a valid server name are touched; other modules'
 * records and malformed keys are left alone. `OverrideStore.removeRecord`
 * keeps the workspace's lifecycle bookkeeping intact. A server that has no
 * remaining override loses its logical global record too, so re-adding a server
 * with the same name starts from the official row state again.
 *
 * @param deps - the store and the logical-global removal hook.
 * @param keep - server names that still exist.
 * @returns how many override records were removed.
 */
export async function pruneMcpOverrides(deps: McpPruneDeps, keep: readonly string[]): Promise<number> {
  const keepSet = new Set(keep)
  const touched = new Set<string>()
  let removed = 0
  for (const record of [...deps.store.all()]) {
    if (!isMcpOverrideKey(record.name)) continue
    const server = mcpNameFromOverrideKey(record.name)
    if (server === null || keepSet.has(server)) continue
    try {
      if (await deps.store.removeRecord(record.workspaceRoot, record.name)) {
        removed += 1
        touched.add(server)
      }
    } catch (error) {
      deps.warn(`skill-manager: cannot prune MCP override '${record.name}': ${messageOf(error)}`)
    }
  }
  for (const server of touched) {
    const key = mcpOverrideKey(server)
    if (deps.store.all().some((record) => record.name === key)) continue
    try {
      await deps.removeGlobal?.(server)
    } catch (error) {
      deps.warn(`skill-manager: cannot forget MCP global state for '${server}': ${messageOf(error)}`)
    }
  }
  return removed
}

/**
 * Remove every override and the logical global state of explicitly deleted
 * servers. Unlike {@link pruneMcpOverrides} this takes the confirmed names, so
 * a caller that is unsure which servers still exist cannot delete unknown data.
 *
 * @param deps - the store and the logical-global removal hook.
 * @param names - servers confirmed gone from the official row list.
 * @returns how many override records were removed.
 */
export async function removeMcpServers(deps: McpPruneDeps, names: readonly string[]): Promise<number> {
  const wanted = new Set(names.filter((name) => isMcpServerName(name)))
  if (wanted.size === 0) return 0
  let removed = 0
  for (const record of [...deps.store.all()]) {
    if (!isMcpOverrideKey(record.name)) continue
    const server = mcpNameFromOverrideKey(record.name)
    if (server === null || !wanted.has(server)) continue
    try {
      if (await deps.store.removeRecord(record.workspaceRoot, record.name)) removed += 1
    } catch (error) {
      deps.warn(`skill-manager: cannot remove MCP override '${record.name}': ${messageOf(error)}`)
    }
  }
  for (const name of wanted) {
    try {
      await deps.removeGlobal?.(name)
    } catch (error) {
      deps.warn(`skill-manager: cannot forget MCP global state for '${name}': ${messageOf(error)}`)
    }
  }
  return removed
}

/**
 * Build the MCP workspace-layer routes.
 *
 * @param deps - store, lifecycle, enforcement state and workspace resolution.
 * @returns the routes to register on the host Web server.
 */
export function createMcpOverrideRoutes(deps: McpOverrideRouteDeps): Route[] {
  const wrap = (
    handler: (request: IncomingMessage, response: ServerResponse, url: URL) => Promise<void>,
  ): Route['handler'] => async (request, response) => {
    // The same local same-origin fence every plugin route applies: these calls
    // mutate the override store and must not be drivable by a cross-site page.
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

  /**
   * `GET /mcp-overrides?workspace=` — the workspace's records plus whether the
   * host can enforce them and whether a retired configuration is pending.
   * `POST /mcp-overrides` — write or clear one `mcp:<name>` record.
   */
  const overrides = wrap(async (request, response, url) => {
    await deps.ready

    if (request.method === 'POST') {
      const body = await readJsonBody(request, JSON_BODY_MAX)
      if (body === null) throw new RouteError(400, 'invalid JSON body')
      const { name, override } = body
      if (!isMcpServerName(name)) {
        throw new RouteError(400, 'name must be a valid MCP server name ([A-Za-z0-9_-]{1,32})')
      }
      if (override !== 'enabled' && override !== 'disabled' && override !== 'default') {
        throw new RouteError(400, "expected override: 'enabled' | 'disabled' | 'default'")
      }

      const workspace = await resolveWorkspace(deps, body['workspace'])
      await deps.lifecycle.run()
      if (deps.lifecycle.isPaused(workspace)) {
        throw new RouteError(409, 'this workspace has a retired configuration; restore or discard it first')
      }

      // Record the logical global switch before a workspace enable can cause
      // the official row to be mounted; otherwise the mount bit would later be
      // mistaken for a global enable.
      await deps.visibility.ensureGlobal(name)
      await deps.store.set(workspace, mcpOverrideKey(name), override)
      // Reconcile so a workspace whose only configuration is this MCP record
      // enters the shared lifecycle bookkeeping immediately.
      await deps.lifecycle.run()
      deps.clearMountNotice?.(name)
      deps.onChanged?.()
      const result: McpSetOverrideResult = { ok: true, name, override, workspace }
      writeJson(response, 200, result)
      return
    }

    await deps.lifecycle.run()
    const workspace = await resolveWorkspace(deps, queryParam(url.searchParams, 'workspace'))
    await deps.visibility.ensureKnownServers()
    const states = deps.visibility.states()
    for (const [name, state] of Object.entries(states)) {
      const mount = deps.mountStatus?.(name)
      if (mount !== undefined) states[name] = { ...state, ...mount }
    }
    const overrides = readMcpOverrides(deps.store, workspace)
    let orphans: string[] = []
    const official = deps.officialServerNames?.()
    if (official !== undefined && official.complete) {
      const existing = new Set(official.names)
      orphans = Object.keys(overrides).filter((name) => !existing.has(name)).sort()
    }
    const payload: McpOverridesPayload = {
      workspace,
      overrides,
      paused: deps.lifecycle.isPaused(workspace),
      restorable: deps.lifecycle.restorable(workspace),
      enforcement: deps.enforcement(),
      states,
      orphans,
    }
    writeJson(response, 200, payload)
  })

  /**
   * `POST /mcp-global` `{ name, enabled }` — set one server's logical global
   * switch. The official row is mounted/unmounted by the mount reconciler
   * according to the merged workspace visibility.
   */
  const global = wrap(async (request, response) => {
    if (request.method !== 'POST') throw new RouteError(405, 'POST is required')
    await deps.ready
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const { name, enabled } = body
    if (!isMcpServerName(name)) {
      throw new RouteError(400, 'name must be a valid MCP server name ([A-Za-z0-9_-]{1,32})')
    }
    if (typeof enabled !== 'boolean') throw new RouteError(400, 'enabled must be a boolean')
    await deps.visibility.ensureGlobal(name)
    await deps.visibility.setGlobal(name, enabled)
    deps.clearMountNotice?.(name)
    deps.onChanged?.()
    const result: McpSetGlobalResult = {
      ok: true,
      name,
      globalEnabled: deps.visibility.globalEnabled(name),
      mountDesired: deps.visibility.mountDesired(name),
    }
    writeJson(response, 200, result)
  })

  /**
   * `POST /mcp-overrides/prune` `{ keep: string[] }` — drop `mcp:<name>`
   * records for servers that no longer exist in the official Connectors row
   * list. `removeRecord` is deliberate: deleting a server must not remove the
   * workspace's lifecycle bookkeeping shared with the other modules.
   */
  const prune = wrap(async (request, response) => {
    if (request.method !== 'POST') {
      throw new RouteError(405, 'POST is required')
    }
    await deps.ready
    const body = await readJsonBody(request, JSON_BODY_MAX)
    if (body === null) throw new RouteError(400, 'invalid JSON body')
    const rawKeep = body['keep']
    if (!Array.isArray(rawKeep)) throw new RouteError(400, 'keep must be an array of server names')
    const keep = new Set<string>()
    for (const entry of rawKeep) {
      if (typeof entry === 'string' && entry !== '') keep.add(entry)
    }

    const removed = await pruneMcpOverrides(
      {
        store: deps.store,
        removeGlobal: (server) => deps.visibility.removeGlobal(server),
        warn: deps.warn,
      },
      [...keep],
    )
    if (removed > 0) {
      await deps.lifecycle.run()
      deps.onChanged?.()
    }
    const result: McpPruneOverridesResult = { removed }
    writeJson(response, 200, result)
  })

  const table: Array<{ path: string; handler: Route['handler'] }> = [
    { path: ROUTES.mcpOverrides, handler: overrides },
    { path: ROUTES.mcpGlobal, handler: global },
    { path: ROUTES.mcpOverridesPrune, handler: prune },
  ]
  return table.map((route) => ({
    kind: 'exact' as const,
    path: route.path,
    auth: 'anonymous' as const,
    handler: route.handler,
  }))
}
