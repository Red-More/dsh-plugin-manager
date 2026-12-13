/**
 * Combining the two enablement layers into one effective state.
 *
 * The global layer lives in the skill's own frontmatter; the workspace layer
 * lives in this plugin's override store. This module is pure: given a row, its
 * override and the workspace, it says what the model actually gets and which
 * controls are honest to offer.
 *
 * @module dsh-plugin-manager/host/enablement/resolve
 */

import type { DisabledReason, OverrideValue, ScanRow, SkillRow } from '../../shared/types.js'

/** Inputs for resolving one row. */
export interface ResolveInput {
  readonly row: ScanRow
  /** The override recorded for the workspace in view, or undefined. */
  readonly override: Exclude<OverrideValue, 'default'> | undefined
}

/** The resolved state of one skill in one workspace. */
export interface ResolvedEnablement {
  readonly override: OverrideValue
  readonly effectiveEnabled: boolean
  readonly userOnly: boolean
  readonly fileWritable: boolean
  readonly overrideWritable: boolean
  readonly reason: DisabledReason
}

/**
 * Resolve the effective enablement of one skill.
 *
 * Rules:
 * - No override → the global layer decides.
 * - Override `disabled` → off, and it needs no body, so it works for every skill.
 * - Override `enabled` → on, but only where a readable file exists to serve.
 *
 * `effectiveEnabled` deliberately tracks the *model* switch, because that is the
 * one control the panel offers. A user-only skill is reported as off with
 * `userOnly: true` so the UI can say "manual only" instead of implying it is gone.
 *
 * @param input - the row and its override.
 * @returns the resolved state.
 */
export function resolveEnablement(input: ResolveInput): ResolvedEnablement {
  const { row } = input
  const override: OverrideValue = input.override ?? 'default'

  const globalEnabled = row.modelInvocable
  let effectiveEnabled: boolean
  if (override === 'enabled') effectiveEnabled = true
  else if (override === 'disabled') effectiveEnabled = false
  else effectiveEnabled = globalEnabled

  // `/name` follows the same layer as the model switch: a workspace override
  // forces both (the shadow candidate does), otherwise the skill's own
  // `user-invocable` decides. Deriving it from the frontmatter alone would keep
  // calling a workspace-disabled skill "manual only" when `/name` is gone too.
  const effectiveUserInvocable = override === 'enabled' ? true : override === 'disabled' ? false : row.userInvocable

  // Rewriting frontmatter requires a real, non-symlinked file.
  const fileWritable = row.hasFile && !row.linked
  // Enabling per workspace needs a readable body; disabling never does.
  const overrideWritable = override === 'disabled' || row.hasFile

  let reason: DisabledReason = null
  if (!overrideWritable) reason = 'providerBacked'
  else if (!row.hasFile) reason = 'noFile'

  return {
    override,
    effectiveEnabled,
    userOnly: !effectiveEnabled && effectiveUserInvocable,
    fileWritable,
    overrideWritable,
    reason,
  }
}

/**
 * Apply the resolved state to a row.
 *
 * @param row - the scanned row.
 * @param resolved - the resolved enablement.
 * @returns the row the browser consumes.
 */
export function decorateRow(row: ScanRow, resolved: ResolvedEnablement): SkillRow {
  return {
    ...row,
    globalModelInvocable: row.modelInvocable,
    globalUserInvocable: row.userInvocable,
    override: resolved.override,
    effectiveEnabled: resolved.effectiveEnabled,
    userOnly: resolved.userOnly,
    fileWritable: resolved.fileWritable,
    overrideWritable: resolved.overrideWritable,
    reason: resolved.reason,
    // Only the catalog rebuilds a row from a leftover record.
    orphaned: false,
  }
}
