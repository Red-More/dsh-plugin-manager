/**
 * Keeping the official Connectors row mounted when the logical visibility model
 * needs an instance.
 *
 * The official row switch is also the official MCP manager's mount control.
 * The plugin's own logical global switch can be off while one workspace enables
 * the server, so the official row must stay on (or be turned on) for that
 * workspace's tools to exist. This reconciler watches the official row list
 * through the Host `connectors` service and switches rows so that:
 *
 * - official enabled === `visibility.mountDesired(name)`;
 * - an external toggle on the official Connectors page is treated as a change
 *   of the plugin's logical global switch (workspace overrides are preserved),
 *   and the mount state is then reconciled again;
 * - a refused switch is retried a bounded number of times with backoff, with
 *   its last error visible to the panel;
 * - only servers whose row was seen readably and then disappeared are removed;
 *   rows that are currently unreadable keep their overrides, and overrides for
 *   names never seen remain orphans for the panel to offer explicitly.
 *
 * @module dsh-plugin-manager/host/mcp/mount
 */

import type {
  McpCustomServerView,
  McpCustomServersList,
  McpMountNotice,
  McpMountStatus,
} from '../../shared/mcp-types.js'
import type { McpGlobalStore } from '../store/mcp-global-store.js'

/** The slice of the official host `connectors` service this module calls. */
export interface McpConnectorsHostFace {
  watchServers(signal: AbortSignal): AsyncIterable<McpCustomServersList>
  setServerEnabled(id: string, enabled: boolean, revision: string): Promise<void>
}

/** What the reconciler needs from the plugin entry. */
export interface McpMountReconcilerDeps {
  readonly connectors: McpConnectorsHostFace
  readonly visibility: { mountDesired(name: string): boolean }
  readonly globals: McpGlobalStore
  /**
   * Remove overrides and logical global state for servers confirmed gone from
   * the official row list. Returns the number of override records removed.
   */
  readonly removeServers?: ((names: readonly string[]) => Promise<number>) | undefined
  /** Delays after a refused switch; the default retries three times with backoff. */
  readonly retryDelaysMs?: readonly number[] | undefined
  /**
   * How long (ms) the reconciler waits for the official stream to confirm a
   * switch before it stops waiting and retries within the remaining budget.
   * `0` waits forever (the previous behavior). The default is 30 seconds.
   */
  readonly pendingTimeoutMs?: number | undefined
  /** Called after the logical global state changed from the official side or records were removed. */
  readonly onChanged?: (() => void) | undefined
  readonly warn: (message: unknown) => void
}

/** The handle the plugin owns. */
export interface McpMountReconciler {
  /** Re-evaluate the current row list after overrides or a global switch changed. */
  reconcile(): void
  dispose(): void
  /** Official row names currently known; undefined before the first ready list. */
  officialNames(): { readonly names: readonly string[]; readonly complete: boolean } | undefined
  /** Transient mount state of one server. */
  status(name: string): McpMountStatus | undefined
  /** Clear the external-switch notice after the user changes the server in the panel. */
  clearNotice(name: string): void
}

/** Default bounded retry backoff after a refused official switch. */
const DEFAULT_RETRY_DELAYS: readonly number[] = [1500, 5000, 15000]

/** Default wait for the official stream to confirm a switch. */
const DEFAULT_PENDING_TIMEOUT_MS = 30_000

/** Readable message from an unknown thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** The Remote error code of a stale row list or other refusal. */
function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' ? code : undefined
}

/**
 * Start following the official connector rows and reconciling their mount bit.
 *
 * @param deps - connectors face, visibility, global store and change hooks.
 * @returns the reconcile/dispose/status handle.
 */
export function createMcpMountReconciler(deps: McpMountReconcilerDeps): McpMountReconciler {
  const abort = new AbortController()
  const retryDelays = deps.retryDelaysMs ?? DEFAULT_RETRY_DELAYS
  const pendingTimeoutMs = deps.pendingTimeoutMs ?? DEFAULT_PENDING_TIMEOUT_MS
  let disposed = false
  let latest: { readonly revision: string; readonly servers: readonly McpCustomServerView[] } | undefined
  /** Mount bits we asked the official service to apply, until the stream confirms them. */
  const pending = new Map<string, boolean>()
  /** Last official enabled state observed for each readable row. */
  const lastOfficial = new Map<string, boolean>()
  /** Last readable server name of each row id, so unreadable rows keep protection. */
  const rowNameById = new Map<string, string>()
  /** Readable names from the latest list (plus protected last-known names). */
  let currentNames = new Set<string>()
  let hasUnreadable = false
  let everHadList = false
  const attempts = new Map<string, number>()
  const statuses = new Map<string, McpMountStatus>()
  const retryTimers = new Map<string, ReturnType<typeof setTimeout>>()
  const pendingTimers = new Map<string, ReturnType<typeof setTimeout>>()
  let chain: Promise<void> = Promise.resolve()

  const enqueue = (task: () => Promise<void>): Promise<void> => {
    const next = chain.then(task, task)
    chain = next.then(() => undefined, () => undefined)
    return next
  }

  const patchStatus = (name: string, patch: McpMountStatus): void => {
    const next: McpMountStatus = { ...(statuses.get(name) ?? {}), ...patch }
    if (next.mountPending === undefined && next.mountError === undefined && next.mountNotice === undefined) {
      statuses.delete(name)
    } else {
      statuses.set(name, next)
    }
  }

  const clearRetry = (name: string): void => {
    const timer = retryTimers.get(name)
    if (timer === undefined) return
    clearTimeout(timer)
    retryTimers.delete(name)
  }

  const clearPendingTimer = (name: string): void => {
    const timer = pendingTimers.get(name)
    if (timer === undefined) return
    clearTimeout(timer)
    pendingTimers.delete(name)
  }

  /**
   * Give up waiting for the official stream to confirm a switch. Without
   * this, a stream that never reflects the switch would hold the row's
   * pending bit forever and block every later reconciliation of the row. The
   * timeout counts as a failure against the same bounded budget as a refused
   * switch, so a permanently silent stream cannot loop forever either.
   */
  const armPendingTimeout = (name: string): void => {
    clearPendingTimer(name)
    if (pendingTimeoutMs <= 0) return
    const timer = setTimeout(() => {
      pendingTimers.delete(name)
      if (disposed || !pending.has(name)) return
      pending.delete(name)
      const failuresNow = (attempts.get(name) ?? 0) + 1
      attempts.set(name, failuresNow)
      const message = `official stream did not confirm the mount switch within ${pendingTimeoutMs}ms`
      patchStatus(name, { mountPending: false, mountError: message })
      deps.warn(`skill-manager: official MCP mount switch for '${name}' was not confirmed: ${message}`)
      scheduleRetry(name)
    }, pendingTimeoutMs)
    pendingTimers.set(name, timer)
  }

  /** Schedule the next automatic retry after a refused switch, if budget remains. */
  const scheduleRetry = (name: string): void => {
    clearRetry(name)
    const failures = attempts.get(name) ?? 0
    const delay = retryDelays[failures - 1]
    if (delay === undefined) return
    const timer = setTimeout(() => {
      retryTimers.delete(name)
      if (disposed) return
      void enqueue(reconcilePass)
    }, Math.max(0, delay))
    retryTimers.set(name, timer)
  }

  /** Switch at most one mismatched row per list revision, then wait for the new list. */
  const reconcilePass = async (): Promise<void> => {
    if (disposed) return
    const list = latest
    if (list === undefined) return
    for (const row of list.servers) {
      if (row.raw === undefined) continue
      const name = row.name
      if (typeof name !== 'string' || name === '') continue
      if (!lastOfficial.has(name)) continue
      const desired = deps.visibility.mountDesired(name)
      const official = row.state !== 'off'
      if (official === desired) {
        if (pending.get(name) === desired) {
          pending.delete(name)
          clearPendingTimer(name)
          patchStatus(name, { mountPending: false })
        }
        clearRetry(name)
        attempts.delete(name)
        if (statuses.get(name)?.mountError !== undefined) patchStatus(name, { mountError: undefined })
        continue
      }
      if (pending.has(name)) continue
      const failures = attempts.get(name) ?? 0
      if (failures > retryDelays.length) continue
      pending.set(name, desired)
      patchStatus(name, { mountPending: true, mountError: undefined })
      try {
        await deps.connectors.setServerEnabled(row.id, desired, list.revision)
        // The official stream will publish a new revision; reconcile the next
        // row after that list arrives instead of reusing a stale revision.
        armPendingTimeout(name)
        return
      } catch (error) {
        pending.delete(name)
        if (errorCode(error) === 'connectors/conflict') {
          patchStatus(name, { mountPending: false })
          return
        }
        const failuresNow = (attempts.get(name) ?? 0) + 1
        attempts.set(name, failuresNow)
        const message = messageOf(error)
        patchStatus(name, { mountPending: false, mountError: message })
        deps.warn(`skill-manager: cannot sync official MCP mount state for '${name}': ${message}`)
        scheduleRetry(name)
        // A refusal for one row does not invalidate the other rows' revision.
      }
    }
  }

  const handleList = async (list: McpCustomServersList): Promise<void> => {
    if (disposed) return
    if (!list.available) {
      latest = undefined
      return
    }
    latest = { revision: list.revision, servers: list.servers }
    everHadList = true
    const readable = new Set<string>()
    const protectedNames = new Set<string>()
    hasUnreadable = false

    for (const row of list.servers) {
      if (row.raw !== undefined && typeof row.name === 'string' && row.name !== '') {
        const name = row.name
        readable.add(name)
        rowNameById.set(row.id, name)
        const official = row.state !== 'off'
        const pendingDesired = pending.get(name)
        if (pendingDesired !== undefined) {
          if (pendingDesired === official) {
            pending.delete(name)
            clearPendingTimer(name)
            patchStatus(name, { mountPending: false })
          }
          lastOfficial.set(name, official)
          continue
        }
        const previous = lastOfficial.get(name)
        if (previous === undefined) {
          // First observation: the logical global switch starts from the official row.
          await deps.globals.ensure(name, official)
          lastOfficial.set(name, official)
          clearRetry(name)
          attempts.delete(name)
          continue
        }
        if (previous !== official) {
          // A toggle from the official Connectors page (or another manager
          // surface) changes the logical global switch; workspace overrides stay.
          await deps.globals.set(name, official)
          lastOfficial.set(name, official)
          clearRetry(name)
          attempts.delete(name)
          const desired = deps.visibility.mountDesired(name)
          const notice: McpMountNotice = desired === official ? 'official-toggle-adopted' : 'official-toggle-reverted'
          patchStatus(name, { mountNotice: notice, mountError: undefined })
          deps.onChanged?.()
        }
        continue
      }

      // Unreadable row: keep its last known server name protected from deletion.
      hasUnreadable = true
      const known = rowNameById.get(row.id)
        ?? (typeof row.name === 'string' && row.name !== '' ? row.name : undefined)
      if (known !== undefined) {
        protectedNames.add(known)
        rowNameById.set(row.id, known)
      }
    }

    currentNames = new Set([...readable, ...protectedNames])

    // Only names that were readably present and are now neither listed readably
    // nor protected by a still-listed unreadable row are confirmed deleted.
    const vanished: string[] = []
    for (const name of [...lastOfficial.keys()]) {
      if (readable.has(name) || protectedNames.has(name)) continue
      vanished.push(name)
    }
    for (const name of vanished) {
      lastOfficial.delete(name)
      pending.delete(name)
      clearPendingTimer(name)
      attempts.delete(name)
      clearRetry(name)
      statuses.delete(name)
      for (const [rowId, known] of rowNameById) {
        if (known === name) rowNameById.delete(rowId)
      }
    }
    if (vanished.length > 0) {
      try {
        if (deps.removeServers !== undefined) {
          const removed = await deps.removeServers(vanished)
          if (removed > 0) deps.onChanged?.()
        } else {
          for (const name of vanished) await deps.globals.remove(name)
        }
      } catch (error) {
        deps.warn(`skill-manager: removing MCP records for deleted servers failed: ${messageOf(error)}`)
      }
    }

    await reconcilePass()
  }

  const loop = async (): Promise<void> => {
    try {
      for await (const list of deps.connectors.watchServers(abort.signal)) {
        if (disposed) break
        await enqueue(() => handleList(list))
      }
    } catch (error) {
      if (!disposed && !abort.signal.aborted) {
        deps.warn(`skill-manager: official MCP server-row stream ended: ${messageOf(error)}`)
      }
    }
  }
  void loop()

  return {
    reconcile: (): void => {
      if (disposed) return
      // A user or configuration change gets a fresh retry budget.
      attempts.clear()
      void enqueue(reconcilePass)
    },
    dispose: (): void => {
      if (disposed) return
      disposed = true
      abort.abort()
      for (const timer of retryTimers.values()) clearTimeout(timer)
      retryTimers.clear()
      for (const timer of pendingTimers.values()) clearTimeout(timer)
      pendingTimers.clear()
    },
    officialNames: (): { readonly names: readonly string[]; readonly complete: boolean } | undefined => {
      if (!everHadList) return undefined
      return hasUnreadable
        ? { names: [...currentNames], complete: false }
        : { names: [...currentNames], complete: true }
    },
    status: (name: string): McpMountStatus | undefined => {
      const status = statuses.get(name)
      return status === undefined ? undefined : { ...status }
    },
    clearNotice: (name: string): void => {
      if (statuses.get(name)?.mountNotice === undefined) return
      patchStatus(name, { mountNotice: undefined })
    },
  }
}
