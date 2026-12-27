/**
 * 一条规则的预览：属性加渲染后的正文。
 *
 * 正文是规则里唯一值得渲染成 Markdown 的东西——它就是模型会读到的原文，而不是
 * 一段给人看的摘要，所以这里用 {@link MarkdownView} 渲染而不是放进 `<pre>`。
 *
 * 预览同时回答两个列表里答不了的问题：这条规则实际生效时模型看到的是什么（始终
 * 生效是整段正文，智能生效只有名字和描述，手动生效则要提到才进上下文），以及它
 * 具体写在哪个目录。
 *
 * @module dsh-plugin-manager/client/components/rule-detail
 */

import { useEffect, useState, type ReactNode } from 'react'
import { ruleMention } from '../../shared/rules-constants.js'
import type { RuleDetail, RuleRow } from '../../shared/rules-types.js'
import type { Translate } from '../hooks.js'
import type { RulesApi } from '../rules-api.js'
import { formatRuleBytes, ruleModeLabelKey } from '../rules-view.js'
import { MarkdownView } from './markdown-view.js'

/** Props for {@link RuleDetailDialog}. */
export interface RuleDetailDialogProps {
  readonly api: RulesApi
  readonly tt: Translate
  readonly row: RuleRow
  readonly workspace: string | undefined
  readonly onClose: () => void
  readonly onEdit: (row: RuleRow) => void
}

/** 预览里的一行属性。 */
function Property({ label, children }: { readonly label: string; readonly children: ReactNode }): ReactNode {
  return (
    <div className="dsm-detailProp">
      <p className="dsm-detailPropLabel">{label}</p>
      <p className="dsm-detailPropValue">{children}</p>
    </div>
  )
}

/**
 * 渲染预览。
 *
 * @param props - 规则行、客户端与处理函数。
 */
export function RuleDetailDialog(props: RuleDetailDialogProps): ReactNode {
  const { api, tt, row, workspace } = props
  const [detail, setDetail] = useState<RuleDetail | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)

  useEffect(() => {
    let alive = true
    setDetail(undefined)
    setError(undefined)
    api
      .read(row.path, workspace)
      .then((next) => {
        if (alive) setDetail(next)
      })
      .catch((caught: unknown) => {
        if (alive) setError(caught instanceof Error ? caught.message : String(caught))
      })
    return () => {
      alive = false
    }
  }, [api, row.path, workspace])

  const body = detail?.body ?? ''

  return (
    <div className="dsm-ruleDetail">
      <div className="dsm-detailHead">
        <div className="dsm-detailMain">
          <div className="dsm-detailNameRow">
            <h3 className="dsm-detailName">{row.name}</h3>
            <div className="dsm-detailTags">
              <span className="dsm-tag" title={tt(ruleModeLabelKey(row.mode))}>
                {tt(ruleModeLabelKey(row.mode))}
              </span>
            </div>
          </div>

          <div className="dsm-detailProps">
            <Property label={tt('rules.detail.mention')}>{ruleMention(row.name)}</Property>
            <Property label={tt('rules.detail.mode')}>{tt(ruleModeLabelKey(row.mode))}</Property>
            <Property label={tt('rules.detail.injected')}>{tt(`rules.injected.${row.mode}`)}</Property>
            <Property label={tt('rules.detail.description')}>
              {row.description === '' ? tt('rules.noDescription') : row.description}
            </Property>
            <Property label={tt('rules.detail.activation')}>
              {tt(row.activation === 'chain' ? 'rules.activation.chain' : 'rules.activation.touchedLong')}
            </Property>
            <Property label={tt('rules.detail.enabled')}>
              {row.effectiveEnabled ? tt('modules.status.enabled') : tt('modules.status.disabled')}
            </Property>
            <Property label={tt('rules.detail.path')}>
              <span data-mono="true">{row.displayPath}</span>
            </Property>
            <Property label={tt('rules.detail.size')}>{formatRuleBytes(row.bytes)}</Property>
            {row.invalid ? (
              <Property label={tt('rules.detail.problem')}>{row.problem ?? tt('rules.invalidHint')}</Property>
            ) : null}
            {row.shadowedBy !== null ? (
              <Property label={tt('rules.detail.shadowed')}>
                {tt('rules.shadowedHint', { path: row.shadowedBy })}
              </Property>
            ) : null}
            {row.duplicate ? (
              <Property label={tt('rules.detail.duplicate')}>{tt('rules.duplicateHint')}</Property>
            ) : null}
          </div>
        </div>
      </div>

      <div className="dsm-detailBody">
        <div className="dsm-detailBodyBar">
          <h4 className="dsm-detailBodyTitle">{tt('rules.detail.body')}</h4>
          <span className="dsm-spacer" />
          <button
            type="button"
            className="dsm-btn dsm-btnSm"
            disabled={!row.writable && !row.invalid}
            title={row.writable ? undefined : tt('rules.readonlyHint')}
            onClick={() => props.onEdit(row)}
          >
            {tt('action.edit')}
          </button>
          <button type="button" className="dsm-btn dsm-btnSm" onClick={props.onClose}>
            {tt('common.close')}
          </button>
        </div>

        {error !== undefined ? (
          <p className="dsm-detailBodyState" data-tone="error">
            {tt('rules.loadFailed', { error })}
          </p>
        ) : detail === undefined ? (
          <p className="dsm-detailBodyState">{tt('browse.loading')}</p>
        ) : body.trim() === '' ? (
          <p className="dsm-detailBodyState">{tt('rules.detail.bodyEmpty')}</p>
        ) : (
          <div className="dsm-detailMarkdown">
            <MarkdownView text={body} />
          </div>
        )}
      </div>

      {detail !== undefined && detail.frontmatter.trim() !== '' ? (
        <div className="dsm-detailBody">
          <div className="dsm-detailBodyBar">
            <h4 className="dsm-detailBodyTitle">{tt('rules.detail.frontmatter')}</h4>
          </div>
          <pre className="dsm-pre">{detail.frontmatter}</pre>
        </div>
      ) : null}
    </div>
  )
}
