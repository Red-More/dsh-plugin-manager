/**
 * One skill card.
 *
 * Four stacked regions:
 * 1. identity (tile, name, tags);
 * 2. the description on a full-width row of its own;
 * 3. an optional hint row -- the reason pill with the settings (more) trigger;
 * 4. the bottom status bar -- the scope pill on the left, the split control on
 *    the right, and the settings trigger when there is no hint row.
 *
 * The description and the status controls deliberately never share a line: on a
 * narrow card the description lost half its text to the controls, and the reason
 * sentence was pushed into an unlabelled paragraph underneath. Splitting the rows
 * keeps the description readable and gives the reason its capsule back.
 *
 * Both menus are hosted here rather than inside the controls that open them: the
 * card root has no `overflow`, no `transform` and no reduced opacity, which is
 * what lets a fixed-position menu escape the scrolling column instead of being
 * clipped by it or covered by the next card.
 *
 * @module dsh-plugin-manager/client/components/skill-card
 */

import { useRef, type ReactNode } from 'react'
import type { OverrideValue, SkillRow } from '../../shared/types.js'
import { usePopover, type Translate } from '../hooks.js'
import { AnchoredMenu } from './anchored-menu.js'
import { EnablementSplit, splitChoices } from './split-button.js'
import { SkillGlyph } from './icons.js'

/** Props for {@link SkillCard}. */
export interface SkillCardProps {
  readonly skill: SkillRow
  readonly busy: boolean
  readonly tt: Translate
  readonly error: string | undefined
  readonly onToggleGlobal: (skill: SkillRow) => void
  readonly onSetGlobal: (skill: SkillRow, enabled: boolean) => void
  readonly onSetOverride: (skill: SkillRow, value: OverrideValue) => void
  readonly onEdit: (skill: SkillRow) => void
  readonly onDuplicate: (skill: SkillRow) => void
  readonly onDelete: (skill: SkillRow) => void
}

/** Translate a disabled reason key into copy. */
function reasonCopy(skill: SkillRow, tt: Translate): string {
  if (skill.reason === 'providerBacked') return tt('reason.providerBacked')
  if (skill.reason === 'noFile') return tt('reason.noFile')
  return ''
}

/**
 * Render one skill card.
 *
 * @param props - the row and its handlers.
 */
export function SkillCard(props: SkillCardProps): ReactNode {
  const { skill, busy, tt, error } = props
  const shadowed = skill.shadowedBy !== null
  const providerBacked = !skill.hasFile
  const workspaceScoped = skill.category === 'workspace'
  const overrideScoped = skill.override !== 'default'
  const reason = reasonCopy(skill, tt)

  const overrideMenu = usePopover()
  const moreMenu = usePopover()
  const caretRef = useRef<HTMLButtonElement | null>(null)
  const moreRef = useRef<HTMLButtonElement | null>(null)

  const canEdit = skill.hasFile && !skill.linked && skill.fileWritable && skill.path !== null
  const canDelete = skill.hasFile && !skill.linked

  // The status line names the layer that currently decides the row: a workspace
  // override when one is set, otherwise the global frontmatter.
  const statusLabel = overrideScoped
    ? skill.effectiveEnabled
      ? tt('statusPill.workspaceEnabled')
      : tt('statusPill.workspaceDisabled')
    : skill.globalModelInvocable
      ? tt('statusPill.globalEnabled')
      : tt('statusPill.globalDisabled')

  const choices = splitChoices(skill, tt, reason)

  // One trigger, rendered in the hint row when there is a reason to sit beside,
  // otherwise at the end of the bottom status bar.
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
        className="dsm-card"
        data-shadowed={shadowed ? 'true' : undefined}
        data-enabled={skill.effectiveEnabled ? 'true' : undefined}
      >
        <div className="dsm-cardHead">
          <span className="dsm-tile" aria-hidden="true">
            <SkillGlyph size={12} />
          </span>
          <span className="dsm-name" title={skill.name}>
            {skill.name}
          </span>
          <span className="dsm-tags">
            {skill.userOnly ? (
              <span className="dsm-tag" data-tone="muted" title={tt('row.userOnlyHint')}>
                {tt('row.userOnlyTag')}
              </span>
            ) : null}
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
          </span>
        </div>

        <span className="dsm-desc" title={skill.description}>
          {skill.description === '' ? tt('list.noDescription') : skill.description}
        </span>

        {reason === '' ? null : (
          <div className="dsm-cardHint">
            <span className="dsm-cardNote" title={reason}>
              {reason}
            </span>
            <span className="dsm-spacer" />
            {moreButton}
          </div>
        )}

        <div className="dsm-cardFoot">
          <span
            className="dsm-statusPill"
            data-on={skill.effectiveEnabled ? 'true' : undefined}
            data-scoped={overrideScoped ? 'true' : undefined}
            title={statusLabel}
          >
            {statusLabel}
          </span>
          <span className="dsm-spacer" />
          <EnablementSplit
            skill={skill}
            busy={busy}
            tt={tt}
            reason={reason}
            caretRef={caretRef}
            menuOpen={overrideMenu.open}
            onMenuToggle={overrideMenu.toggle}
            onToggleGlobal={props.onToggleGlobal}
          />
          {reason === '' ? moreButton : null}
        </div>

        <AnchoredMenu
          anchor={caretRef}
          open={overrideMenu.open}
          onClose={overrideMenu.close}
          label={tt('switch.submenu')}
        >
          {choices.map((choice) => (
            <button
              key={choice.key}
              type="button"
              role="menuitem"
              className="dsm-menuItem"
              title={choice.title}
              disabled={busy || choice.disabled}
              onClick={() => {
                overrideMenu.close()
                if (choice.scope === 'global') props.onSetGlobal(skill, choice.targetEnabled)
                else props.onSetOverride(skill, choice.targetEnabled ? 'enabled' : 'disabled')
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
