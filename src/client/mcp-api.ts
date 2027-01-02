/**
 * Typed client for the plugin's `/mcp/*` routes.
 *
 * It reuses the error convention of {@link ApiError} and resolves paths
 * document-relative for the same reason the skills client does: the GUI is served
 * under a `<base href>`, and a root-absolute URL would escape a sub-path deploy.
 *
 * @module dsh-plugin-manager/client/mcp-api
 */

import { ROUTES } from '../shared/constants.js'
import type {
  McpDefinition,
  McpListPayload,
  McpProbePayload,
  McpSaveBody,
  McpScope,
} from '../shared/mcp-types.js'
import { ApiError } from './api.js'

/** Strip the leading slash so the request resolves against the page's base. */
const relative = (absolute: string): string => absolute.replace(/^\//, '')

/** One JSON request, mirroring the skills client's error handling. */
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
    const message =
      typeof body === 'object' && body !== null && typeof (body as { error?: unknown }).error === 'string'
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

/** The client surface the MCP components use. */
export interface McpApi {
  list(workspace?: string): Promise<McpListPayload>
  save(body: McpSaveBody): Promise<{ name: string }>
  remove(name: string, workspace?: string): Promise<{ ok: boolean; name: string }>
  /** Global enable (write all repository definitions) or disable (delete the file). */
  setGlobal(enabled: boolean): Promise<unknown>
  /** Enable or disable one server in one workspace (`<workspace>/.agent/mcp.json`). */
  setWorkspace(name: string, enabled: boolean, workspace?: string): Promise<unknown>
  /** Delete the workspace's `.agent/mcp.json`. */
  clearWorkspace(workspace?: string): Promise<unknown>
  probe(name: string, definition: McpDefinition): Promise<McpProbePayload>
  reconnect(name: string, workspace?: string): Promise<unknown>
}

/**
 * Build the MCP API client.
 *
 * @returns the typed route client.
 */
export function createMcpApi(): McpApi {
  return {
    async list(workspace) {
      return (await request(withWorkspace(ROUTES.mcpList, workspace))) as McpListPayload
    },

    async save(body) {
      return (await request(ROUTES.mcpSave, {
        method: 'POST',
        body: JSON.stringify(body),
      })) as { name: string }
    },

    async remove(name, workspace) {
      return (await request(ROUTES.mcpDelete, {
        method: 'POST',
        body: JSON.stringify({ name, workspace }),
      })) as { ok: boolean; name: string }
    },

    async setGlobal(enabled) {
      return request(ROUTES.mcpSetGlobal, {
        method: 'POST',
        body: JSON.stringify({ enabled }),
      })
    },

    async setWorkspace(name, enabled, workspace) {
      return request(ROUTES.mcpSetWorkspace, {
        method: 'POST',
        body: JSON.stringify({ name, enabled, workspace }),
      })
    },

    async clearWorkspace(workspace) {
      return request(ROUTES.mcpClearWorkspace, {
        method: 'POST',
        body: JSON.stringify({ workspace }),
      })
    },

    async probe(name, definition) {
      return (await request(ROUTES.mcpProbe, {
        method: 'POST',
        body: JSON.stringify({ name, definition }),
      })) as McpProbePayload
    },

    async reconnect(name, workspace) {
      return request(ROUTES.mcpReconnect, {
        method: 'POST',
        body: JSON.stringify({ name, workspace }),
      })
    },
  }
}

/** Re-exported so components do not import two error types. */
export { ApiError }

/** The scope a definition is being saved into. */
export type { McpScope }
