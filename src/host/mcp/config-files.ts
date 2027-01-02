/**
 * Read, parse, write and delete the plugin-owned MCP config files.
 *
 * Two config files decide enablement, both using `{ "mcpServers": { ... } }`:
 *
 * - the global file (`<state dir>/mcp.json`): when it exists, the caller writes
 *   every repository definition into it — global enable means the whole
 *   repository. Global disable deletes the file.
 * - the workspace file (`<workspace>/.agent/mcp.json`): holds the servers
 *   enabled for that workspace. Enabling one server adds/updates its entry;
 *   disabling removes the entry and deletes the file once no entry remains.
 *
 * Nothing in this module reads or writes the official Connectors profile
 * configuration or the official MCP manager's server rows.
 *
 * @module dsh-plugin-manager/host/mcp/config-files
 */

import { readFile, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import {
  MCP_FILE_MAX,
  MCP_GLOBAL_FILE_NAME,
  MCP_WORKSPACE_DIR_NAME,
  MCP_WORKSPACE_FILE_NAME,
} from '../../shared/mcp-constants.js'
import type { McpConfigSnapshot, McpDefinition } from '../../shared/mcp-types.js'
import { writeDocumentAtomic } from '../store/atomic.js'
import {
  emptyConfigSnapshot,
  entryFromDefinition,
  parseConfigText,
  serializeConfig,
} from './definition.js'

/** Readable message from an unknown thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** True when an error is a plain ENOENT. */
function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT'
}

/** Resolve a workspace root to an absolute directory. */
export function resolveWorkspaceRoot(workspaceRoot: string): string {
  return path.resolve(workspaceRoot)
}

/** The workspace config path: `<workspace>/.agent/mcp.json`. */
export function workspaceConfigPath(workspaceRoot: string): string {
  return path.join(resolveWorkspaceRoot(workspaceRoot), MCP_WORKSPACE_DIR_NAME, MCP_WORKSPACE_FILE_NAME)
}

/** The global config path: `<state dir>/mcp.json`. */
export function globalConfigPath(stateDir: string): string {
  return path.join(stateDir, MCP_GLOBAL_FILE_NAME)
}

/** The repository path: `<state dir>/mcp-repo.json`. */
export function repositoryPath(stateDir: string): string {
  return path.join(stateDir, 'mcp-repo.json')
}

/** The outcome of removing one workspace entry. */
export interface McpWorkspaceRemoval {
  readonly removed: boolean
  readonly fileDeleted: boolean
  readonly entries: number
}

/** The outcome of enabling one workspace entry. */
export interface McpWorkspaceWrite {
  readonly entries: number
}

/**
 * The config-file manager.
 *
 * All mutations are serialized through one queue, so two rapid toggles cannot
 * interleave a read-modify-write and lose an entry.
 */
export class McpConfigFiles {
  readonly globalFile: string
  private queue: Promise<void> = Promise.resolve()

  constructor(options: { globalFile: string }) {
    this.globalFile = path.resolve(options.globalFile)
  }

  /** Read and parse one config file without throwing on malformed content. */
  async readFile(filePath: string): Promise<McpConfigSnapshot> {
    let text: string
    try {
      const info = await stat(filePath)
      if (info.size > MCP_FILE_MAX) {
        return { ...emptyConfigSnapshot(), exists: true, error: `file is too large (${info.size} bytes)` }
      }
      text = await readFile(filePath, 'utf8')
    } catch (error) {
      if (isMissing(error)) return emptyConfigSnapshot()
      return { ...emptyConfigSnapshot(), error: messageOf(error) }
    }
    try {
      const parsed = parseConfigText(text)
      return { exists: true, servers: parsed.servers, warnings: parsed.warnings, error: null }
    } catch (error) {
      return { ...emptyConfigSnapshot(), exists: true, error: messageOf(error) }
    }
  }

  /** Read the global enablement file. */
  async readGlobal(): Promise<McpConfigSnapshot> {
    return this.readFile(this.globalFile)
  }

  /** Read one workspace's enablement file. */
  async readWorkspace(workspaceRoot: string): Promise<McpConfigSnapshot> {
    return this.readFile(workspaceConfigPath(workspaceRoot))
  }

  /** Whether the global enablement file exists (global enable is file presence). */
  async globalExists(): Promise<boolean> {
    try {
      await stat(this.globalFile)
      return true
    } catch {
      return false
    }
  }

  /**
   * Enable globally: write every repository definition into the global file.
   *
   * @param definitions - the whole repository, name → definition.
   * @returns how many servers the file now enables.
   */
  async enableGlobal(definitions: ReadonlyMap<string, McpDefinition> | Readonly<Record<string, McpDefinition>>): Promise<number> {
    return this.runQueued(async () => {
      const count = definitions instanceof Map ? definitions.size : Object.keys(definitions).length
      await writeDocumentAtomic(this.globalFile, serializeConfig(definitions))
      return count
    })
  }

  /**
   * Keep the global file in sync with the whole repository, but only when it
   * exists. A missing file is the global-disable state and is never re-created.
   *
   * @returns true when the file was rewritten.
   */
  async syncGlobal(definitions: ReadonlyMap<string, McpDefinition> | Readonly<Record<string, McpDefinition>>): Promise<boolean> {
    return this.runQueued(async () => {
      try {
        await stat(this.globalFile)
      } catch (error) {
        if (isMissing(error)) return false
        throw error
      }
      await writeDocumentAtomic(this.globalFile, serializeConfig(definitions))
      return true
    })
  }

  /**
   * Disable globally: delete the global config file.
   *
   * @returns whether a file existed and was removed.
   */
  async disableGlobal(): Promise<boolean> {
    return this.runQueued(async () => {
      try {
        await stat(this.globalFile)
      } catch (error) {
        if (isMissing(error)) return false
        throw error
      }
      await rm(this.globalFile, { force: true })
      return true
    })
  }

  /**
   * Enable one server in a workspace: add/update its entry in `.agent/mcp.json`.
   *
   * @throws when the existing file is malformed, so a write never clobbers a
   *   document the plugin could not parse.
   */
  async enableWorkspace(workspaceRoot: string, name: string, definition: McpDefinition): Promise<McpWorkspaceWrite> {
    return this.runQueued(async () => {
      const filePath = workspaceConfigPath(workspaceRoot)
      const current = await this.readFile(filePath)
      if (current.exists && current.error !== null) {
        throw new Error(`cannot update ${filePath}: ${current.error}`)
      }
      const servers = new Map<string, McpDefinition>(Object.entries(current.servers))
      servers.set(name, definition)
      await writeDocumentAtomic(filePath, serializeConfig(servers))
      return { entries: servers.size }
    })
  }

  /**
   * Disable one server in a workspace: remove its entry, and delete the file
   * when no entry remains.
   *
   * @returns whether an entry was removed and whether the file was deleted.
   */
  async disableWorkspace(workspaceRoot: string, name: string): Promise<McpWorkspaceRemoval> {
    return this.runQueued(async () => {
      const filePath = workspaceConfigPath(workspaceRoot)
      const current = await this.readFile(filePath)
      if (!current.exists) return { removed: false, fileDeleted: false, entries: 0 }
      if (current.error !== null) {
        throw new Error(`cannot update ${filePath}: ${current.error}`)
      }
      const servers = new Map<string, McpDefinition>(Object.entries(current.servers))
      const removed = servers.delete(name)
      if (!removed) return { removed: false, fileDeleted: false, entries: servers.size }
      if (servers.size === 0) {
        await rm(filePath, { force: true })
        return { removed: true, fileDeleted: true, entries: 0 }
      }
      await writeDocumentAtomic(filePath, serializeConfig(servers))
      return { removed: true, fileDeleted: false, entries: servers.size }
    })
  }

  /**
   * Remove one workspace entry without touching any other entry. Used when a
   * repository server is renamed (carry the workspace enable to the new name)
   * or deleted (remove it from workspace files that listed it).
   */
  async rewriteWorkspace(
    workspaceRoot: string,
    mutate: (servers: Map<string, McpDefinition>) => boolean,
  ): Promise<{ readonly changed: boolean; readonly entries: number; readonly fileDeleted: boolean }> {
    return this.runQueued(async () => {
      const filePath = workspaceConfigPath(workspaceRoot)
      const current = await this.readFile(filePath)
      if (!current.exists) return { changed: false, entries: 0, fileDeleted: false }
      if (current.error !== null) {
        throw new Error(`cannot update ${filePath}: ${current.error}`)
      }
      const servers = new Map<string, McpDefinition>(Object.entries(current.servers))
      const changed = mutate(servers)
      if (!changed) return { changed: false, entries: servers.size, fileDeleted: false }
      if (servers.size === 0) {
        await rm(filePath, { force: true })
        return { changed: true, entries: 0, fileDeleted: true }
      }
      await writeDocumentAtomic(filePath, serializeConfig(servers))
      return { changed: true, entries: servers.size, fileDeleted: false }
    })
  }

  /**
   * Write the complete `mcpServers` map of a workspace config (replacing it).
   * An empty map deletes the file.
   */
  async writeWorkspaceServers(
    workspaceRoot: string,
    servers: ReadonlyMap<string, McpDefinition> | Readonly<Record<string, McpDefinition>>,
  ): Promise<{ readonly entries: number; readonly fileDeleted: boolean }> {
    return this.runQueued(async () => {
      const filePath = workspaceConfigPath(workspaceRoot)
      const entries = servers instanceof Map ? servers.size : Object.keys(servers).length
      if (entries === 0) {
        await rm(filePath, { force: true })
        return { entries: 0, fileDeleted: true }
      }
      await writeDocumentAtomic(filePath, serializeConfig(servers))
      return { entries, fileDeleted: false }
    })
  }

  /** Disable the whole workspace layer: delete `.agent/mcp.json`. */
  async clearWorkspace(workspaceRoot: string): Promise<boolean> {
    return this.runQueued(async () => {
      const filePath = workspaceConfigPath(workspaceRoot)
      try {
        await stat(filePath)
      } catch (error) {
        if (isMissing(error)) return false
        throw error
      }
      await rm(filePath, { force: true })
      return true
    })
  }

  /** Run one mutation inside the serialized write chain. */
  private async runQueued<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run, run)
    this.queue = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }
}

/** Build the plain entry object for one name/definition pair (useful in tests). */
export function configEntryOf(name: string, definition: McpDefinition): Record<string, unknown> {
  return entryFromDefinition(name, definition)
}
