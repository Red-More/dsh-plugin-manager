/**
 * Selection state for the detected-skill list.
 *
 * The upload dialog can find several skills in one folder or archive, and the
 * user rarely wants all of them: a repository's example skills sit beside the one
 * worth installing. So every detected row carries a tick, and these pure helpers
 * are what the dialog uses to compute, toggle and bulk-change them.
 *
 * Keeping them here rather than inline in the component is what makes the
 * selection rules testable: "which rows would be installed" is exactly the kind
 * of question a render test cannot answer, because server rendering never runs a
 * click.
 *
 * @module dsh-plugin-manager/client/components/upload-selection
 */

import { SKILL_NAME_RE } from '../../shared/constants.js'

/** One detected row, reduced to what the selection needs. */
export interface SelectableRow {
  /** The source root the scan reported; also the key the tick is stored under. */
  readonly sourcePath: string
  /** The name the scan suggested, used when the user has not renamed the row. */
  readonly suggested: string
}

/** Ticks keyed by source root; `false` means explicitly excluded. */
export type PickedMap = Readonly<Record<string, boolean>>

/**
 * The name a row would install as, honouring a rename.
 *
 * @param row - the detected row.
 * @param names - the rename map, keyed by source root.
 * @returns the name, which may be empty or invalid.
 */
export function nameOf(row: SelectableRow, names: Readonly<Record<string, string>>): string {
  return names[row.sourcePath] ?? row.suggested
}

/**
 * Whether a row is ticked.
 *
 * Absent means ticked: a freshly detected row must not need a click to be
 * included, because "install what you found" is the common case.
 *
 * @param row - the detected row.
 * @param picked - the tick map.
 * @returns whether the row is included.
 */
export function isPicked(row: SelectableRow, picked: PickedMap): boolean {
  return picked[row.sourcePath] !== false
}

/**
 * The rows an install would actually send.
 *
 * A row is included only when it is both ticked and named legally: an unchecked
 * box and a name the harness would reject are two independent reasons to leave it
 * out, and the submit button counts on this being the truth.
 *
 * @param rows - every detected row.
 * @param names - the rename map.
 * @param picked - the tick map.
 * @returns the rows to install, in scan order.
 */
export function rowsToInstall(
  rows: readonly SelectableRow[],
  names: Readonly<Record<string, string>>,
  picked: PickedMap,
): SelectableRow[] {
  return rows.filter((row) => isPicked(row, picked) && SKILL_NAME_RE.test(nameOf(row, names)))
}

/**
 * How many rows could be installed if every one were ticked.
 *
 * Shown beside the selected count so "3 of 5" stays honest when two rows carry an
 * unusable name: they are not "unselected", they are not installable at all.
 *
 * @param rows - every detected row.
 * @param names - the rename map.
 * @returns the number of installable rows.
 */
export function installableCount(rows: readonly SelectableRow[], names: Readonly<Record<string, string>>): number {
  return rows.filter((row) => SKILL_NAME_RE.test(nameOf(row, names))).length
}

/**
 * Set or flip the ticks of the whole list in one action.
 *
 * `all` ticks everything. `invert` flips each row from where it currently is,
 * which is why it needs the current map: "invert" that only ever unticks is a
 * second "clear all" wearing a different label.
 *
 * A row with an unusable name is left out either way: the host would refuse it,
 * so offering to select it would only enable a submit that cannot succeed.
 *
 * @param rows - every detected row.
 * @param names - the rename map.
 * @param picked - the current tick map, read by `invert`.
 * @param mode - `all` ticks everything, `invert` flips every tick.
 * @returns the new tick map.
 */
export function bulkPicked(
  rows: readonly SelectableRow[],
  names: Readonly<Record<string, string>>,
  picked: PickedMap,
  mode: 'all' | 'invert',
): Record<string, boolean> {
  const next: Record<string, boolean> = {}
  for (const row of rows) {
    if (!SKILL_NAME_RE.test(nameOf(row, names))) {
      // Keep the row's own state so an unusable name is reported by its own
      // marker rather than being silently flipped by a bulk action.
      next[row.sourcePath] = isPicked(row, picked)
      continue
    }
    next[row.sourcePath] = mode === 'all' ? true : !isPicked(row, picked)
  }
  return next
}

/** Flip one row. */
export function togglePicked(picked: PickedMap, sourcePath: string): Record<string, boolean> {
  return { ...picked, [sourcePath]: !isPicked({ sourcePath, suggested: '' }, picked) }
}
