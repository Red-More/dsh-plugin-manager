/**
 * One skill card.
 *
 * Three stacked rows: identity, the state line with its controls, and an optional
 * full-width note. The note is deliberately *not* inline with the description --
 * competing for one line made both illegible -- so it wraps on its own row
 * underneath.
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
import { EnablementSplit } from './split-button.js'
import { SkillGlyph } from './icons.js'

/** Props for {@link SkillCard}. */
export interface SkillCardProps {
  readonly skill: SkillRow
  readonly busy: boolean
  readonly tt: Translate
  readonly error: string | undefined
  readonly onToggleGlobal: (skill: SkillRow) => void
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
  const reason = reasonCopy(skill, tt)

  const overrideMenu = usePopover()
  const moreMenu = usePopover()
  const caretRef = useRef<HTMLButtonElement | null>(null)
  const moreRef = useRef<HTMLButtonElement | null>(null)

  // Enabling per workspace needs a readable body the shadow provider can serve.
  const canEnableHere = skill.hasFile || skill.overrideWritable
  const canEdit = skill.hasFile && !skill.linked && skill.fileWritable && skill.path !== null
  const canDelete = skill.hasFile && !skill.linked

  /** The workspace choices, in the order the menu shows them. */
  const choices: ReadonlyArray<{
    readonly key: string
    readonly value: OverrideValue
    readonly label: string
    readonly disabled: boolean
  }> = [
    { key: 'ws-default', value: 'default', label: tt('menu.wsDefault'), disabled: false },
    { key: 'ws-on', value: 'enabled', label: tt('menu.wsOn'), disabled: !canEnableHere },
    { key: 'ws-off', value: 'disabled', label: tt('menu.wsOff'), disabled: false },
  ]

  return (
    <div className="dsm-cardWrap">
      <div
        className="dsm-card"
        data-shadowed={shadowed ? 'true' : undefined}
        data-enabled={skill.effectiveEnabled ? 'true' : undefined}
      >
        <div className="dsm-cardHead">
          <span className="dsm-tile" aria-hidden="true">
            <SkillGlyph size={15} />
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

        <div className="dsm-cardBody">
          <span className="dsm-desc" title={skill.description}>
            {skill.description === '' ? tt('list.noDescription') : skill.description}
          </span>

          <div className="dsm-cardTools">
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
          </div>
        </div>

        {reason === '' ? null : <p className="dsm-cardNote">{reason}</p>}

        <AnchoredMenu
          anchor={caretRef}
          open={overrideMenu.open}
          onClose={overrideMenu.close}
          label={tt('switch.submenu')}
        >
          {choices.map((choice) => {
            const active = skill.override === choice.value
            return (
              <button
                key={choice.key}
                type="button"
                role="menuitemradio"
                className="dsm-menuItem"
                data-active={active ? 'true' : undefined}
                aria-checked={active}
                title={choice.disabled ? reason || tt('reason.providerBacked') : choice.label}
                disabled={busy || choice.disabled}
                onClick={() => {
                  overrideMenu.close()
                  props.onSetOverride(skill, choice.value)
                }}
              >
                {choice.label}
              </button>
            )
          })}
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