/**
 * One agent card in the panel.
 *
 * The card shows routing metadata only — that is all the model ever sees of a
 * card, so showing exactly the same fields keeps the panel honest about what a
 * role is worth. The prompt body is reachable through Preview, and its size is
 * shown as a hint because that size is the cost the mode exists to defer.
 *
 * @module dsh-plugin-manager/client/components/agent-card
 */

import type { ReactNode } from 'react'
import type { AgentCard } from '../../shared/agent-types.js'
import type { Translate } from '../hooks.js'
import { SkillGlyph } from './icons.js'

/** Props for {@link AgentRow}. */
export interface AgentRowProps {
  readonly card: AgentCard
  readonly busy: boolean
  readonly tt: Translate
  /** Delegation is wired in this composition. */
  readonly delegationReady: boolean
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

  return (
    <div className="dsm-cardWrap">
      <div className="dsm-card" data-shadowed={shadowed ? 'true' : undefined}>
        <div className="dsm-cardHead">
          <span className="dsm-tile" aria-hidden="true">
            <SkillGlyph size={8} />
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
            {card.team ? <span className="dsm-tag" data-tone="muted">{tt('agents.teamTag')}</span> : null}
            {card.disabled ? <span className="dsm-tag" data-tone="warn">{tt('agents.disabledTag')}</span> : null}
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
          <span className="dsm-statusPill" data-on={!shadowed && !card.disabled ? 'true' : undefined}>
            {tt('agents.bodySize', { size: sizeLabel(card.bodyBytes) })}
          </span>
          <span className="dsm-spacer" />
          <button type="button" className="dsm-toolBtn" disabled={busy} onClick={() => props.onPreview(card)}>
            {tt('agents.preview')}
          </button>
          {shadowed ? null : card.bodyWritable ? (
            <button type="button" className="dsm-toolBtn" disabled={busy} onClick={() => props.onEdit(card)}>
              {tt('agents.edit')}
            </button>
          ) : (
            <button type="button" className="dsm-toolBtn" disabled={busy} onClick={() => props.onCopy(card)}>
              {tt('agents.copy')}
            </button>
          )}
          <button
            type="button"
            className="dsm-toolBtn"
            data-danger="true"
            disabled={busy || !card.bodyWritable || shadowed}
            title={card.bodyWritable ? (shadowed ? tt('agents.shadowedHint', { source: card.shadowedBy ?? '' }) : undefined) : tt('agents.readonlyHint')}
            onClick={() => props.onDelete(card)}
          >
            {tt('agents.delete')}
          </button>
        </div>
      </div>
    </div>
  )
}
