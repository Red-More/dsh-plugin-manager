/**
 * One skill card.
 *
 * Three stacked regions:
 * 1. identity (tile, name, tags);
 * 2. the description, clamped to two lines;
 * 3. one action bar -- the status pill and, when the row cannot serve a
 *    direction, the reason note; then the split control and the settings (more)
 *    trigger.
 *
 * The reasons a row used to grow a fourth line are gone. The reason note lives
 * in the action bar and shrinks with an ellipsis (the full sentence stays in its
 * tooltip) instead of pushing the split control and the more trigger onto a row
 * of their own: with three call sites -- global, workspace and provider-backed --
 * the buttons sat at three different heights, and a grid of cards never lined
 * up. Nothing may be added between the note and the buttons without keeping them
 * on this single row.
 *
 * The bar's right-hand controls keep their width whatever the left side says:
 * the pill and the note give up text with an ellipsis first, so the split control
 * and the more trigger sit at the same place on every card.
 *
 * Both menus are hosted here rather than inside the controls that open them: the
 * card root has no `overflow`, no resting `transform` and no reduced opacity,
 * which is what lets a fixed-position menu escape the scrolling column instead
 * of being clipped by it or covered by the next card. The press animation
 * applies a transform only while the card is held (`data-pressed`), never at
 * rest, so an open menu is never re-anchored.
 *
 * A single click on the card's own surface opens the preview; clicks that start
 * on a control (or the popup menus) belong to that control. The card is also a
 * focus target: Enter and Space do the same as the click.
 *
 * @module dsh-plugin-manager/client/components/skill-card
 */

import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import type { SkillRow } from '../../shared/types.js'
import { usePopover, type Translate } from '../hooks.js'
import { AnchoredMenu } from './anchored-menu.js'
import { EnablementSplit, disabledReason, invocationCapability, rowActions, type RowCommand } from './split-button.js'
import { SkillGlyph } from './icons.js'

/** Props for {@link SkillCard}. */
export interface SkillCardProps {
  readonly skill: SkillRow
  readonly busy: boolean
  readonly tt: Translate
  readonly error: string | undefined
  /** Run one enablement command for this row. */
  readonly onCommand: (skill: SkillRow, command: RowCommand) => void
  readonly onEdit: (skill: SkillRow) => void
  readonly onDuplicate: (skill: SkillRow) => void
  readonly onDelete: (skill: SkillRow) => void
  /** Open the side preview for this row; absent when nothing can show it. */
  readonly onPreview: ((skill: SkillRow) => void) | undefined
  /** Whether this row is the one the preview shows. */
  readonly open: boolean
}

/**
 * Render one skill card.
 *
 * @param props - the row and its handlers.
 */
export function SkillCard(props: SkillCardProps): ReactNode {
  const { skill, busy, tt, error, open } = props
  const shadowed = skill.shadowedBy !== null
  const providerBacked = !skill.hasFile
  const workspaceScoped = skill.category === 'workspace'
  const overrideScoped = skill.override !== 'default'
  const reason = disabledReason(skill, tt)
  const [pressed, setPressed] = useState(false)

  const onPreview = props.onPreview
  /**
   * Whether a pointer or key event started on a control inside the card.
   *
   * Clicks on a control belong to that control: letting them bubble would open
   * the preview and also run the button, which for the split control means
   * toggling and untoggling the row. The menus are rendered inside the card
   * root, so they count as controls too.
   */
  const fromControl = (target: EventTarget | null): boolean =>
    typeof Element !== 'undefined' &&
    target instanceof Element &&
    target.closest('button, a, input, select, textarea, [role="menu"], [role="menuitem"]') !== null

  const requestPreview = (): void => {
    if (onPreview !== undefined) onPreview(skill)
  }

  /** A single click on the card's own surface opens the preview. */
  const onClick = (event: MouseEvent<HTMLDivElement>): void => {
    if (onPreview === undefined || fromControl(event.target)) return
    requestPreview()
  }

  /** Press feedback: shrink and darken while the pointer holds the card. */
  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (onPreview === undefined || event.button !== 0 || fromControl(event.target)) return
    setPressed(true)
  }

  const releasePress = (): void => setPressed(false)

  /** Keyboard equivalent of the click: Enter or Space on the focused card. */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (onPreview === undefined || event.target !== event.currentTarget) return
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    if (event.repeat) return
    setPressed(true)
    requestPreview()
  }

  const onKeyUp = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.target !== event.currentTarget) return
    if (event.key === 'Enter' || event.key === ' ') setPressed(false)
  }

  const overrideMenu = usePopover()
  const moreMenu = usePopover()
  const caretRef = useRef<HTMLButtonElement | null>(null)
  const moreRef = useRef<HTMLButtonElement | null>(null)

  const canEdit = skill.hasFile && !skill.linked && skill.fileWritable && skill.path !== null
  // A leftover record has no bundle left to move to the trash. A linked row can
  // be deleted: the host removes the link itself, never the folder it points at,
  // so the action stays safe while editing a shared source through the link
  // would rewrite a bundle this workspace does not own.
  const canDelete = skill.hasFile && !skill.orphaned

  // The status line names the layer that currently decides the row: a workspace
  // override when one is set, otherwise the global frontmatter.
  const statusLabel = overrideScoped
    ? skill.effectiveEnabled
      ? tt('statusPill.workspaceEnabled')
      : tt('statusPill.workspaceDisabled')
    : skill.globalModelInvocable
      ? tt('statusPill.globalEnabled')
      : tt('statusPill.globalDisabled')

  // Rebuilt from the row on every render: a state change replaces the main label
  // and both menu commands in the same commit, so no stale option can linger.
  const actions = rowActions(skill, tt)
  // The invocation capsule names what the model and `/name` actually get; the
  // head-row "manual only" tag it replaces could not tell the two states apart.
  const invocation = invocationCapability(skill)
  // What the action bar explains: a stale record says why it is stale, any other
  // row says why a direction is unavailable.
  const note = skill.orphaned ? tt('row.orphanedNote') : reason

  // One trigger, always the last item of the action bar, so every card holds it
  // at the same place whether or not the row carries a reason.
  const moreButton = (
    <button
      ref={moreRef}
      type="button"
      className="dsm-toolBtn"
      aria-label={tt('action.more')}
      aria-haspopup="menu"
      aria-expanded={moreMenu.open}
      title={tt('action.more')}
      disabled={busy}
      onClick={moreMenu.toggle}
    >
      ⋯
    </button>
  )

  return (
    <div className="dsm-cardWrap">
      <div
        className="dsm-card dsm-skillCard"
        data-shadowed={shadowed ? 'true' : undefined}
        data-enabled={skill.effectiveEnabled ? 'true' : undefined}
        data-state={skill.orphaned ? 'warn' : skill.effectiveEnabled ? 'enabled' : 'disabled'}
        data-tone={skill.orphaned ? 'warn' : undefined}
        data-open={open ? 'true' : undefined}
        data-pressed={pressed ? 'true' : undefined}
        tabIndex={onPreview === undefined ? undefined : 0}
        role={onPreview === undefined ? undefined : 'group'}
        aria-label={onPreview === undefined ? undefined : `${skill.name} — ${tt('detail.openHint')}`}
        title={onPreview === undefined ? undefined : tt('detail.openHint')}
        onClick={onClick}
        onPointerDown={onPointerDown}
        onPointerUp={releasePress}
        onPointerCancel={releasePress}
        onPointerLeave={releasePress}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onBlur={releasePress}
      >
        <div className="dsm-cardHead">
          <span className="dsm-tile" aria-hidden="true">
            <SkillGlyph size={8} filled={skill.effectiveEnabled && !skill.orphaned} />
          </span>
          <span className="dsm-name" title={skill.name}>
            {skill.name}
          </span>
          <span className="dsm-tags">
            {shadowed ? (
              <span
                className="dsm-tag"
                data-tone="warn"
                title={tt('row.shadowedHint', { source: skill.shadowedBy ?? '' })}
              >
                {tt('row.shadowedTag')}
              </span>
            ) : null}
            {workspaceScoped ? (
              <span className="dsm-tag" data-tone="muted" title={skill.workspaceRoot ?? ''}>
                {tt('row.workspaceTag')}
              </span>
            ) : null}
            {providerBacked ? (
              <span className="dsm-tag" data-tone="muted" title={skill.provider}>
                {tt('row.providerTag')}
              </span>
            ) : null}
            {/* A linked row is otherwise indistinguishable from a real folder, so
                the tag is what warns that this name is shared and that the
                delete action will only unlink it. */}
            {skill.linked ? (
              <span className="dsm-tag" data-tone="muted" title={tt('row.linkedHint')}>
                {tt('row.linkedTag')}
              </span>
            ) : null}
          </span>
        </div>

        <span className="dsm-desc" title={skill.description}>
          {skill.description === '' ? tt('list.noDescription') : skill.description}
        </span>

        <div className="dsm-cardFoot">
          <span
            className="dsm-statusPill"
            data-on={!skill.orphaned && skill.effectiveEnabled ? 'true' : undefined}
            data-scoped={!skill.orphaned && overrideScoped ? 'true' : undefined}
            data-tone={skill.orphaned ? 'warn' : undefined}
            title={skill.orphaned ? tt('row.orphanedNote') : statusLabel}
          >
            {skill.orphaned ? tt('row.orphanedPill') : statusLabel}
          </span>
          {/* A stale record explains itself; a second warning capsule would only
              repeat it. */}
          {skill.orphaned || invocation.kind === 'both' ? null : (
            <span
              className="dsm-callChip"
              data-tone={invocation.kind === 'none' ? 'warn' : undefined}
              title={tt(invocation.kind === 'none' ? 'row.unavailableHint' : 'row.userOnlyHint')}
            >
              {tt(invocation.kind === 'none' ? 'row.unavailableTag' : 'row.userOnlyTag')}
            </span>
          )}
          {note === '' ? null : (
            <span className="dsm-cardNote" title={note}>
              {note}
            </span>
          )}
          <span className="dsm-spacer" />
          <EnablementSplit
            main={actions.main}
            busy={busy}
            tt={tt}
            caretRef={caretRef}
            menuOpen={overrideMenu.open}
            onMenuToggle={overrideMenu.toggle}
            onRun={(action) => props.onCommand(skill, action.command)}
            showCaret={actions.choices.length > 0}
          />
          {moreButton}
        </div>

        <AnchoredMenu
          anchor={caretRef}
          open={overrideMenu.open}
          onClose={overrideMenu.close}
          label={tt('switch.submenu')}
        >
          {actions.choices.map((choice) => (
            <button
              key={choice.key}
              type="button"
              role="menuitem"
              className="dsm-menuItem"
              title={choice.title}
              disabled={busy || choice.disabled}
              onClick={() => {
                overrideMenu.close()
                props.onCommand(skill, choice.command)
              }}
            >
              {choice.label}
            </button>
          ))}
        </AnchoredMenu>

        <AnchoredMenu anchor={moreRef} open={moreMenu.open} onClose={moreMenu.close} label={tt('action.more')}>
          <button
            type="button"
            role="menuitem"
            className="dsm-menuItem"
            disabled={!canEdit}
            title={canEdit ? tt('action.edit') : reason}
            onClick={() => {
              moreMenu.close()
              props.onEdit(skill)
            }}
          >
            {tt('action.edit')}
          </button>
          <button
            type="button"
            role="menuitem"
            className="dsm-menuItem"
            onClick={() => {
              moreMenu.close()
              props.onDuplicate(skill)
            }}
          >
            {tt('action.duplicate')}
          </button>
          <button
            type="button"
            role="menuitem"
            className="dsm-menuItem"
            data-danger="true"
            disabled={!canDelete}
            title={canDelete ? tt('action.delete') : reason}
            onClick={() => {
              moreMenu.close()
              props.onDelete(skill)
            }}
          >
            {tt('action.delete')}
          </button>
        </AnchoredMenu>
      </div>

      {error === undefined ? null : (
        <div className="dsm-banner" data-tone="error">
          {error}
        </div>
      )}
    </div>
  )
}
