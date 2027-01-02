/**
 * One agent card in the panel.
 *
 * Unified with the skills and MCP cards: the same three-region card (identity,
 * description, one action bar) and the same four-cell enablement split plus
 * more menu. The differences are the ones an agent genuinely needs:
 *
 * - the tile uses the skill glyph;
 * - the description region also names `whenToUse` and team members;
 * - the connection capsule becomes the body-size pill, because prompt size is
 *   the cost this module exists to defer;
 * - the more menu carries preview, edit/copy and delete.
 *
 * @module dsh-plugin-manager/client/components/agent-card
 */

import { useRef, type ReactNode } from 'react'
import type { AgentCard } from '../../shared/agent-types.js'
import { agentEnabledOf, agentRowActions, type AgentAction } from '../agent-view.js'
import { usePopover, type Translate } from '../hooks.js'
import { AnchoredMenu } from './anchored-menu.js'
import { WhaleGlyph } from './icons.js'
import { EnablementSplit } from './split-button.js'

/** Props for {@link AgentRow}. */
export interface AgentRowProps {
  readonly card: AgentCard
  readonly busy: boolean
  readonly tt: Translate
  readonly error?: string | undefined
  readonly onCommand: (card: AgentCard, action: AgentAction) => void
  readonly onPreview: (card: AgentCard) => void
  readonly onEdit: (card: AgentCard) => void
  readonly onCopy: (card: AgentCard) => void
  readonly onDelete: (card: AgentCard) => void
}

/** Render a byte count as a short human size. */
function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}

/**
 * Render one agent card.
 *
 * @param props - the card and its handlers.
 */
export function AgentRow(props: AgentRowProps): ReactNode {
  const { card, busy, tt } = props
  const shadowed = card.shadowedBy !== null
  const route = card.model
  const overrideScoped = (card.override ?? 'default') !== 'default'
  const enabled = agentEnabledOf(card)

  const overrideMenu = usePopover()
  const moreMenu = usePopover()
  const caretRef = useRef<HTMLButtonElement | null>(null)
  const moreRef = useRef<HTMLButtonElement | null>(null)

  // The status line names the layer that decides the card, in the same words
  // the skill and MCP cards use.
  const statusLabel = overrideScoped
    ? enabled
      ? tt('statusPill.workspaceEnabled')
      : tt('statusPill.workspaceDisabled')
    : (card.globalEnabled ?? !card.disabled)
      ? tt('statusPill.globalEnabled')
      : tt('statusPill.globalDisabled')

  const actions = agentRowActions(card, tt)
  const canDelete = card.bodyWritable && !shadowed
  const canEdit = card.bodyWritable && !shadowed
  const canCopy = !card.bodyWritable && !shadowed

  return (
    <div className="dsm-cardWrap">
      <div
        className="dsm-card"
        data-shadowed={shadowed ? 'true' : undefined}
        data-enabled={enabled ? 'true' : undefined}
        data-paused={card.paused === true ? 'true' : undefined}
      >
        <div className="dsm-cardHead">
          <span className="dsm-tile" aria-hidden="true">
            <WhaleGlyph size={22} />
          </span>
          <span className="dsm-name" title={card.name}>
            {card.name}
          </span>
          <span className="dsm-tags">
            {shadowed ? (
              <span className="dsm-tag" data-tone="warn" title={tt('agents.shadowedHint', { source: card.shadowedBy ?? '' })}>
                {tt('agents.shadowedTag')}
              </span>
            ) : null}
            {card.category === 'workspace' ? (
              <span className="dsm-tag" data-tone="muted" title={card.workspaceRoot ?? ''}>
                {tt('row.workspaceTag')}
              </span>
            ) : null}
            {card.team ? <span className="dsm-tag" data-tone="muted">{tt('agents.teamTag')}</span> : null}
            {card.bodyWritable ? null : (
              <span className="dsm-tag" data-tone="muted" title={tt('agents.readonlyHint')}>
                {tt('agents.readonlyTag')}
              </span>
            )}
            {route === null ? null : (
              <span className="dsm-tag" data-tone="muted" title={`${route.provider}/${route.model}`}>
                {tt('agents.modelTag', { model: route.model })}
              </span>
            )}
          </span>
        </div>

        <span className="dsm-desc" title={card.description}>
          {card.description}
        </span>

        {card.whenToUse === null ? null : (
          <span className="dsm-desc" title={card.whenToUse}>
            {card.whenToUse}
          </span>
        )}

        {card.team && card.members.length > 0 ? (
          <span className="dsm-desc" title={card.members.join(', ')}>
            {card.members.join(' · ')}
          </span>
        ) : null}

        <div className="dsm-cardFoot">
          <span
            className="dsm-statusPill"
            data-on={!shadowed && enabled ? 'true' : undefined}
            data-scoped={!shadowed && overrideScoped ? 'true' : undefined}
            data-tone={card.paused === true ? 'warn' : undefined}
            title={card.paused === true ? tt('mcp.reason.paused') : statusLabel}
          >
            {card.paused === true ? tt('mcp.row.pausedPill') : statusLabel}
          </span>
          <span className="dsm-callChip" title={tt('agents.bodySizeHint')}>
            {tt('agents.bodySize', { size: sizeLabel(card.bodyBytes) })}
          </span>
          {card.disabled && !card.paused ? (
            <span className="dsm-cardNote" title={tt('agents.disabledTag')}>
              {tt('agents.disabledTag')}
            </span>
          ) : null}
          <span className="dsm-spacer" />
          {shadowed ? null : (
            <>
              <EnablementSplit
                main={actions.main}
                busy={busy}
                tt={tt}
                caretRef={caretRef}
                menuOpen={overrideMenu.open}
                onMenuToggle={overrideMenu.toggle}
                onRun={(action) => props.onCommand(card, action)}
                showCaret={actions.choices.length > 0}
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
            </>
          )}
        </div>

        {shadowed ? null : (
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
                  props.onCommand(card, choice)
                }}
              >
                {choice.label}
              </button>
            ))}
          </AnchoredMenu>
        )}

        {shadowed ? null : (
          <AnchoredMenu anchor={moreRef} open={moreMenu.open} onClose={moreMenu.close} label={tt('action.more')}>
            <button
              type="button"
              role="menuitem"
              className="dsm-menuItem"
              onClick={() => {
                moreMenu.close()
                props.onPreview(card)
              }}
            >
              {tt('agents.preview')}
            </button>
            {canEdit ? (
              <button
                type="button"
                role="menuitem"
                className="dsm-menuItem"
                disabled={busy}
                onClick={() => {
                  moreMenu.close()
                  props.onEdit(card)
                }}
              >
                {tt('action.edit')}
              </button>
            ) : null}
            {canCopy ? (
              <button
                type="button"
                role="menuitem"
                className="dsm-menuItem"
                disabled={busy}
                onClick={() => {
                  moreMenu.close()
                  props.onCopy(card)
                }}
              >
                {tt('agents.copy')}
              </button>
            ) : null}
            <button
              type="button"
              role="menuitem"
              className="dsm-menuItem"
              data-danger="true"
              disabled={busy || !canDelete}
              title={canDelete ? undefined : tt('agents.readonlyHint')}
              onClick={() => {
                moreMenu.close()
                props.onDelete(card)
              }}
            >
              {tt('action.delete')}
            </button>
          </AnchoredMenu>
        )}
      </div>

      {props.error === undefined ? null : (
        <div className="dsm-banner" data-tone="error">
          {props.error}
        </div>
      )}
    </div>
  )
}
