/**
 * The enablement control for one skill row.
 *
 * One model, two layers:
 * - The left half is the **global** switch. Clicking it flips the global state
 *   (frontmatter) and nothing else.
 * - The caret opens **workspace overrides**: follow the global state, force on
 *   here, or force off here.
 *
 * The label always shows what actually happens in this workspace. When a
 * workspace override is in force the label gains a `(workspace)` marker, so a
 * row that disagrees with its global state is never a mystery.
 *
 * This component renders only the two buttons. The menu itself is rendered by the
 * card, at a level with no clipping or transformed ancestor -- a fixed-position
 * menu inside this control would be cut off by the control's own rounded-corner
 * `overflow`.
 *
 * @module dsh-plugin-manager/client/components/split-button
 */

import type { ReactNode, RefObject } from 'react'
import type { SkillRow } from '../../shared/types.js'
import type { Translate } from '../hooks.js'

/** Props for {@link EnablementSplit}. */
export interface EnablementSplitProps {
  readonly skill: SkillRow
  readonly busy: boolean
  readonly tt: Translate
  /** Why a direction is unavailable, already translated; empty when none. */
  readonly reason: string
  /** Anchors the workspace-override menu owned by the card. */
  readonly caretRef: RefObject<HTMLButtonElement | null>
  readonly menuOpen: boolean
  readonly onMenuToggle: () => void
  readonly onToggleGlobal: (skill: SkillRow) => void
}

/**
 * Render the split enablement control.
 *
 * @param props - the row, the caret wiring and the global toggle.
 */
export function EnablementSplit(props: EnablementSplitProps): ReactNode {
  const { skill, busy, tt, reason } = props

  const scoped = skill.override !== 'default'
  const canEditGlobal = skill.fileWritable && skill.path !== null

  const label = scoped
    ? skill.effectiveEnabled
      ? tt('row.enabledScoped')
      : tt('row.disabledScoped')
    : skill.effectiveEnabled
      ? tt('row.enabled')
      : tt('row.disabled')

  const hint = tt('row.globalHint', {
    global: skill.globalModelInvocable ? tt('row.enabled') : tt('row.disabled'),
    scoped: skill.effectiveEnabled ? tt('row.enabled') : tt('row.disabled'),
  })

  return (
    <div className="dsm-split">
      <button
        type="button"
        className="dsm-splitMain"
        data-on={skill.effectiveEnabled ? 'true' : undefined}
        data-scoped={scoped ? 'true' : undefined}
        aria-pressed={skill.globalModelInvocable}
        title={canEditGlobal ? hint : reason || tt('reason.noFile')}
        disabled={busy || !canEditGlobal}
        onClick={() => props.onToggleGlobal(skill)}
      >
        <span className="dsm-splitDot" aria-hidden="true" />
        <span>{label}</span>
      </button>

      <button
        ref={props.caretRef}
        type="button"
        className="dsm-splitCaret"
        aria-label={tt('switch.submenu')}
        aria-haspopup="menu"
        aria-expanded={props.menuOpen}
        title={tt('switch.submenu')}
        disabled={busy}
        onClick={props.onMenuToggle}
      >
        <span className="dsm-caretGlyph" aria-hidden="true" />
      </button>
    </div>
  )
}