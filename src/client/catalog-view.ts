/**
 * Pure catalog filtering.
 *
 * Kept free of React so the matching rules can be tested directly: a name hit
 * outranks a description hit, scope narrows by bucket, and status narrows by
 * effective enablement. Groups left with no rows are dropped.
 *
 * @module dsh-plugin-manager/client/catalog-view
 */

import type { ScanRow, ScopeFilter, SkillGroup, SkillRow, StatusFilter } from '../shared/types.js'

/** The active filter set. */
export interface CatalogFilter {
  readonly query: string
  readonly scope: ScopeFilter
  readonly status: StatusFilter
}

/**
 * Match rank: 0 name, 1 description, 2 whenToUse, undefined when no match.
 */
function matchRank(skill: ScanRow, needle: string): number | undefined {
  if (needle === '') return 0
  if (skill.name.toLowerCase().includes(needle)) return 0
  if (skill.description.toLowerCase().includes(needle)) return 1
  const when = skill.whenToUse
  if (typeof when === 'string' && when.toLowerCase().includes(needle)) return 2
  return undefined
}

/** Whether a row survives the scope filter. */
function inScope(skill: SkillRow, scope: ScopeFilter): boolean {
  return scope === 'all' || skill.category === scope
}

/** Whether a row survives the status filter. */
function inStatus(skill: SkillRow, status: StatusFilter): boolean {
  if (status === 'all') return true
  if (status === 'enabled') return skill.effectiveEnabled
  return !skill.effectiveEnabled
}

/** Apply every filter to the catalog groups. */
export function filterGroups(groups: readonly SkillGroup[], filter: CatalogFilter): SkillGroup[] {
  const needle = filter.query.trim().toLowerCase()
  const result: SkillGroup[] = []

  for (const group of groups) {
    const scored: Array<{ skill: SkillRow; rank: number }> = []
    for (const skill of group.skills) {
      if (!inScope(skill, filter.scope)) continue
      if (!inStatus(skill, filter.status)) continue
      const rank = matchRank(skill, needle)
      if (rank === undefined) continue
      scored.push({ skill, rank })
    }
    if (scored.length === 0) continue

    // In the unfiltered ("all") view the display order is enabled first,
    // disabled last, then the original relevance/name order inside each group.
    // This is presentation only: the catalog groups themselves are untouched.
    const byStatus = filter.status === 'all'
    scored.sort((a, b) => {
      if (byStatus) {
        const enabledFirst = Number(b.skill.effectiveEnabled) - Number(a.skill.effectiveEnabled)
        if (enabledFirst !== 0) return enabledFirst
      }
      return a.rank - b.rank || a.skill.name.localeCompare(b.skill.name)
    })
    result.push({ ...group, skills: scored.map((entry) => entry.skill) })
  }
  return result
}

/** Count the rows in a filtered view. */
export function countRows(groups: readonly SkillGroup[]): number {
  return groups.reduce((sum, group) => sum + group.skills.length, 0)
}
