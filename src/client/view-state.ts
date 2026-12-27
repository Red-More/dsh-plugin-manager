/**
 * The remembered view of the skills panel.
 *
 * Every filter used to live in component state only, so the panel forgot where
 * it was the moment the page unmounted. Navigating to another page in the
 * harness and coming back therefore landed on the workspace bucket again -- a
 * jump the user never asked for, and on a narrow window a visibly different
 * list. What is remembered here is the reading position, not the catalog:
 * the source and status filters, the selected workspace, the collapsed groups,
 * the list offset, and the top tab that was open.
 *
 * The search text is deliberately not remembered: it is a transient query, and
 * restoring it would silently hide rows on the next visit with no visible
 * reason for it.
 *
 * Every read and write is guarded. A blocked or full store (private mode, an
 * embedded webview, the server renderer used by the tests) must leave a working
 * panel behind, just without memory, so the module never throws.
 *
 * @module dsh-plugin-manager/client/view-state
 */

import type { ScopeFilter, StatusFilter, TopTab } from '../shared/types.js'

/** What the panel remembers between visits. */
export interface ViewState {
  /** The open top entry. */
  readonly topTab: TopTab
  /** The active source chip. */
  readonly scope: ScopeFilter
  /** The status filter. */
  readonly status: StatusFilter
  /**
   * The workspace root the panel was scoped to.
   *
   * Empty means "not resolved yet": the panel then adopts whichever workspace
   * the host resolves for the first load. There is deliberately no "all
   * workspaces" value -- an override belongs to exactly one workspace.
   */
  readonly workspace: string
  /** Collapsed source groups, keyed by source. Only `true` entries are kept. */
  readonly collapsed: Readonly<Record<string, boolean>>
  /** The list's scroll offset in pixels. */
  readonly scrollTop: number
}

/**
 * Where a first visit starts: every source, everything else open.
 *
 * It used to start on the workspace bucket. Most users keep their skills in
 * the global homes (`~/.dsh/skills`, `~/.agents/skills`) and have no
 * workspace-scoped skills at all, so that default opened an empty list while
 * the host reported dozens of skills -- and the remembered view then kept the
 * blank filter for every later visit. Starting on "all" shows the catalog that
 * exists; the workspace chip still narrows it on demand.
 */
export const DEFAULT_VIEW: ViewState = {
  topTab: 'skills',
  scope: 'all',
  status: 'all',
  workspace: '',
  collapsed: {},
  scrollTop: 0,
}

/**
 * A default/remembered workspace filter must not hide a catalog with no
 * workspace rows.
 *
 * A view saved before the default changed (or one opened in a workspace that
 * has no workspace-scoped rows) still carries `scope: 'workspace'`. On a tab
 * whose payload has no rows in that bucket, keeping the filter would render an
 * empty list over a non-empty catalog, so the first load normalizes it to
 * `all`. An explicit click on the workspace chip is not affected: the caller
 * only applies this while normalizing the initial scope.
 *
 * @param scope - the scope read from the remembered view.
 * @param hasWorkspaceRows - whether the payload has any row in the workspace bucket.
 * @returns the scope to apply.
 */
export function normalizeInitialScope(scope: ScopeFilter, hasWorkspaceRows: boolean): ScopeFilter {
  return scope === 'workspace' && !hasWorkspaceRows ? 'all' : scope
}

/** Versioned key: an older shape is ignored instead of being read as this one. */
const KEY = 'dsh-plugin-manager:view.v1'

const TOP_TABS: readonly TopTab[] = ['extensions', 'mcp', 'skills', 'agents', 'rules']
const SCOPES: readonly ScopeFilter[] = ['all', 'workspace', 'global', 'builtin', 'extension']
const STATUSES: readonly StatusFilter[] = ['all', 'enabled', 'disabled']

/**
 * The store, when this environment has a usable one.
 *
 * Touching `localStorage` can itself throw -- a document with a null origin does
 * -- so even the lookup is guarded.
 *
 * @returns the store or undefined.
 */
function storage(): Storage | undefined {
  try {
    const candidate = (globalThis as { localStorage?: Storage }).localStorage
    if (candidate === undefined || candidate === null) return undefined
    return candidate
  } catch {
    return undefined
  }
}

/** Whether a value is one of the allowed literals. */
function oneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
}

/** Read an object-shaped value, or an empty record. */
function recordOf(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

/** Keep only the collapsed flags that are actually set. */
function collapsedOf(value: unknown): Record<string, boolean> {
  const result: Record<string, boolean> = {}
  for (const [source, flag] of Object.entries(recordOf(value))) {
    if (flag === true) result[source] = true
  }
  return result
}

/** A finite, non-negative pixel offset, or zero. */
function offsetOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0
  return Math.round(value)
}

/**
 * Read the remembered view.
 *
 * Anything missing, stale or of the wrong type falls back to its default
 * individually, so a half-written document still restores what it can.
 *
 * @returns the remembered view, or {@link DEFAULT_VIEW} when nothing is stored.
 */
export function loadViewState(): ViewState {
  const store = storage()
  if (store === undefined) return DEFAULT_VIEW

  try {
    const raw = store.getItem(KEY)
    if (raw === null || raw === '') return DEFAULT_VIEW
    const parsed = recordOf(JSON.parse(raw) as unknown)
    return {
      topTab: oneOf(parsed.topTab, TOP_TABS) ? parsed.topTab : DEFAULT_VIEW.topTab,
      scope: oneOf(parsed.scope, SCOPES) ? parsed.scope : DEFAULT_VIEW.scope,
      status: oneOf(parsed.status, STATUSES) ? parsed.status : DEFAULT_VIEW.status,
      workspace: typeof parsed.workspace === 'string' ? parsed.workspace : DEFAULT_VIEW.workspace,
      collapsed: collapsedOf(parsed.collapsed),
      scrollTop: offsetOf(parsed.scrollTop),
    }
  } catch {
    return DEFAULT_VIEW
  }
}

/**
 * Merge a patch into the remembered view.
 *
 * Merging rather than replacing keeps the writers independent: the filter
 * changes and the scroll offset are saved from different places, and neither
 * has to carry the other's value.
 *
 * @param patch - the fields to remember.
 */
export function saveViewState(patch: Partial<ViewState>): void {
  const store = storage()
  if (store === undefined) return

  try {
    store.setItem(KEY, JSON.stringify({ ...loadViewState(), ...patch }))
  } catch {
    // A store that refuses to write costs memory, never the panel.
  }
}
