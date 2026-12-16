/**
 * The enablement control for one skill row.
 *
 * The control is built around one question: **what can this row do next?** The
 * row's state is one of four -- globally enabled, enabled in this workspace,
 * globally disabled, disabled in this workspace -- and both the main button and
 * the caret menu are derived from it, never stored:
 *
 * - the main button always names the reverse of the effective state
 *   (`禁用` while the row is enabled anywhere, `启用` while it is disabled
 *   anywhere) and performs it on the global layer when that layer can be
 *   written, otherwise on the workspace layer;
 * - the caret menu holds exactly the two reverse actions for that state:
 *   `禁用（工作区）` + `禁用` while enabled, `启用` + `启用（工作区）` while
 *   disabled.
 *
 * Because the labels and the commands are computed from the row on every render,
 * a state change can never leave a stale option behind: the menu the user opens
 * next is rebuilt from the row they now see.
 *
 * Two writes are possible for one action. A global action also clears the
 * workspace override, otherwise the override would keep deciding the row and the
 * button would appear to do nothing:
 *
 * | action            | global layer | workspace override |
 * | ----------------- | ------------ | ------------------ |
 * | disable globally  | off          | cleared            |
 * | enable globally   | on           | cleared            |
 * | disable here      | untouched    | `disabled`         |
 * | enable here       | untouched    | `enabled`, or cleared for a row with no file |
 *
 * A provider-backed skill has no file to rewrite, so its global layer cannot be
 * written; the workspace layer is the whole story for it. Disabling it writes a
 * `disabled` override, and enabling it **clears** that override so the provider
 * that owns the body serves the skill again. That is what makes the switch
 * reversible for skills shipped inside a plugin.
 *
 * @module dsh-plugin-manager/client/components/split-button
 */

import type { ReactNode, RefObject } from 'react'
import type { OverrideValue, SkillRow } from '../../shared/types.js'
import type { MessageKey } from '../i18n.js'
import type { Translate } from '../hooks.js'

/** The four states a row can display, named by the layer that decides it. */
export type RowState = 'global-enabled' | 'workspace-enabled' | 'global-disabled' | 'workspace-disabled'

/**
 * The writes one action performs.
 *
 * An omitted layer is left untouched, which is what keeps the four actions to a
 * small table instead of a state machine.
 */
export interface RowCommand {
  /** The global layer's new value. */
  readonly global?: boolean
  /** The workspace override to write; `default` clears it. */
  readonly override?: OverrideValue
}

/** One thing a row control can do. */
export interface RowAction {
  /** Stable React key. */
  readonly key: string
  /** The visible label. */
  readonly label: string
  /** The full sentence, used as the tooltip and the accessible name. */
  readonly title: string
  /** Whether the action must be offered but not run. */
  readonly disabled: boolean
  /** What running it writes. */
  readonly command: RowCommand
}

/** Everything the row's control shows. */
export interface RowActions {
  /** The state the row is in now. */
  readonly state: RowState
  /** The main button: always the reverse of {@link RowState}. */
  readonly main: RowAction
  /** The caret menu, in display order. */
  readonly choices: readonly RowAction[]
}

/** The layer writes one command performs. */
export interface RowWrites {
  /** The global layer's new value, or undefined when it is left alone. */
  readonly global: boolean | undefined
  /** The workspace override to write, or undefined when it is left alone. */
  readonly override: OverrideValue | undefined
}

/**
 * Translate a row's disabled reason into copy.
 *
 * @param skill - the row.
 * @param tt - the translate function.
 * @returns the sentence, or an empty string when nothing is blocked.
 */
export function disabledReason(skill: SkillRow, tt: Translate): string {
  if (skill.reason === 'providerBacked') return tt('reason.providerBacked')
  if (skill.reason === 'noFile') return tt('reason.noFile')
  return ''
}

/** The reason to show, falling back to the copy for the blocked layer. */
function reasonOr(skill: SkillRow, tt: Translate, fallback: MessageKey): string {
  const reason = disabledReason(skill, tt)
  return reason === '' ? tt(fallback) : reason
}

/**
 * Which of the four states the row is in.
 *
 * An override wins over the global layer because it decides the row; without
 * one the skill's own frontmatter does.
 *
 * @param skill - the row.
 * @returns the displayed state.
 */
export function rowStateOf(skill: SkillRow): RowState {
  if (skill.override === 'enabled') return 'workspace-enabled'
  if (skill.override === 'disabled') return 'workspace-disabled'
  return skill.globalModelInvocable ? 'global-enabled' : 'global-disabled'
}

/**
 * How a skill can be invoked right now.
 *
 * `both`: the model sees it and `/name` loads it. `manual-only`: only `/name`.
 * `none`: neither.
 */
export type InvocationKind = 'both' | 'manual-only' | 'none'

/** The effective invocation switches and the label they imply. */
export interface InvocationCapability {
  /** Whether the model catalog includes the skill. */
  readonly model: boolean
  /** Whether `/name` can load the skill. */
  readonly user: boolean
  readonly kind: InvocationKind
}

/**
 * Resolve the invocation switches the runtime actually applies.
 *
 * The shadow candidate decides this, not the frontmatter: an `enabled` override
 * forces both switches on, and a `disabled` override forces both off because it
 * has no body to serve `/name`. Without an override the skill's own switches
 * decide, which is why "globally disabled" still allows `/name`.
 *
 * @param skill - the row.
 * @returns the effective switches plus the capsule they call for.
 */
export function invocationCapability(skill: SkillRow): InvocationCapability {
  // A leftover record serves nothing: the skill behind it is gone.
  if (skill.orphaned) return { model: false, user: false, kind: 'none' }
  const model =
    skill.override === 'enabled' ? true : skill.override === 'disabled' ? false : skill.globalModelInvocable
  const user =
    skill.override === 'enabled' ? true : skill.override === 'disabled' ? false : skill.globalUserInvocable
  return { model, user, kind: model ? 'both' : user ? 'manual-only' : 'none' }
}

/**
 * The writes one command actually performs.
 *
 * A command that names the global layer is a no-op there unless the row has a
 * writable file, which is what keeps a provider-backed row from asking the host
 * for a write it must refuse.
 *
 * @param skill - the row being acted on.
 * @param command - the requested write.
 * @returns the writes to send, in order.
 */
export function writesOf(skill: SkillRow, command: RowCommand): RowWrites {
  const canWriteGlobal = skill.fileWritable && skill.path !== null
  return {
    global: canWriteGlobal ? command.global : undefined,
    override: command.override,
  }
}

/**
 * The row fields one command leaves behind.
 *
 * The panel applies this optimistically, which is what keeps the button label,
 * the status pill and the menu in step with the click instead of waiting for a
 * refetch.
 *
 * @param skill - the row before the command.
 * @param command - the requested write.
 * @returns the fields to patch into the row.
 */
export function applyCommand(
  skill: SkillRow,
  command: RowCommand,
): Pick<SkillRow, 'override' | 'globalModelInvocable' | 'effectiveEnabled'> {
  const nextOverride = command.override ?? skill.override
  // Clearing an override with no global write hands the row back to its provider.
  // The request was "on", which is the state to show until the read-back names
  // what the provider really reports.
  const givesBack = command.override === 'default' && command.global === undefined
  const nextGlobal = command.global ?? (givesBack ? true : skill.globalModelInvocable)
  const effective = nextOverride === 'enabled' ? true : nextOverride === 'disabled' ? false : nextGlobal
  return { override: nextOverride, globalModelInvocable: nextGlobal, effectiveEnabled: effective }
}

/**
 * Derive the main action and the caret menu for one row.
 *
 * The two reverse directions are always offered; only the layers this row can
 * actually write are enabled. Nothing is memoized on purpose: the caller renders
 * this from the row it just received, so a state change replaces both the label
 * and the commands in the same commit.
 *
 * @param skill - the row being acted on.
 * @param tt - the translate function.
 * @returns the state, the main action and the two menu choices.
 */
export function rowActions(skill: SkillRow, tt: Translate): RowActions {
  // A record whose skill no longer exists has one honest action: delete it.
  // Offering enable/disable would promise a switch over something that is gone.
  if (skill.orphaned) {
    const clear: RowAction = {
      key: 'clear',
      label: tt('row.clearConfig'),
      title: tt('row.clearConfigHint'),
      disabled: false,
      command: { override: 'default' },
    }
    return { state: rowStateOf(skill), main: { ...clear, key: 'main' }, choices: [] }
  }

  // Rewriting the global layer needs a real, writable file; the workspace layer
  // always accepts a `disabled` override, and accepts `enabled` where a body can
  // be served (a file), or by clearing the override (a provider-backed skill).
  const canWriteGlobal = skill.fileWritable && skill.path !== null
  const overridden = skill.override !== 'default'
  const canEnableHere = skill.hasFile || overridden
  const globalReason = reasonOr(skill, tt, 'reason.noFile')
  const hereReason = reasonOr(skill, tt, 'reason.providerBacked')

  const disableGlobal: RowAction = {
    key: 'global-off',
    label: tt('split.disable'),
    title: canWriteGlobal ? tt('action.disableGlobal') : globalReason,
    disabled: !canWriteGlobal,
    command: { global: false, override: 'default' },
  }

  const enableGlobal: RowAction = {
    key: 'global-on',
    label: tt('split.enable'),
    title: canWriteGlobal ? tt('action.enableGlobal') : globalReason,
    disabled: !canWriteGlobal,
    command: { global: true, override: 'default' },
  }

  const disableHere: RowAction = {
    key: 'workspace-off',
    label: tt('split.disableWorkspace'),
    // Disabling never needs a body, so this direction is always available.
    title: tt('action.disableWorkspace'),
    disabled: false,
    command: { override: 'disabled' },
  }

  const enableHere: RowAction = {
    key: 'workspace-on',
    label: tt('split.enableWorkspace'),
    title: canEnableHere ? tt('action.enableWorkspace') : hereReason,
    disabled: !canEnableHere,
    // A file lets the workspace force the skill on. A provider-backed skill has
    // no body of its own, so the only way back on is to drop our `disabled`
    // override and let the owning provider serve it again.
    command: { override: skill.hasFile ? 'enabled' : 'default' },
  }

  const enabled = skill.effectiveEnabled
  const choices = enabled ? [disableHere, disableGlobal] : [enableGlobal, enableHere]

  // The main button speaks for the row, so it says `启用` / `禁用` rather than
  // naming a scope: the scope follows from which layer can be written.
  const main: RowAction = enabled
    ? canWriteGlobal
      ? { ...disableGlobal, key: 'main' }
      : { ...disableHere, key: 'main', label: tt('split.disable') }
    : canWriteGlobal
      ? { ...enableGlobal, key: 'main' }
      : { ...enableHere, key: 'main', label: tt('split.enable') }

  return { state: rowStateOf(skill), main, choices }
}

/** The fields the split control needs from any action shape. */
export interface SplitAction {
  readonly label: string
  readonly title: string
  readonly disabled: boolean
}

/** Props for {@link EnablementSplit}. */
export interface EnablementSplitProps<A extends SplitAction = RowAction> {
  /** The main action, from {@link rowActions} or the MCP action builder. */
  readonly main: A
  readonly busy: boolean
  readonly tt: Translate
  /** Anchors the caret menu owned by the card. */
  readonly caretRef: RefObject<HTMLButtonElement | null>
  readonly menuOpen: boolean
  readonly onMenuToggle: () => void
  readonly onRun: (action: A) => void
  /** Whether the caret has a menu to open; leftovers have none. */
  readonly showCaret: boolean
}

/**
 * Render the split enablement control.
 *
 * This component renders only the two buttons. The menu itself is rendered by
 * the card, at a level with no clipping or transformed ancestor -- a fixed
 * position menu inside this control would be cut off by the control's own
 * rounded-corner `overflow`.
 *
 * @param props - the main action, the caret wiring and the runner.
 */
export function EnablementSplit<A extends SplitAction>(props: EnablementSplitProps<A>): ReactNode {
  const { main, busy, tt } = props

  return (
    <div className="dsm-split">
      <button
        type="button"
        className="dsm-splitMain"
        title={main.title}
        aria-label={main.title}
        disabled={busy || main.disabled}
        onClick={() => props.onRun(main)}
      >
        {main.label}
      </button>

      {props.showCaret ? (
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
      ) : null}
    </div>
  )
}
