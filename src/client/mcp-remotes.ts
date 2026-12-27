/**
 * Bind the shared MCP controller to the official Connectors and MCP manager
 * Remotes.
 *
 * DSH 0.4 exposes Remote namespaces as flat services (`remote:connectors`,
 * `remote:mcpManager`), and the scoped context resolves both under
 * `scope.remote`. The binding waits for both, so an absent official Connectors
 * plugin simply leaves the controller unattached instead of failing the rest of
 * this plugin, and cleans up its streams when either service goes away.
 *
 * @module dsh-plugin-manager/client/mcp-remotes
 */

import type {
  McpConnectorsFace,
  McpManagerFace,
  McpStreamSource,
  McpSyncController,
} from './mcp-controller.js'

/** The services exposed on the scoped Remote context. */
export interface McpRemoteScope {
  readonly remote?: {
    readonly connectors?: McpConnectorsFace | undefined
    readonly mcpManager?: McpManagerFace | undefined
    readonly $stream?: McpStreamSource['$stream'] | undefined
  } | undefined
  effect?(body: () => () => void, label?: string): unknown
}

/** The slice of a Cordis client context the binding needs. */
export interface McpRemoteContext {
  inject?(deps: readonly string[], callback: (scope: McpRemoteScope) => void): unknown
}

/**
 * Wait for the official Connectors and MCP manager Remotes and attach them to
 * the shared controller.
 *
 * @param ctx - the plugin context, whose dynamic `inject` waits for both services.
 * @param controller - the controller the MCP tab and module page follow.
 * @returns a disposer that removes the injection and disposes the controller.
 */
export function bindMcpRemotes(
  ctx: McpRemoteContext,
  controller: Pick<McpSyncController, 'attachConnectors' | 'attachManager' | 'dispose'>,
): () => void {
  const disposers: Array<() => void> = []
  let attached = false
  const injectRemote = ctx.inject
  if (typeof injectRemote !== 'function') return () => undefined
  try {
    const off = injectRemote.call(ctx, ['remote:connectors', 'remote:mcpManager'], (scope) => {
      const remote = scope.remote
      if (remote?.connectors === undefined || remote.mcpManager === undefined) return
      attached = true
      const detachConnectors = controller.attachConnectors(remote.connectors, remote as McpStreamSource)
      const detachManager = controller.attachManager(remote.mcpManager, remote as McpStreamSource)
      const cleanup = (): void => {
        detachConnectors()
        detachManager()
      }
      disposers.push(cleanup)
      if (typeof scope.effect === 'function') {
        scope.effect(() => cleanup, 'skill-manager: MCP Remotes')
      }
    })
    if (typeof off === 'function') disposers.push(off as () => void)
  } catch {
    // A shell without dynamic injection leaves the MCP tab unavailable.
  }
  return () => {
    for (const dispose of disposers.splice(0)) {
      try {
        dispose()
      } catch {
        // Cleanup of a detached Remote is best effort.
      }
    }
    if (attached) void controller.dispose()
  }
}
