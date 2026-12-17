/**
 * Read-only view of MCP servers declared in the profile composition.
 *
 * The DSH MCP manager stores its servers in the profile:
 * either as an `@deepseek-ai/dsh-mcp-manager/server` row or in the `servers`
 * dictionary of the `@deepseek-ai/dsh-mcp-manager` row. Those servers are
 * custom servers configured by the user in the profile composition, not
 * official connectors: official connectors are registered at runtime by their
 * own Host rows through `ctx.mcpManager.register()` and have no composition
 * row. This reader exposes the composition rows read-only so the MCP tab can
 * show them alongside the definitions stored in this plugin's `mcp.json`.
 *
 * A row is owned by the official MCP manager and written through the profile
 * composition (for example the official Connectors page). This plugin only
 * reads the row and its live status; it never writes the row.
 *
 * @module dsh-plugin-manager/host/mcp/profile
 */

import { mcpToolPrefix } from '../../shared/mcp-constants.js'
import type { McpDefinition, McpKeyValue, McpRuntimeInfo, McpServerRecord, McpToolLoading } from '../../shared/mcp-types.js'
import type {
  ConfigEditorService,
  LoaderEntryLike,
  LoaderService,
  McpManagerService,
  McpManagedServerViewLike,
  ToolsService,
} from '../cordis.js'
import { runtimeStateOf } from './resolve.js'

/** The module name of the profile per-server row plugin. */
const SERVER_ROW = '@deepseek-ai/dsh-mcp-manager/server'

/** The module name of the profile MCP manager row. */
const MANAGER_ROW = '@deepseek-ai/dsh-mcp-manager'

/** Everything the profile reader consumes. */
export interface ProfileMcpDeps {
  readonly loader?: LoaderService | undefined
  readonly configEditor?: ConfigEditorService | undefined
  readonly manager?: McpManagerService | undefined
  readonly tools?: ToolsService | undefined
  readonly warn?: ((message: unknown) => void) | undefined
}

/** One profile server plus the live state the official manager reports for it. */
export interface ProfileMcpRow {
  readonly record: McpServerRecord
  readonly runtime: McpRuntimeInfo
}

/** Readable message from an unknown thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Narrow a value to a plain record. */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

/** The options an entry carries, accepting both the Loader shape and the test shorthand. */
function optionsOf(entry: LoaderEntryLike): {
  readonly id?: string | undefined
  readonly name?: string | undefined
  readonly config: Record<string, unknown> | undefined
  readonly disabled: boolean
} {
  const options = entry.options ?? {}
  let disabled = false
  try {
    disabled = entry.disabled === true
  } catch {
    // A throwing `!!js` expression leaves the row switched on, as app-boot reports it.
  }
  if (!disabled) disabled = options.disabled === true
  return {
    id: typeof options.id === 'string' ? options.id : entry.id,
    name: typeof options.name === 'string' ? options.name : entry.name,
    config: recordOf(options.config ?? entry.config),
    disabled,
  }
}

/** Turn a profile key/value map into the form the definition type uses. */
function keyValuesOf(raw: unknown): McpKeyValue[] {
  const map = recordOf(raw)
  if (map === undefined) return []
  const rows: McpKeyValue[] = []
  for (const [key, value] of Object.entries(map)) {
    if (typeof value !== 'string') continue
    if (/^\$\{credential:[A-Za-z_][A-Za-z0-9_]*\}$/.test(value)) {
      rows.push({ key, value: '', secret: true })
    } else {
      rows.push({ key, value })
    }
  }
  return rows
}

/** Read the tool-loading policy, falling back to the harness default. */
function toolLoadingOf(raw: Record<string, unknown>): McpToolLoading {
  return raw['toolLoading'] === 'on-demand' ? 'on-demand' : 'eager'
}

/**
 * Convert one profile server config into the shared definition shape.
 *
 * The profile schema is flat and per-transport fields are optional, while the
 * panel's definition carries only the fields its transport can use. A config
 * this plugin cannot represent is skipped rather than shown as a broken row.
 */
export function definitionOfProfile(raw: Record<string, unknown>): McpDefinition | null {
  const transport = raw['transport']
  if (transport === 'stdio') {
    const command = typeof raw['command'] === 'string' ? raw['command'].trim() : ''
    if (command === '') return null
    const args = Array.isArray(raw['args'])
      ? raw['args'].filter((arg): arg is string => typeof arg === 'string')
      : []
    return {
      transport: 'stdio',
      command,
      args,
      env: keyValuesOf(raw['env']),
      cwd: typeof raw['cwd'] === 'string' ? raw['cwd'] : '',
      toolLoading: toolLoadingOf(raw),
    }
  }
  if (transport === 'streamable-http') {
    const url = typeof raw['url'] === 'string' ? raw['url'].trim() : ''
    if (url === '') return null
    return {
      transport: 'streamable-http',
      url,
      headers: keyValuesOf(raw['headers']),
      auth: 'none',
      toolLoading: toolLoadingOf(raw),
    }
  }
  return null
}

/** The last error a profile status carries, including a cleanup failure. */
function lastErrorOf(status: unknown): string | null {
  const record = recordOf(status)
  if (record === undefined) return null
  if (typeof record['lastError'] === 'string') return record['lastError']
  const result = recordOf(record['result'])
  if (result !== undefined && typeof result['cleanupError'] === 'string') return result['cleanupError']
  return null
}

/** The public tool names currently registered for one profile server. */
function toolNamesOf(name: string, tools: ToolsService | undefined): string[] {
  const prefix = mcpToolPrefix(name)
  try {
    const names: string[] = []
    for (const tool of tools?.getAll() ?? []) {
      if (tool.name.startsWith(prefix)) names.push(tool.name)
    }
    return names
  } catch {
    return []
  }
}

/** Build the runtime summary for one profile server from `mcpManager.list()`. */
function runtimeOf(
  name: string,
  enabled: boolean,
  view: McpManagedServerViewLike | undefined,
  tools: ToolsService | undefined,
): McpRuntimeInfo {
  const status = view?.status
  const state = status === undefined ? (enabled ? 'unknown' : 'disabled') : runtimeStateOf(status)
  const names = toolNamesOf(name, tools)
  const count = typeof recordOf(status)?.['toolCount'] === 'number'
    ? (recordOf(status)?.['toolCount'] as number)
    : names.length
  return { state, toolCount: count, lastError: lastErrorOf(status), tools: names }
}

/** Collect entries from the configuration editor and the loader without duplicates. */
function entriesOf(deps: ProfileMcpDeps): LoaderEntryLike[] {
  const seen = new Set<object>()
  const rows: LoaderEntryLike[] = []
  const push = (entry: LoaderEntryLike | undefined): void => {
    if (entry === undefined || typeof entry !== 'object' || seen.has(entry)) return
    seen.add(entry)
    rows.push(entry)
  }
  try {
    for (const row of deps.configEditor?.configuration() ?? []) push(row.entry)
  } catch (error) {
    deps.warn?.(`mcp: cannot read the profile configuration: ${messageOf(error)}`)
  }
  try {
    for (const entry of deps.loader?.entries() ?? []) push(entry)
  } catch (error) {
    deps.warn?.(`mcp: cannot read loader entries: ${messageOf(error)}`)
  }
  return rows
}

/**
 * Read the servers the profile's MCP manager owns.
 *
 * A server row contributes its `serverName` and connection fields. The manager
 * row's `servers` dictionary contributes one entry per key. The manager's live
 * list only supplies status: a connector registered by its own Host row has no
 * composition row and stays out of this list.
 *
 * These rows are user-authored profile declarations. They are not official
 * connector components: the caller labels them as profile composition rows
 * (`source: 'profile'`), read-only here because the official MCP manager owns
 * their writes.
 */
export function readProfileMcpRows(deps: ProfileMcpDeps): ProfileMcpRow[] {
  let views: readonly McpManagedServerViewLike[] = []
  try {
    views = deps.manager?.list() ?? []
  } catch (error) {
    deps.warn?.(`mcp: cannot read the official MCP manager: ${messageOf(error)}`)
  }
  const viewByName = new Map<string, McpManagedServerViewLike>()
  for (const view of views) {
    if (typeof view?.name === 'string' && view.name !== '') viewByName.set(view.name, view)
  }

  const rows = new Map<string, ProfileMcpRow>()
  const add = (name: string, definition: McpDefinition | null, enabled: boolean): void => {
    if (definition === null || name === '' || rows.has(name)) return
    const record: McpServerRecord = {
      name,
      definition,
      description: '',
      scope: 'global',
      workspaceRoot: null,
      enabled,
      createdAt: 0,
      updatedAt: 0,
    }
    rows.set(name, { record, runtime: runtimeOf(name, enabled, viewByName.get(name), deps.tools) })
  }

  for (const entry of entriesOf(deps)) {
    const options = optionsOf(entry)
    if (options.name === SERVER_ROW) {
      const config = options.config
      if (config === undefined) continue
      const serverName = typeof config['serverName'] === 'string' ? config['serverName'].trim() : ''
      add(serverName, definitionOfProfile(config), !options.disabled)
      continue
    }
    if (options.name === MANAGER_ROW) {
      const servers = recordOf(options.config?.['servers'])
      if (servers === undefined) continue
      for (const [name, value] of Object.entries(servers)) {
        const config = recordOf(value)
        if (config === undefined) continue
        add(name, definitionOfProfile(config), !options.disabled && config['enabled'] !== false)
      }
    }
  }

  return [...rows.values()]
}
