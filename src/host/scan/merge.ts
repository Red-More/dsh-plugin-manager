/**
 * Merging scanned rows with provider-supplied rows.
 *
 * Two things happen here. Rows are normalized so the browser always receives the
 * same field set, and duplicate names are resolved by rank: the winner stays
 * plain, every loser is marked with the winner's label so the UI can show that
 * a project copy is overriding a global one instead of hiding it.
 *
 * @module dsh-plugin-manager/host/scan/merge
 */

import { SOURCE_CATEGORY, SOURCE_RANK, type ScanRow, type SkillCategory, type SkillSource } from '../../shared/types.js'

/** Category display order used when sorting. */
const CATEGORY_ORDER: readonly SkillCategory[] = ['workspace', 'extension', 'global', 'builtin']

/** Input for a merge. */
export interface MergeInput {
  /** Rows already produced by scanning the disk roots. */
  readonly scanned: readonly ScanRow[]
  /** Rows produced by skill providers (bundled / extension). */
  readonly provided?: readonly ProvidedRow[]
}

/** A skill a provider reports, before it gains the filesystem-specific fields. */
export interface ProvidedRow {
  readonly name: string
  readonly description: string
  readonly whenToUse: string | null
  readonly path: string | null
  readonly dir: string | null
  readonly source: SkillSource
  readonly provider: string
  readonly modelInvocable: boolean
  readonly userInvocable: boolean
}

/** Sort key: category bucket, then name, then rank. */
function compareRows(a: ScanRow, b: ScanRow): number {
  const byCategory = CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category)
  if (byCategory !== 0) return byCategory
  const byName = a.name.localeCompare(b.name)
  if (byName !== 0) return byName
  return a.rank - b.rank
}

/**
 * Convert a provider row into the common row shape.
 *
 * Provider-backed skills have no file of their own, so `linked` is false and
 * every filesystem-only field is null.
 *
 * @param provided - the provider row.
 * @returns the normalized row.
 */
export function fromProvided(provided: ProvidedRow): ScanRow {
  return {
    name: provided.name,
    description: provided.description,
    whenToUse: provided.whenToUse,
    path: provided.path,
    dir: provided.dir,
    source: provided.source,
    category: SOURCE_CATEGORY[provided.source] ?? 'builtin',
    rank: SOURCE_RANK[provided.source] ?? 600,
    provider: provided.provider,
    hasFile: provided.path !== null,
    linked: false,
    modelInvocable: provided.modelInvocable,
    userInvocable: provided.userInvocable,
    workspaceRoot: null,
    workspaceName: null,
    shadowedBy: null,
    root: null,
  }
}

/**
 * Merge rows and mark shadowed duplicates.
 *
 * The winner of a name is the lowest rank. It is kept unmarked; every other row
 * with that name keeps its own position but records `shadowedBy` as the winning
 * source, so the UI can explain the situation rather than swallow it.
 *
 * @param input - scanned rows plus optional provider rows.
 * @returns one sorted list covering every discovered skill.
 */
export function mergeRows(input: MergeInput): ScanRow[] {
  const collected: ScanRow[] = [...input.scanned]
  for (const provided of input.provided ?? []) collected.push(fromProvided(provided))

  const winnerByName = new Map<string, ScanRow>()
  for (const row of collected) {
    const current = winnerByName.get(row.name)
    if (current === undefined || row.rank < current.rank) winnerByName.set(row.name, row)
  }

  const merged = collected.map((row) => {
    const winner = winnerByName.get(row.name)
    const shadowedBy = winner !== undefined && winner !== row ? winner.source : null
    return { ...row, shadowedBy }
  })

  merged.sort(compareRows)
  return merged
}
