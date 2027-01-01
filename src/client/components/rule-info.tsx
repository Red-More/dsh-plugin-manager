/**
 * 规则页的说明内容：注入预算、注入方式与作用范围。
 *
 * 这些说明不再常驻规则主视图：它们与技能、MCP、子智能体页共用同一套「标题 +
 * 统计 + 搜索 + 筛选 + 列表」布局，说明内容收进标题旁的信息图标里，悬停或聚焦
 * 时才展开。卡片把预算做成一条可读的进度条，并保留预算语气（接近上限时警告、
 * 超出时错误），因此收起后仍能从信息图标的颜色看出状态。
 *
 * @module dsh-plugin-manager/client/components/rule-info
 */

import type { ReactNode } from 'react'
import type { Translate } from '../hooks.js'
import { budgetRatio, budgetTone, formatRuleBytes } from '../rules-view.js'
import { InfoTip } from './info-tip.js'

/** 规则正文在范围内的占用：已用字节数与一次注入的上限。 */
export interface RuleBudget {
  readonly totalBytes: number
  readonly budgetBytes: number
}

/** Props for {@link RuleInfoContent}. */
export interface RuleInfoContentProps {
  readonly tt: Translate
  /** 当前工作区的预算占用；载荷尚未到达时为 undefined。 */
  readonly budget?: RuleBudget | undefined
}

/**
 * 渲染规则说明卡片的内容。
 *
 * @param props - 翻译函数与预算占用。
 */
export function RuleInfoContent({ tt, budget }: RuleInfoContentProps): ReactNode {
  return (
    <div className="dsm-ruleInfo">
      <p className="dsm-ruleInfoTitle">{tt('rules.info.title')}</p>

      {budget === undefined ? null : (
        <div className="dsm-ruleInfoBudget" data-tone={budgetTone(budget.totalBytes, budget.budgetBytes)}>
          <p className="dsm-ruleInfoBudgetLine">
            {tt('rules.budget', {
              used: formatRuleBytes(budget.totalBytes),
              budget: formatRuleBytes(budget.budgetBytes),
            })}
          </p>
          <div className="dsm-ruleBudgetBar" aria-hidden="true">
            <div
              className="dsm-ruleBudgetFill"
              style={{ width: `${Math.round(budgetRatio(budget.totalBytes, budget.budgetBytes) * 100)}%` }}
            />
          </div>
          <p className="dsm-ruleInfoHint">{tt('rules.budgetHint')}</p>
        </div>
      )}

      <p className="dsm-ruleInfoText">{tt('rules.intro')}</p>
      <ul className="dsm-ruleInfoList">
        <li>{tt('rules.disclaimer.scope')}</li>
        <li>{tt('rules.disclaimer.mention')}</li>
        <li>{tt('rules.disclaimer.notSystem')}</li>
      </ul>
    </div>
  )
}

/** Props for {@link RuleInfoTip}. */
export interface RuleInfoTipProps {
  readonly tt: Translate
  readonly budget?: RuleBudget | undefined
}

/**
 * 渲染规则页标题旁的信息图标与说明卡片。
 *
 * @param props - 翻译函数与预算占用。
 */
export function RuleInfoTip({ tt, budget }: RuleInfoTipProps): ReactNode {
  const tone = budget === undefined ? undefined : budgetTone(budget.totalBytes, budget.budgetBytes)
  return (
    <InfoTip label={tt('rules.info.title')} tone={tone}>
      <RuleInfoContent tt={tt} budget={budget} />
    </InfoTip>
  )
}
