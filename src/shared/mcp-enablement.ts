/**
 * Resolving the two enablement layers of one MCP server.
 *
 * The global layer is the plugin's logical global switch (it may differ from
 * the official Connectors row mount state; the Host keeps the official row
 * mounted whenever the server must be reachable somewhere). The workspace
 * layer is this plugin's `mcp:<serverName>` override record. Both halves use
 * this pure function so the panel's labels and the Host's enforcement cannot
 * disagree about the result.
 *
 * - workspace `disabled` hides the server in that workspace;
 * - workspace `enabled` shows it in that workspace even when the logical global
 *   switch is disabled (the Host keeps the instance mounted for that
 *   workspace);
 * - otherwise the logical global switch decides.
 *
 * @module dsh-plugin-manager/shared/mcp-enablement
 */

import type { OverrideValue } from './types.js'

/** What decides one server's state in one workspace. */
export interface McpEnablementInput {
  /** The plugin's logical global switch, not the official mount bit. */
  readonly globalEnabled: boolean
  /** The workspace override for the workspace in view. */
  readonly override: OverrideValue
}

/** The merged state of one server in one workspace. */
export interface McpEnablement {
  readonly override: OverrideValue
  /** Whether the model may see and call this server's tools in the workspace. */
  readonly effectiveEnabled: boolean
}

/**
 * Resolve one server's effective state.
 *
 * @param input - the logical global state and the workspace override.
 * @returns the merged state.
 */
export function resolveMcpEnablement(input: McpEnablementInput): McpEnablement {
  const override = input.override ?? 'default'
  return {
    override,
    effectiveEnabled: override === 'enabled'
      ? true
      : override === 'disabled'
        ? false
        : input.globalEnabled,
  }
}
