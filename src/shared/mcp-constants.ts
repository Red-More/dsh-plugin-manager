/**
 * Rules both halves must agree on for the MCP module.
 *
 * The MCP module owns its own repository and config-file system. Nothing here
 * describes the official Connectors rows or the official MCP manager: the
 * server grammar is copied from `@deepseek-ai/dsh-mcp-client` only because a
 * server name is the namespace of its public tools (`mcp__<name>__<tool>`).
 *
 * @module dsh-plugin-manager/shared/mcp-constants
 */

import type { McpTransport } from './mcp-types.js'

/** A legal `serverName`. */
export const MCP_NAME_RE = /^[A-Za-z0-9_-]{1,32}$/

/** The longest `serverName` the harness accepts. */
export const MCP_NAME_MAX = 32

/** Every transport, in display order. */
export const MCP_TRANSPORTS: readonly McpTransport[] = ['stdio', 'streamable-http']

/** True when a value is a legal server name. */
export function isMcpName(value: unknown): value is string {
  return typeof value === 'string' && MCP_NAME_RE.test(value)
}

/**
 * The credential reference name derived from a key/value row's key or a token name.
 *
 * The harness template grammar is `${credential:REF}` with REF matching
 * `[A-Za-z_][A-Za-z0-9_]*`; characters outside the grammar become `_`, and a
 * leading digit is prefixed with `MCP_`.
 */
export function credentialRefOf(key: string): string {
  let ref = key.replace(/[^A-Za-z0-9_]/g, '_')
  if (!/^[A-Za-z_]/.test(ref)) ref = `MCP_${ref}`
  return ref
}

// ------------------------------------------------------------ own file system

/** File name of the plugin-owned MCP repository under the plugin state dir. */
export const MCP_REPO_FILE_NAME = 'mcp-repo.json'

/**
 * File name of the global enablement config under the plugin state dir.
 *
 * The file's presence means "globally enabled": it carries every repository
 * server. Deleting the file is the global disable operation.
 */
export const MCP_GLOBAL_FILE_NAME = 'mcp.json'

/** Directory inside a workspace that holds the workspace-level MCP config. */
export const MCP_WORKSPACE_DIR_NAME = '.agent'

/** File name of the workspace-level MCP config inside `.agent`. */
export const MCP_WORKSPACE_FILE_NAME = 'mcp.json'

/** Root key of every MCP config file (`mcp.json` and `.agent/mcp.json`). */
export const MCP_SERVERS_KEY = 'mcpServers'

/** Version of the plugin's repository document. */
export const MCP_REPO_FORMAT_VERSION = 1

/** Documents larger than this are refused rather than parsed. */
export const MCP_FILE_MAX = 1024 * 1024

/** JSON body ceiling for a save call; a definition is small. */
export const MCP_BODY_MAX = 128 * 1024

/** Longest description the panel renders. */
export const MCP_DESCRIPTION_MAX = 400

/** Limits for a probe: how long it may take and how much it may report. */
export const MCP_PROBE_LIMITS = {
  /** Whole-probe budget in milliseconds. */
  timeoutMs: 20_000,
  /** Tool-list pages to read. */
  maxPages: 10,
  /** Tool names to report. */
  maxToolNames: 200,
} as const

/** Defaults a new definition starts from. */
export const MCP_DEFAULT_TOOL_LOADING = 'eager' as const

/** The provider label the panel shows for a runtime-backed server. */
export const MCP_SOURCE_LABEL = 'mcp'

/** Environment variable names the form suggests. */
export const MCP_ENV_EXAMPLES: readonly string[] = ['API_KEY', 'BASE_URL', 'LOG_LEVEL']

/** The tool-name prefix one server owns. */
export function mcpToolPrefix(name: string): string {
  return `mcp__${name}__`
}

/**
 * Which known MCP server owns a public tool name.
 *
 * Server names may contain underscores, so `mcp__foo__bar__baz` can belong to
 * server `foo` or `foo__bar`. The longest known server name wins.
 */
export function mcpServerOfTool(toolName: string, knownServers: Iterable<string>): string | null {
  if (!toolName.startsWith('mcp__')) return null
  let best: string | null = null
  for (const server of knownServers) {
    if (!toolName.startsWith(mcpToolPrefix(server))) continue
    if (best === null || server.length > best.length) best = server
  }
  return best
}

/** The shared MCP resource tools, whose server name is an argument rather than a prefix. */
export const MCP_RESOURCE_TOOLS: ReadonlySet<string> = new Set([
  'list_mcp_resources',
  'list_mcp_resource_templates',
  'read_mcp_resource',
])

/** Read the `server` argument of a shared MCP resource tool call, if present. */
export function mcpResourceServerArg(args: unknown): string | null {
  if (typeof args !== 'object' || args === null) return null
  const server = (args as { server?: unknown }).server
  return typeof server === 'string' && server !== '' ? server : null
}
