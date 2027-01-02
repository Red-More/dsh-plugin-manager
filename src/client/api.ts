/**
 * Typed client for the plugin's own HTTP routes.
 *
 * Every call returns the parsed payload or throws an `ApiError` carrying the
 * host's message, so callers never have to inspect a response status. Paths are
 * document-relative: the GUI is served under a `<base href>`, and a
 * root-absolute URL would escape a sub-path deployment.
 *
 * @module dsh-plugin-manager/client/api
 */

import { ROUTES } from '../shared/constants.js'
import type { InstallHome, InstallMode, Settings, SettingsPatch } from '../shared/settings.js'
import type {
  BrowsePayload,
  CleanupKind,
  CleanupReport,
  CleanupResult,
  DetectBody,
  DetectPayload,
  InstallResult,
  ListPayload,
  OverrideMemory,
  OverrideValue,
  ReadPayload,
} from '../shared/types.js'
import type { AgentCategory, AgentDetail, AgentsPayload } from '../shared/agent-types.js'
import type {
  McpOverridesPayload,
  McpPruneOverridesResult,
  McpSetGlobalResult,
  McpSetOverrideResult,
} from '../shared/mcp-types.js'

/** An error carrying the host's message. */
export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

/** Strip the leading slash so the request resolves against the page's base. */
const relative = (absolute: string): string => absolute.replace(/^\//, '')

/** One JSON request. */
async function request(path: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(relative(path), {
    ...init,
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
  })

  let body: unknown
  try {
    body = await response.json()
  } catch {
    body = undefined
  }

  if (!response.ok) {
    const message = typeof body === 'object' && body !== null && typeof (body as { error?: unknown }).error === 'string'
      ? (body as { error: string }).error
      : `HTTP ${response.status}`
    throw new ApiError(response.status, message)
  }
  return body
}

/** Append the workspace selector when present. */
function withWorkspace(path: string, workspace: string | undefined): string {
  if (workspace === undefined || workspace === '') return path
  return `${path}?workspace=${encodeURIComponent(workspace)}`
}

/** Request bodies the routes accept. */
export interface CreateBody {
  target: 'global' | 'workspace'
  workspace?: string
  name: string
  description: string
  whenToUse?: string
  content?: string
}

export interface UpdateBody {
  name: string
  path: string
  description: string
  whenToUse?: string
  content?: string
  workspace?: string
}

export interface InstallBody {
  target: 'global' | 'workspace'
  workspace?: string
  sourceType: 'github' | 'folder' | 'zip'
  /**
   * Which home layout to install into. Omitted means the settings default for
   * the chosen target, so the dialog only sends a value the user actually chose.
   */
  home?: InstallHome
  /** Copy the bundle or link to its source. Omitted means the settings default. */
  mode?: InstallMode
  /** The skills to install, one entry per detected source root. */
  items?: InstallItem[]
  /** The single name a GitHub install uses. */
  name?: string
  githubUrl?: string
  folderPath?: string
  zipBase64?: string
}

/** One skill to install: where it comes from and what it is called here. */
export interface InstallItem {
  /** The detected source root: an absolute folder, or an archive-relative path. */
  sourcePath: string
  /** The destination skill name. */
  name: string
}

/** The body `/agent-save` accepts. */
export interface AgentSaveRequest {
  workspace?: string
  name: string
  scope: AgentCategory
  description: string
  whenToUse?: string
  /** `provider/model`, or empty to follow the delegating agent. */
  model?: string
  team?: boolean
  members?: string
  body: string
  /** The card file being edited, so a bundle card writes back in place. */
  existingPath?: string
}

/** The client surface the components use. */
export interface Api {
  list(workspace?: string): Promise<ListPayload>
  workspaces(workspace?: string): Promise<{ workspace: string; workspaces: ListPayload['workspaces'] }>
  read(name: string, path: string, workspace?: string): Promise<ReadPayload>
  browse(path?: string): Promise<BrowsePayload>
  setGlobal(name: string, path: string, enabled: boolean, workspace?: string): Promise<unknown>
  setOverride(name: string, override: OverrideValue, workspace?: string, memory?: OverrideMemory): Promise<unknown>
  create(body: CreateBody): Promise<{ name: string; path: string; root: string }>
  update(body: UpdateBody): Promise<{ name: string; path: string }>
  remove(name: string, path: string, workspace?: string): Promise<{ trashed: string }>
  install(body: InstallBody): Promise<InstallResult>
  /** Inspect a folder or archive without writing anything, to see what it holds. */
  detect(body: DetectBody): Promise<DetectPayload>
  settings(): Promise<Settings>
  saveSettings(patch: SettingsPatch): Promise<Settings>
  /** Answer the restore question for a retired workspace configuration. */
  restore(root: string, restore: boolean): Promise<{ root: string; restored: boolean }>
  /** Stats for the cleanup section. */
  cleanup(): Promise<CleanupReport>
  /** Remove one category of dead records. */
  cleanupRemove(kind: CleanupKind): Promise<CleanupResult>
  /** Every agent card visible from one workspace, metadata only. */
  agents(workspace?: string): Promise<AgentsPayload>
  /** One card plus its prompt body, for preview and editing. */
  agentRead(name: string, workspace?: string): Promise<AgentDetail>
  agentSave(body: AgentSaveRequest): Promise<{ name: string; path: string; root: string }>
  agentDelete(name: string, workspace?: string): Promise<{ name: string; trashed: string }>
  agentCopy(name: string, scope: AgentCategory, workspace?: string): Promise<{ name: string; path: string }>
  /** Flip a card's own global switch (frontmatter `disabled`). */
  agentSetGlobal(name: string, enabled: boolean, workspace?: string): Promise<unknown>
  /** Write or clear the workspace layer for one card. */
  agentSetOverride(
    name: string,
    override: 'enabled' | 'disabled' | 'default',
    workspace?: string,
  ): Promise<unknown>
  /** Read the MCP workspace overrides plus host enforcement availability. */
  mcpOverrides(workspace?: string): Promise<McpOverridesPayload>
  /**
   * Write or clear one `mcp:<serverName>` override. The workspace layer can
   * only disable a server further; clearing restores the global state.
   */
  mcpSetOverride(
    name: string,
    override: OverrideValue,
    workspace?: string,
  ): Promise<McpSetOverrideResult>
  /** Set one MCP server's logical global switch (not the official mount bit). */
  mcpSetGlobal(name: string, enabled: boolean): Promise<McpSetGlobalResult>
  /** Remove `mcp:` overrides for servers that no longer exist. */
  mcpPruneOverrides(keep: readonly string[]): Promise<McpPruneOverridesResult>
}

/**
 * Build the API client.
 *
 * @returns the typed route client.
 */
export function createApi(): Api {
  return {
    async list(workspace) {
      return (await request(withWorkspace(ROUTES.list, workspace))) as ListPayload
    },

    async workspaces(workspace) {
      return (await request(withWorkspace(ROUTES.workspaces, workspace))) as {
        workspace: string
        workspaces: ListPayload['workspaces']
      }
    },

    async read(name, path, workspace) {
      const query = new URLSearchParams({ name, path })
      if (workspace !== undefined) query.set('workspace', workspace)
      return (await request(`${ROUTES.read}?${query.toString()}`)) as ReadPayload
    },

    async browse(path) {
      const suffix = path === undefined ? '' : `?path=${encodeURIComponent(path)}`
      return (await request(`${ROUTES.browse}${suffix}`)) as BrowsePayload
    },

    async setGlobal(name, path, enabled, workspace) {
      return request(ROUTES.setGlobal, {
        method: 'POST',
        body: JSON.stringify({ name, path, enabled, workspace }),
      })
    },

    async setOverride(name, override, workspace, memory) {
      return request(ROUTES.setOverride, {
        method: 'POST',
        body: JSON.stringify({ name, override, workspace, ...(memory ?? {}) }),
      })
    },

    async create(body) {
      return (await request(ROUTES.create, { method: 'POST', body: JSON.stringify(body) })) as {
        name: string
        path: string
        root: string
      }
    },

    async update(body) {
      return (await request(ROUTES.update, { method: 'POST', body: JSON.stringify(body) })) as {
        name: string
        path: string
      }
    },

    async remove(name, path, workspace) {
      return (await request(ROUTES.delete, {
        method: 'POST',
        body: JSON.stringify({ name, path, workspace }),
      })) as { trashed: string }
    },

    async restore(root, restore) {
      return (await request(ROUTES.restore, {
        method: 'POST',
        body: JSON.stringify({ root, restore }),
      })) as { root: string; restored: boolean }
    },

    async cleanup() {
      return (await request(ROUTES.cleanup)) as CleanupReport
    },

    async cleanupRemove(kind) {
      return (await request(ROUTES.cleanup, {
        method: 'POST',
        body: JSON.stringify({ kind }),
      })) as CleanupResult
    },

    async install(body) {
      return (await request(ROUTES.install, { method: 'POST', body: JSON.stringify(body) })) as InstallResult
    },

    async detect(body) {
      return (await request(ROUTES.detect, { method: 'POST', body: JSON.stringify(body) })) as DetectPayload
    },

    async settings() {
      return (await request(ROUTES.settings)) as Settings
    },

    async saveSettings(patch) {
      return (await request(ROUTES.settings, { method: 'POST', body: JSON.stringify(patch) })) as Settings
    },

    async agents(workspace) {
      return (await request(withWorkspace(ROUTES.agents, workspace))) as AgentsPayload
    },

    async agentRead(name, workspace) {
      const query = new URLSearchParams({ name })
      if (workspace !== undefined) query.set('workspace', workspace)
      return (await request(`${ROUTES.agentRead}?${query.toString()}`)) as AgentDetail
    },

    async agentSave(body) {
      return (await request(ROUTES.agentSave, { method: 'POST', body: JSON.stringify(body) })) as {
        name: string
        path: string
        root: string
      }
    },

    async agentDelete(name, workspace) {
      return (await request(ROUTES.agentDelete, {
        method: 'POST',
        body: JSON.stringify({ name, workspace }),
      })) as { name: string; trashed: string }
    },

    async agentCopy(name, scope, workspace) {
      return (await request(ROUTES.agentCopy, {
        method: 'POST',
        body: JSON.stringify({ name, scope, workspace }),
      })) as { name: string; path: string }
    },

    async agentSetGlobal(name, enabled, workspace) {
      return request(ROUTES.agentSetGlobal, {
        method: 'POST',
        body: JSON.stringify({ name, enabled, workspace }),
      })
    },

    async agentSetOverride(name, override, workspace) {
      return request(ROUTES.agentSetOverride, {
        method: 'POST',
        body: JSON.stringify({ name, override, workspace }),
      })
    },

    async mcpOverrides(workspace) {
      return (await request(withWorkspace(ROUTES.mcpOverrides, workspace))) as McpOverridesPayload
    },

    async mcpSetOverride(name, override, workspace) {
      return (await request(ROUTES.mcpOverrides, {
        method: 'POST',
        body: JSON.stringify({ name, override, workspace }),
      })) as McpSetOverrideResult
    },

    async mcpSetGlobal(name, enabled) {
      return (await request(ROUTES.mcpGlobal, {
        method: 'POST',
        body: JSON.stringify({ name, enabled }),
      })) as McpSetGlobalResult
    },

    async mcpPruneOverrides(keep) {
      return (await request(ROUTES.mcpOverridesPrune, {
        method: 'POST',
        body: JSON.stringify({ keep }),
      })) as McpPruneOverridesResult
    },
  }
}
