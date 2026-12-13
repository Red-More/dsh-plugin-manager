/**
 * The enablement control for one skill row.
 *
 * One model, two layers:
 * - The left half is the **global** switch. Clicking it flips the global state
 *   (frontmatter) and nothing else.
 * - The caret opens the two actions that can flip the state shown on the left:
 *   the global action and the workspace action. The menu never mirrors the full
 *   three-value override model; it always offers exactly the two directions that
 *   make sense for the current state.
 *
 * The left label carries only the effective state ("已启用" / "已禁用"). The
 * scope (global or this workspace) is shown separately by the status pill in the
 * card footer, so the label can never grow into a long parenthesised variant.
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

/** One action offered by the split button's caret menu. */
export interface SplitChoice {
  /** Stable React key. */
  readonly key: string
  /** Which layer this action writes to. */
  readonly scope: 'global' | 'workspace'
  /** The state the action tries to reach. */
  readonly targetEnabled: boolean
  /** The visible label. */
  readonly label: string
  /** Why the action is unavailable, already translated; empty when available. */
  readonly title: string
  /** Whether the action must be disabled. */
  readonly disabled: boolean
}

/**
 * Derive the two caret actions for the state shown on the left.
 *
 * - Left says "已禁用" → "启用" (global) and "启用（工作区）".
 * - Left says "已启用" → "禁用" (global) and "禁用（工作区）".
 *
 * The workspace direction is unavailable when enabling would need a body the
 * row cannot serve; disabling is always possible. The global direction needs a
 * writable, non-symlinked file.
 *
 * @param skill - the row being acted on.
 * @param tt - the translate function.
 * @param reason - the row's translated disabled reason, or an empty string.
 * @returns exactly two choices, in menu order.
 */
export function splitChoices(skill: SkillRow, tt: Translate, reason: string): readonly SplitChoice[] {
  const canEditGlobal = skill.fileWritable && skill.path !== null
  const canEnableHere = skill.hasFile || skill.overrideWritable
  const globalReason = canEditGlobal ? '' : reason || tt('reason.noFile')
  const workspaceReason = canEnableHere ? '' : reason || tt('reason.providerBacked')
  // A global action that would write the value already in the frontmatter is a
  // no-op; disabling it keeps the two fixed choices honest.
  const globalAlready = (target: boolean): boolean => skill.globalModelInvocable === target
  const globalTitle = (target: boolean, action: string): string => {
    if (!canEditGlobal) return globalReason
    return globalAlready(target) ? tt('split.globalAlready') : action
  }

  if (skill.effectiveEnabled) {
    return [
      {
        key: 'global-off',
        scope: 'global',
        targetEnabled: false,
        label: tt('split.disable'),
        title: globalTitle(false, tt('split.disable')),
        disabled: !canEditGlobal || globalAlready(false),
      },
      {
        key: 'workspace-off',
        scope: 'workspace',
        targetEnabled: false,
        label: tt('split.disableWorkspace'),
        title: tt('split.disableWorkspace'),
        disabled: false,
      },
    ]
  }

  return [
    {
      key: 'global-on',
      scope: 'global',
      targetEnabled: true,
      label: tt('split.enable'),
      title: globalTitle(true, tt('split.enable')),
      disabled: !canEditGlobal || globalAlready(true),
    },
    {
      key: 'workspace-on',
      scope: 'workspace',
      targetEnabled: true,
      label: tt('split.enableWorkspace'),
      title: canEnableHere ? tt('split.enableWorkspace') : workspaceReason,
      disabled: !canEnableHere,
    },
  ]
}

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

  const canEditGlobal = skill.fileWritable && skill.path !== null
  const label = skill.effectiveEnabled ? tt('row.enabled') : tt('row.disabled')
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
        aria-pressed={skill.effectiveEnabled}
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
