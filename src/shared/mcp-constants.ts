/**
 * MCP constants and key helpers both halves must agree on.
 *
 * The workspace layer is a record in the shared override store under
 * `mcp:<serverName>`, beside skills, `agent:<name>` cards and `rule:<name>`
 * rules. Colon is what keeps the namespaces unambiguous: skill names are
 * kebab-case and official server names accept only `[A-Za-z0-9_-]`, so neither
 * can contain one.
 *
 * @module dsh-plugin-manager/shared/mcp-constants
 */

/** The server-name grammar the official MCP manager accepts. */
export const MCP_SERVER_NAME_RE = /^[A-Za-z0-9_-]{1,32}$/

/** True when `value` is an official MCP server name. */
export function isMcpServerName(value: unknown): value is string {
  return typeof value === 'string' && MCP_SERVER_NAME_RE.test(value)
}

/** The prefix a workspace override uses for one MCP server. */
export const MCP_OVERRIDE_PREFIX = 'mcp:'

/** The override record name for one MCP server. */
export function mcpOverrideKey(name: string): string {
  return `${MCP_OVERRIDE_PREFIX}${name}`
}

/** True when an override record name belongs to the MCP module. */
export function isMcpOverrideKey(value: string): boolean {
  return value.startsWith(MCP_OVERRIDE_PREFIX)
}

/** The server name an override record addresses, when it is a valid MCP key. */
export function mcpNameFromOverrideKey(value: string): string | null {
  if (!isMcpOverrideKey(value)) return null
  const name = value.slice(MCP_OVERRIDE_PREFIX.length)
  return isMcpServerName(name) ? name : null
}

/**
 * The public-name namespace of one MCP server.
 *
 * `@deepseek-ai/dsh-mcp-client` names every discovered tool
 * `mcp__<serverName>__<rawName>` (or a truncated form that still starts with
 * this prefix), and names the on-demand loader `mcp__<serverName>__load_tools`.
 */
export function mcpToolPrefix(name: string): string {
  return `mcp__${name}__`
}

/**
 * Which known MCP server owns a public tool name.
 *
 * Server names may contain underscores, so the prefix alone is ambiguous:
 * `mcp__foo__bar__baz` can be server `foo`'s `bar__baz` or server `foo__bar`'s
 * `baz`. The longest known server name whose namespace matches wins.
 *
 * @param toolName - the public tool name.
 * @param knownServers - every server name that may own tools.
 * @returns the owning server name, or null when no known server matches.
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

/**
 * The shared MCP resource tools.
 *
 * Unlike discovered server tools, these three names are not namespaced by
 * server; each takes the server name in its `server` argument. They live in the
 * official `@deepseek-ai/dsh-mcp-resources` package and are hidden per call by
 * the same guard that rejects disabled server tools.
 */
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
