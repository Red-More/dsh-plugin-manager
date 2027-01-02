/**
 * Rules both halves must agree on: the skill-name grammar, the HTTP route
 * table, and the size limits. Keeping them here means a route rename or a
 * grammar change is one edit, not two that can diverge.
 *
 * @module dsh-plugin-manager/shared/constants
 */

/** All routes live under this prefix. */
export const API_PREFIX = '/api/dsh-plugin-manager'

/** Plugin version, reported by the health route. */
export const VERSION = '0.11.0'

/**
 * Route table. The Host registers these absolute paths; the browser half calls
 * them document-relative (without the leading slash) because the GUI is served
 * under a `<base href>` and a root-absolute URL would escape a sub-path deploy.
 */
export const ROUTES = {
  list: `${API_PREFIX}/list`,
  read: `${API_PREFIX}/read`,
  browse: `${API_PREFIX}/browse`,
  workspaces: `${API_PREFIX}/workspaces`,
  setGlobal: `${API_PREFIX}/set-global`,
  setOverride: `${API_PREFIX}/set-override`,
  create: `${API_PREFIX}/create`,
  update: `${API_PREFIX}/update`,
  delete: `${API_PREFIX}/delete`,
  install: `${API_PREFIX}/install`,
  detect: `${API_PREFIX}/detect`,
  settings: `${API_PREFIX}/settings`,
  restore: `${API_PREFIX}/restore`,
  cleanup: `${API_PREFIX}/cleanup`,
  health: `${API_PREFIX}/health`,

  // The agent module. Cards are markdown role files on disk; the routes under
  // `/agent*` only read, write and copy them, never execute them.
  agents: `${API_PREFIX}/agents`,
  agentRead: `${API_PREFIX}/agent`,
  agentSave: `${API_PREFIX}/agent-save`,
  agentDelete: `${API_PREFIX}/agent-delete`,
  agentCopy: `${API_PREFIX}/agent-copy`,
  agentSetGlobal: `${API_PREFIX}/agent-set-global`,
  agentSetOverride: `${API_PREFIX}/agent-set-override`,

  // The rules module. Like the agent module it only reads, writes and moves
  // markdown files on disk; the model-facing injection is a Host effect, not a
  // route.
  rules: `${API_PREFIX}/rules`,
  ruleRead: `${API_PREFIX}/rule`,
  ruleSave: `${API_PREFIX}/rule-save`,
  ruleDelete: `${API_PREFIX}/rule-delete`,
  ruleSetGlobal: `${API_PREFIX}/rule-set-global`,
  ruleSetOverride: `${API_PREFIX}/rule-set-override`,

  // The MCP module's self-owned routes. Every operation reads or writes the
  // plugin's own repository and its global/workspace config files; nothing here
  // touches the official Connectors or MCP manager services.
  mcpList: `${API_PREFIX}/mcp/list`,
  mcpSave: `${API_PREFIX}/mcp/save`,
  mcpDelete: `${API_PREFIX}/mcp/delete`,
  mcpSetGlobal: `${API_PREFIX}/mcp/set-global`,
  mcpSetWorkspace: `${API_PREFIX}/mcp/set-workspace`,
  mcpClearWorkspace: `${API_PREFIX}/mcp/clear-workspace`,
  mcpProbe: `${API_PREFIX}/mcp/probe`,
  mcpReconnect: `${API_PREFIX}/mcp/reconnect`,
  mcpConfig: `${API_PREFIX}/mcp/config`,
} as const

/** A kebab-case skill identity, the only form the harness accepts. */
export const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** True when `value` is a legal skill name. */
export function isSkillName(value: unknown): value is string {
  return typeof value === 'string' && SKILL_NAME_RE.test(value)
}

/** Directory that holds the override store under DSH_HOME. */
export const STATE_DIR_NAME = 'dsh-plugin-manager'

/** File name of the durable override document. */
export const OVERRIDE_FILE_NAME = 'overrides.json'

/** File name of the durable preferences document. */
export const SETTINGS_FILE_NAME = 'settings.json'

/** The provider name this plugin registers its shadow candidates under. */
export const OVERRIDE_PROVIDER_NAME = 'skill-manager-overrides'

/**
 * The shadow provider's rank. Lower wins, and 50 sits above every shipped
 * source (project 100, custom 300, user 400, bundled 600) so an override can
 * mask any of them.
 */
export const OVERRIDE_RANK = 50

/** JSON body ceiling for ordinary route calls. */
export const JSON_BODY_MAX = 256 * 1024

/** Body ceiling for an install call, which may carry a base64 archive. */
export const INSTALL_BODY_MAX = 96 * 1024 * 1024

/** Maximum SKILL.md body a create/update call may submit. */
export const CONTENT_MAX = 64 * 1024

/** Descriptions longer than this are truncated before reaching the browser. */
export const DESCRIPTION_MAX = 400

/** Directory copy limits for a folder install. */
export const FOLDER_INSTALL_LIMITS = { maxFiles: 512, maxBytes: 32 * 1024 * 1024 } as const

/** Archive expansion limits. */
export const ZIP_LIMITS = { maxEntries: 4096, maxTotalBytes: 200 * 1024 * 1024, maxEntryBytes: 32 * 1024 * 1024 } as const

/**
 * How deep a source folder is searched for `SKILL.md` bundles.
 *
 * A folder the user points at is usually a collection (`skills/<name>/SKILL.md`)
 * or a single nested bundle, so a few levels cover the real layouts without
 * turning a mistyped home directory into a full-disk crawl.
 */
export const DETECT_MAX_DEPTH = 4

/** Directories never descended into while detecting skills. */
export const DETECT_SKIP_DIRS: readonly string[] = [
  '.git',
  '.hg',
  '.svn',
  'node_modules',
  '.trash',
  'dist',
  'build',
  '.next',
  'target',
  'vendor',
]
