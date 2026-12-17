/**
 * Merging cards from every root into one catalog.
 *
 * Duplicate names are expected: the same role often exists globally and, in a
 * refined form, inside a workspace. The lower rank wins, and the loser stays in
 * the list carrying `shadowedBy`, because a card the user can see but that does
 * nothing is far easier to fix than one that silently vanished.
 *
 * Team membership is resolved here too: a member name that matches no card is a
 * warning, not a failure, since the member may legitimately live in a workspace
 * this catalog is not looking at.
 *
 * @module dsh-plugin-manager/host/agents/merge
 */

import type { AgentCard } from '../../shared/agent-types.js'

/** The merged catalog plus what the panel needs to explain it. */
export interface MergedAgents {
  readonly cards: readonly AgentCard[]
  readonly warnings: readonly string[]
  /** How many cards lost their name to a higher-ranked card. */
  readonly shadowedCount: number
}

/**
 * Merge cards from every root.
 *
 * @param rows - every scanned card, in any order.
 * @returns the catalog in rank order with duplicates marked.
 */
export function mergeAgentCards(rows: readonly AgentCard[]): MergedAgents {
  const ordered = [...rows].sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank
    // Two legal spellings can define one name in the same source: a flat
    // `<name>.md` and a bundle `<name>/AGENT.md`. The flat file wins, always
    // (a rule a user can predict), and the duplicate is reported below.
    const aBundle = a.dir === null ? 0 : 1
    const bBundle = b.dir === null ? 0 : 1
    if (aBundle !== bBundle) return aBundle - bBundle
    const byPath = a.path.localeCompare(b.path)
    return byPath === 0 ? a.name.localeCompare(b.name) : byPath
  })

  const winner = new Map<string, AgentCard>()
  const cards: AgentCard[] = []
  let shadowedCount = 0
  const duplicateWarnings: string[] = []

  for (const row of ordered) {
    const held = winner.get(row.name)
    if (held === undefined) {
      winner.set(row.name, row)
      cards.push(row)
      continue
    }
    // A disabled winner must not shadow a usable card: the user turned that one
    // off, so the next source down is the live definition of this role.
    if (held.disabled && !row.disabled) {
      winner.set(row.name, row)
      const previous = cards.indexOf(held)
      if (previous !== -1) {
        cards[previous] = { ...held, shadowedBy: row.source }
        shadowedCount += 1
      }
      cards.push(row)
      continue
    }
    // Same source with the same rank means one source defines the name twice;
    // that is a configuration mistake the user should hear about, not silent.
    if (held.rank === row.rank) {
      duplicateWarnings.push(
        `Agent "${row.name}" is defined more than once in ${row.source}: ${held.path} wins over ${row.path}`,
      )
    }
    cards.push({ ...row, shadowedBy: held.source })
    shadowedCount += 1
  }

  // The winner map is authoritative for what the catalog may offer.
  const live = cards.filter((card) => card.shadowedBy === null)
  const liveNames = new Set(live.map((card) => card.name))

  const warnings: string[] = [...new Set(duplicateWarnings)]
  for (const card of live) {
    if (!card.team) continue
    for (const member of card.members) {
      if (liveNames.has(member)) continue
      warnings.push(`Team "${card.name}" names member "${member}", which no visible card defines`)
    }
  }

  cards.sort((a, b) => (a.rank - b.rank) || a.name.localeCompare(b.name))
  return { cards, warnings, shadowedCount }
}

/**
 * The cards the model may be told about and delegate to.
 *
 * Both filters matter: a shadowed card loses its name to a better one, and a
 * disabled card is one the user deliberately switched off.
 *
 * @param cards - a merged catalog.
 * @returns the live, enabled cards in name order.
 */
export function routableCards(cards: readonly AgentCard[]): readonly AgentCard[] {
  return cards
    // The effective layer decides: a workspace override may switch a globally
    // disabled card back on, or switch a globally enabled one off for this
    // workspace -- exactly as the skill and MCP catalogs resolve.
    .filter((card) => card.shadowedBy === null && (card.effectiveEnabled ?? !card.disabled))
    .sort((a, b) => a.name.localeCompare(b.name))
}
