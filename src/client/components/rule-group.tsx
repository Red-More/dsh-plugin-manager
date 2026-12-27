/**
 * 一个可折叠的规则分组。
 *
 * 和技能、MCP、子智能体的分组同构。一组对应一个目录层（全局目录，或某个项目
 * 目录的 `.dsh/rules` 与单文件），组头带「在这一层新建」的按钮，和 MCP 的分组
 * 一样。
 *
 * @module dsh-plugin-manager/client/components/rule-group
 */

import type { ReactNode } from 'react'
import type { RuleRow } from '../../shared/rules-types.js'
import type { Translate } from '../hooks.js'
import type { RuleAction, RuleGroup } from '../rules-view.js'
import { RuleRowCard } from './rule-card.js'

/** Props for {@link RuleGroupSection}. */
export interface RuleGroupSectionProps {
  readonly group: RuleGroup
  readonly collapsed: boolean
  readonly tt: Translate
  /** 分组标题旁的说明：全局规则忽略 frontmatter，项目规则按它决定生效方式。 */
  readonly hint: string
  /** 预览中那一行的 key。 */
  readonly openKey: string | null
  /** 正在执行启停的那一行。 */
  readonly busyKey?: string | null
  readonly rowErrors?: Readonly<Record<string, string>> | undefined
  readonly onToggle: () => void
  /** 在这一层新建一条规则。 */
  readonly onAdd?: (() => void) | undefined
  readonly onCommand?: ((row: RuleRow, action: RuleAction) => void) | undefined
  readonly onPreview: (row: RuleRow) => void
  readonly onEdit: (row: RuleRow) => void
  readonly onDelete: (row: RuleRow) => void
}

/**
 * 渲染一个规则分组。
 *
 * @param props - 分组及其行处理函数。
 */
export function RuleGroupSection(props: RuleGroupSectionProps): ReactNode {
  const { group, collapsed, tt } = props
  const title = group.scope === 'global'
    ? tt('rules.groupGlobal')
    : (() => {
        const base = group.dir === null ? '' : group.dir.split(/[\\/]/).filter((part) => part !== '').pop()
        return base === undefined || base === ''
          ? tt('rules.groupLayer')
          : tt('rules.groupLayerNamed', { name: base })
      })()

  return (
    <section className="dsm-group" data-group={group.key}>
      <div className="dsm-groupHeadRow">
        <button
          type="button"
          className="dsm-groupHead"
          aria-expanded={!collapsed}
          title={props.hint}
          onClick={props.onToggle}
        >
          <span className="dsm-caret" aria-hidden="true" />
          <span className="dsm-groupTitle">{title}</span>
          <span className="dsm-groupCount">{tt('list.count', { count: group.rows.length })}</span>
          <span className="dsm-groupRule" aria-hidden="true" />
        </button>
        {props.onAdd === undefined ? null : (
          <button
            type="button"
            className="dsm-groupAdd"
            title={tt(group.scope === 'global' ? 'rules.addGlobal' : 'rules.addProject')}
            aria-label={tt(group.scope === 'global' ? 'rules.addGlobal' : 'rules.addProject')}
            onClick={props.onAdd}
          >
            +
          </button>
        )}
      </div>

      {collapsed ? null : (
        <>
          <p className="dsm-groupHint">{props.hint}</p>
          <div className="dsm-grid">
            {group.rows.map((row) => (
              <RuleRowCard
                key={row.path}
                row={row}
                tt={tt}
                open={props.openKey === row.path}
                busy={props.busyKey === row.path}
                error={props.rowErrors?.[row.path]}
                onCommand={props.onCommand}
                onPreview={props.onPreview}
                onEdit={props.onEdit}
                onDelete={props.onDelete}
              />
            ))}
          </div>
        </>
      )}
    </section>
  )
}
