/**
 * Pure filtering, grouping and enablement logic for the agent module.
 *
 * Mirrors `mcp-view.ts` and `catalog-view.ts` on purpose: the three modules
 * share one interaction model -- four-cell enablement split, search over
 * identity and description, scope and status chips -- so the rules live in
 * pure functions that can be tested without React.
 *
 * @module dsh-plugin-manager/client/agent-view
 */

import type { AgentCard } from '../shared/agent-types.js'
import type { ScopeFilter, StatusFilter } from '../shared/types.js'
import type { MessageKey } from './i18n.js'
import type { Translate } from './hooks.js'

/** One grouped section of agent cards. */
export interface AgentGroup {
  /** Stable key used for collapse state and React identity. */
  readonly key: 'workspace' | 'custom' | 'global'
  readonly title: string
  readonly cards: readonly AgentCard[]
}

/**
 * Group cards by scope/source, keeping source order inside each group.
 *
 * The grouping matches the skill and MCP tabs: workspace-owned rows first,
 * then a configured custom root, then the global homes.
 */
export function groupAgentCards(cards: readonly AgentCard[], tt: Translate): AgentGroup[] {
  const workspace = cards.filter((card) => card.category === 'workspace')
  const custom = cards.filter((card) => card.category === 'global' && card.source === 'custom')
  const global = cards.filter((card) => card.category === 'global' && card.source !== 'custom')
  const groups: AgentGroup[] = []
  if (workspace.length > 0) groups.push({ key: 'workspace', title: tt('agents.groupWorkspace'), cards: workspace })
  if (custom.length > 0) groups.push({ key: 'custom', title: tt('agents.groupCustom'), cards: custom })
  if (global.length > 0) groups.push({ key: 'global', title: tt('agents.groupGlobal'), cards: global })
  return groups
}

/** The active filter set. */
export interface AgentFilter {
  readonly query: string
  readonly scope: ScopeFilter
  readonly status: StatusFilter
}

/** Whether a card's effective layer is on. */
export function agentEnabledOf(card: AgentCard): boolean {
  return card.effectiveEnabled ?? card.globalEnabled ?? !card.disabled
}

/** Match rank: 0 name, 1 description/whenToUse, 2 path/model, undefined when no match. */
function matchRank(card: AgentCard, needle: string): number | undefined {
  if (needle === '') return 0
  if (card.name.toLowerCase().includes(needle)) return 0
  const prose = `${card.description} ${card.whenToUse ?? ''}`.toLowerCase()
  if (prose.includes(needle)) return 1
  const meta = `${card.path} ${card.model === null ? '' : `${card.model.provider}/${card.model.model}`}`.toLowerCase()
  if (meta.includes(needle)) return 2
  return undefined
}

/** Whether a card survives the scope filter. */
function inScope(card: AgentCard, scope: ScopeFilter): boolean {
  if (scope === 'all') return true
  if (scope === 'global' || scope === 'workspace') return card.category === scope
  return false
}

/** Whether a card survives the status filter. */
function inStatus(card: AgentCard, status: StatusFilter): boolean {
  if (status === 'all') return true
  return status === 'enabled' ? agentEnabledOf(card) : !agentEnabledOf(card)
}

/**
 * Apply every filter to the agent groups.
 *
 * @param groups - the grouped catalog.
 * @param filter - the active filter set.
 * @returns the surviving groups, each in match order.
 */
export function filterAgentGroups(groups: readonly AgentGroup[], filter: AgentFilter): AgentGroup[] {
  const needle = filter.query.trim().toLowerCase()
  const result: AgentGroup[] = []
  for (const group of groups) {
    const scored: Array<{ card: AgentCard; rank: number }> = []
    for (const card of group.cards) {
      if (!inScope(card, filter.scope)) continue
      if (!inStatus(card, filter.status)) continue
      const rank = matchRank(card, needle)
      if (rank === undefined) continue
      scored.push({ card, rank })
    }
    if (scored.length === 0) continue
    scored.sort((a, b) => a.rank - b.rank || a.card.name.localeCompare(b.card.name))
    result.push({ ...group, cards: scored.map((entry) => entry.card) })
  }
  return result
}

/** Count the cards in a filtered view. */
export function countAgentCards(groups: readonly AgentGroup[]): number {
  return groups.reduce((sum, group) => sum + group.cards.length, 0)
}

/** The scope chips the agents tab offers: the same two buckets as MCP. */
export const AGENT_SCOPE_FILTERS: ReadonlyArray<{
  readonly id: ScopeFilter
  readonly labelKey: MessageKey
}> = [
  { id: 'all', labelKey: 'scope.all' },
  { id: 'global', labelKey: 'scope.global' },
  { id: 'workspace', labelKey: 'scope.workspace' },
]

/** Which bucket a remembered scope value belongs to for this tab. */
export function agentScopeOf(scope: ScopeFilter): ScopeFilter {
  return scope === 'global' || scope === 'workspace' ? scope : 'all'
}

/** Which of the four states a card is in. */
export type AgentRowState = 'global-enabled' | 'workspace-enabled' | 'global-disabled' | 'workspace-disabled'

/** The four states a card can display. */
export function agentRowStateOf(card: AgentCard): AgentRowState {
  if (card.override === 'enabled') return 'workspace-enabled'
  if (card.override === 'disabled') return 'workspace-disabled'
  return (card.globalEnabled ?? !card.disabled) ? 'global-enabled' : 'global-disabled'
}

/** One thing a card control can do. */
export interface AgentAction {
  readonly key: string
  readonly label: string
  readonly title: string
  readonly disabled: boolean
  /** The global layer write (`frontmatter disabled`), when the action flips it. */
  readonly global?: boolean
  /** The workspace override write, when the action flips that layer. */
  readonly override?: 'enabled' | 'disabled' | 'default'
}

/** Everything the card's control shows. */
export interface AgentActions {
  readonly state: AgentRowState
  readonly main: AgentAction
  readonly choices: readonly AgentAction[]
}

/**
 * Derive the main action and the caret menu for one card.
 *
 * Mirrors `rowActions` for skills and `mcpRowActions` for MCP: the main button
 * flips the global layer when the card file is writable and falls back to the
 * workspace layer for a read-only external card; the caret menu always holds
 * exactly the two reverse actions for the current state.
 */
export function agentRowActions(card: AgentCard, tt: Translate): AgentActions {
  const state = agentRowStateOf(card)
  const canWriteGlobal = card.bodyWritable
  const enabled = agentEnabledOf(card)

  const disableGlobal: AgentAction = {
    key: 'global-off',
    label: tt('split.disable'),
    title: canWriteGlobal ? tt('action.disableGlobal') : tt('agents.readonlyHint'),
    disabled: !canWriteGlobal,
    global: false,
    override: 'default',
  }
  const enableGlobal: AgentAction = {
    key: 'global-on',
    label: tt('split.enable'),
    title: canWriteGlobal ? tt('action.enableGlobal') : tt('agents.readonlyHint'),
    disabled: !canWriteGlobal,
    global: true,
    override: 'default',
  }
  const disableHere: AgentAction = {
    key: 'workspace-off',
    label: tt('split.disableWorkspace'),
    title: tt('action.disableWorkspace'),
    disabled: false,
    override: 'disabled',
  }
  const enableHere: AgentAction = {
    key: 'workspace-on',
    label: tt('split.enableWorkspace'),
    title: tt('action.enableWorkspace'),
    disabled: false,
    override: 'enabled',
  }

  const choices = enabled ? [disableHere, disableGlobal] : [enableGlobal, enableHere]
  const main: AgentAction = enabled
    ? canWriteGlobal
      ? { ...disableGlobal, key: 'main' }
      : { ...disableHere, key: 'main', label: tt('split.disable') }
    : canWriteGlobal
      ? { ...enableGlobal, key: 'main' }
      : { ...enableHere, key: 'main', label: tt('split.enable') }

  return { state, main, choices }
}

/** Counters for the header line. */
export function agentStatsOf(cards: readonly AgentCard[]): { total: number; enabled: number; disabled: number } {
  let enabled = 0
  for (const card of cards) if (agentEnabledOf(card)) enabled += 1
  return { total: cards.length, enabled, disabled: cards.length - enabled }
}
