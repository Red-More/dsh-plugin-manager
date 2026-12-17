/**
 * The agent catalog: one cached card list per workspace.
 *
 * Two access paths, because the two callers cannot use the same one:
 *
 * - the model-facing prompt section is evaluated **synchronously** during
 *   assembly, so it may only read a snapshot ({@link AgentCatalog.cachedFor}) and
 *   must never wait for disk;
 * - the delegation tool and the `/agents` route are asynchronous, so they read
 *   the truth ({@link AgentCatalog.cardsFor}).
 *
 * A cache miss therefore returns an empty catalog and starts a background scan;
 * the next assembly sees the result. This mirrors how every other deferred
 * discovery in the harness behaves, and it keeps the system prompt from blocking
 * a model request on a filesystem walk.
 *
 * @module dsh-plugin-manager/host/agents/catalog
 */

import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { agentOverrideKey } from '../../shared/agent-constants.js'
import type { AgentCard } from '../../shared/agent-types.js'
import type { OverrideValue } from '../../shared/types.js'
import { parseFrontmatter } from '../frontmatter/index.js'
import { mergeAgentCards, type MergedAgents } from './merge.js'
import { scanAgentRoot } from './scan.js'
import type { AgentRootSpec } from './roots.js'

/** One workspace's cached view. */
interface CacheEntry {
  readonly cards: readonly AgentCard[]
  readonly warnings: readonly string[]
  readonly shadowedCount: number
  /** An empty, never-filled entry is what a miss looks like. */
  readonly loaded: boolean
}

/** The empty entry used before the first scan finishes. */
const EMPTY: CacheEntry = { cards: [], warnings: [], shadowedCount: 0, loaded: false }

/** What a caller supplies to build the catalog. */
export interface AgentCatalogDeps {
  readonly roots: (workspaceRoot: string | null) => readonly AgentRootSpec[]
  readonly warn: (message: unknown) => void
  /**
   * The shared override store, read for the workspace layer.
   *
   * Optional so a composition (and a unit test) without overrides keeps the
   * card's own `disabled` frontmatter as the only switch.
   */
  readonly overrides?: {
    get(workspaceRoot: string, name: string): OverrideValue | undefined
  } | undefined
  /** Whether the workspace's configuration is paused awaiting a restore answer. */
  readonly paused?: ((workspaceRoot: string) => boolean) | undefined
  /** Whether the agents module is switched on in settings. */
  readonly enabled?: (() => boolean) | undefined
}

/** The catalog interface the rest of the plugin programs against. */
export interface AgentCatalog {
  /**
   * Read the last scan for a workspace without waiting.
   *
   * On a miss this starts a background scan and returns the empty catalog, so a
   * synchronous caller (prompt assembly) never blocks on disk.
   */
  cachedFor(workspaceRoot: string | null): readonly AgentCard[]
  /** Read the truth, scanning on a miss. Concurrent misses share one scan. */
  cardsFor(workspaceRoot: string | null): Promise<readonly AgentCard[]>
  /** Read the truth plus the diagnostics behind it. */
  inspectFor(workspaceRoot: string | null): Promise<MergedAgents>
  /** Read one workspace's prompt body for a named card. */
  bodyOf(workspaceRoot: string | null, name: string): Promise<string | undefined>
  /**
   * Drop cached scans.
   *
   * With a workspace, only that view is dropped — a panel refresh in one
   * workspace must not force every other workspace's view to rescan. With no
   * argument (or null), every view is dropped, which is what a global card
   * change needs.
   */
  invalidate(workspaceRoot?: string | null): void
}

/** Key a workspace by its canonical absolute path. */
function cacheKey(workspaceRoot: string | null): string {
  if (workspaceRoot === null || workspaceRoot === '') return '\u0000none'
  return path.resolve(workspaceRoot)
}

/**
 * Create the catalog.
 *
 * @param deps - root resolution plus a logger for background failures.
 * @returns the catalog bound to this plugin instance.
 */
export function createAgentCatalog(deps: AgentCatalogDeps): AgentCatalog {
  const entries = new Map<string, CacheEntry>()
  const inFlight = new Map<string, Promise<MergedAgents>>()

  /** Scan one workspace from scratch and store the result. */
  const scan = async (workspaceRoot: string | null): Promise<MergedAgents> => {
    const specs = deps.roots(workspaceRoot)
    // Roots are independent, so scan them concurrently. `Promise.all` keeps the
    // order of `specs`, so warnings stay reproducible.
    const results = await Promise.all(specs.map((spec) => scanAgentRoot(spec)))
    const cards: AgentCard[] = results.flatMap((result) => result.cards)
    const warnings: string[] = results.flatMap((result) => result.warnings)
    const merged = mergeAgentCards(cards)
    const decorated = merged.cards.map((card) => withEnablement(card, workspaceRoot))
    entries.set(cacheKey(workspaceRoot), {
      cards: decorated,
      warnings: [...warnings, ...merged.warnings],
      shadowedCount: merged.shadowedCount,
      loaded: true,
    })
    return { ...merged, cards: decorated }
  }

  /**
   * Apply both enablement layers to one card.
   *
   * Mirrors the skill and MCP modules: a workspace override wins over the
   * card's global switch (`disabled` in frontmatter), and a workspace whose
   * configuration is paused resolves as if no override existed.
   */
  const withEnablement = (card: AgentCard, workspaceRoot: string | null): AgentCard => {
    const globalEnabled = !card.disabled
    let override: OverrideValue = 'default'
    if (workspaceRoot !== null && workspaceRoot !== '' && deps.overrides !== undefined) {
      const paused = deps.paused?.(workspaceRoot) === true
      override = paused ? 'default' : (deps.overrides.get(workspaceRoot, agentOverrideKey(card.name)) ?? 'default')
    }
    const effectiveEnabled =
      override === 'enabled' ? true : override === 'disabled' ? false : globalEnabled
    return {
      ...card,
      globalEnabled,
      override,
      effectiveEnabled,
      paused: deps.paused?.(workspaceRoot ?? '') === true,
    }
  }

  const refresh = (workspaceRoot: string | null): Promise<MergedAgents> => {
    const key = cacheKey(workspaceRoot)
    const running = inFlight.get(key)
    if (running !== undefined) return running
    const started = scan(workspaceRoot)
      .catch((error: unknown) => {
        deps.warn(`skill-manager: agent scan failed: ${error instanceof Error ? error.message : String(error)}`)
        // A failed scan is not a truthful empty catalog: caching it as loaded
        // would make the delegation tool (which has no other invalidation path)
        // believe the workspace has no cards until a restart. Drop the entry so
        // the next caller retries the scan.
        entries.delete(key)
        return EMPTY
      })
      .finally(() => {
        inFlight.delete(key)
      })
    inFlight.set(key, started)
    return started
  }

  const cardsFor = async (workspaceRoot: string | null): Promise<readonly AgentCard[]> => {
    const entry = entries.get(cacheKey(workspaceRoot))
    if (entry?.loaded === true) return entry.cards
    const merged = await refresh(workspaceRoot)
    return merged.cards
  }

  return {
    cachedFor(workspaceRoot) {
      const key = cacheKey(workspaceRoot)
      const entry = entries.get(key)
      if (entry !== undefined) return entry.cards
      // Prime the cache so the next assembly has content. Errors are contained
      // inside `refresh`, and the caller must not be made to wait for them.
      void refresh(workspaceRoot)
      return []
    },

    cardsFor,

    async inspectFor(workspaceRoot) {
      const entry = entries.get(cacheKey(workspaceRoot))
      if (entry?.loaded === true) {
        return { cards: entry.cards, warnings: entry.warnings, shadowedCount: entry.shadowedCount }
      }
      return refresh(workspaceRoot)
    },

    async bodyOf(workspaceRoot, name) {
      const cards = await cardsFor(workspaceRoot)
      const card = cards.find((candidate) => candidate.name === name && candidate.shadowedBy === null)
      if (card === undefined) return undefined
      try {
        return parseFrontmatter(await readFile(card.path, 'utf8')).body
      } catch (error) {
        deps.warn(
          `skill-manager: cannot read agent body ${card.path}: ${error instanceof Error ? error.message : String(error)}`,
        )
        return undefined
      }
    },

    invalidate(workspaceRoot) {
      if (workspaceRoot === undefined || workspaceRoot === null) {
        entries.clear()
        return
      }
      entries.delete(cacheKey(workspaceRoot))
    },
  }
}
