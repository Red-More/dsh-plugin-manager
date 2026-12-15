/**
 * One collapsible source group holding a grid of skill cards.
 *
 * @module dsh-plugin-manager/client/components/skill-group
 */

import type { ReactNode } from 'react'
import type { SkillGroup, SkillRow } from '../../shared/types.js'
import type { Translate } from '../hooks.js'
import { SkillCard } from './skill-card.js'
import type { RowCommand } from './split-button.js'

/** Props for {@link SkillGroupSection}. */
export interface SkillGroupSectionProps {
  readonly group: SkillGroup
  readonly collapsed: boolean
  readonly locale: string
  readonly tt: Translate
  readonly busyKey: string | null
  readonly rowErrors: Readonly<Record<string, string>>
  readonly onToggle: () => void
  readonly onCommand: (skill: SkillRow, command: RowCommand) => void
  readonly onEdit: (skill: SkillRow) => void
  readonly onDuplicate: (skill: SkillRow) => void
  readonly onDelete: (skill: SkillRow) => void
  /** The row the side preview shows, if any, keyed like a card. */
  readonly openKey: string | null
  /** Open the side preview; absent when the shell cannot host one. */
  readonly onPreview: ((skill: SkillRow) => void) | undefined
}

/** Stable key for one row. */
export function rowKey(skill: SkillRow): string {
  return `${skill.source}\u0000${skill.name}\u0000${skill.path ?? ''}`
}

/**
 * Render a source group.
 *
 * @param props - the group plus card handlers, forwarded unchanged.
 */
export function SkillGroupSection(props: SkillGroupSectionProps): ReactNode {
  const { group, collapsed, tt } = props
  const label = props.locale.toLowerCase().startsWith('zh') ? group.label.zh : group.label.en

  return (
    <div className="dsm-group">
      <button
        type="button"
        className="dsm-groupHead"
        aria-expanded={!collapsed}
        title={group.root ?? label}
        onClick={props.onToggle}
      >
        <span className="dsm-caret" aria-hidden="true" />
        <span className="dsm-groupTitle">{label}</span>
        <span className="dsm-groupCount">{tt('list.count', { count: group.skills.length })}</span>
        <span className="dsm-groupRule" aria-hidden="true" />
      </button>

      {collapsed ? null : (
        <div className="dsm-grid">
          {group.skills.map((skill) => {
            const key = rowKey(skill)
            return (
              <SkillCard
                key={`card-${key}`}
                skill={skill}
                busy={props.busyKey === key}
                tt={tt}
                error={props.rowErrors[key]}
                onCommand={props.onCommand}
                onEdit={props.onEdit}
                onDuplicate={props.onDuplicate}
                onDelete={props.onDelete}
                open={props.openKey === key}
                onPreview={props.onPreview}
              />
            )
          })}
        </div>
      )}
    </div>
  )
}
