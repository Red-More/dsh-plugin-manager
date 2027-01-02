/**
 * 列表里的一条规则。
 *
 * 版式沿用技能、MCP、子智能体卡片的三段式（身份 / 描述 / 一条操作栏），并复用
 * 同一个四格启停分割控件：全局层写规则文件的 `disabled: true`，工作区层用共享
 * override store 的 `rule:<名字>` 键，与其余三个模块逐格同构。
 *
 * 规则自己需要额外表达的东西：
 *
 * - 模式徽标，因为它决定正文进不进上下文，是这个模块最贵的那个开关；
 * - `activation` 标记，「链上」与「被碰到才生效」回答的是完全不同的疑问；
 * - 重名与被覆盖标记：同层重名是警告，被更具体的层盖过时仍然列出但不可生效；
 * - 无效规则（例如无法识别的 `alwaysApply`）留在列表里并显示问题，但不可注入，
 *   也不能翻转启停——修好之前它只是一条待修复的文件。
 *
 * @module dsh-plugin-manager/client/components/rule-card
 */

import { useRef, type ReactNode } from 'react'
import type { RuleRow } from '../../shared/rules-types.js'
import { ruleMention } from '../../shared/rules-constants.js'
import { usePopover, type Translate } from '../hooks.js'
import {
  formatRuleBytes,
  ruleModeLabelKey,
  ruleModeTone,
  ruleRowActions,
  ruleRowKey,
  type RuleAction,
} from '../rules-view.js'
import { AnchoredMenu } from './anchored-menu.js'
import { WhaleGlyph } from './icons.js'
import { EnablementSplit } from './split-button.js'

/** Props for {@link RuleRowCard}. */
export interface RuleRowCardProps {
  readonly row: RuleRow
  readonly tt: Translate
  /** 这条规则正在预览。 */
  readonly open: boolean
  /** 这一行有启停请求在途。 */
  readonly busy?: boolean | undefined
  /** 这一行上次启停失败的原因。 */
  readonly error?: string | undefined
  readonly onCommand?: ((row: RuleRow, action: RuleAction) => void) | undefined
  readonly onPreview: (row: RuleRow) => void
  readonly onEdit: (row: RuleRow) => void
  readonly onDelete: (row: RuleRow) => void
}

/**
 * 渲染一条规则。
 *
 * @param props - 规则行与它的处理函数。
 */
export function RuleRowCard(props: RuleRowCardProps): ReactNode {
  const { row, tt } = props
  const busy = props.busy === true
  const overrideMenu = usePopover()
  const moreMenu = usePopover()
  const caretRef = useRef<HTMLButtonElement | null>(null)
  const moreRef = useRef<HTMLButtonElement | null>(null)
  const mention = ruleMention(row.name)

  const overrideScoped = (row.override ?? 'default') !== 'default'
  const state = ruleRowActions(row, tt)
  const statusLabel = overrideScoped
    ? row.override === 'enabled'
      ? tt('statusPill.workspaceEnabled')
      : tt('statusPill.workspaceDisabled')
    : row.globalEnabled
      ? tt('statusPill.globalEnabled')
      : tt('statusPill.globalDisabled')
  const shadowed = row.shadowedBy !== null

  return (
    <div className="dsm-cardWrap">
      <div
        className="dsm-card"
        data-open={props.open ? 'true' : undefined}
        data-enabled={row.effectiveEnabled ? 'true' : undefined}
        data-paused={row.paused === true ? 'true' : undefined}
      >
        <div className="dsm-cardHead">
          <span className="dsm-tile" aria-hidden="true">
            <WhaleGlyph size={22} />
          </span>
          <span className="dsm-name" title={mention}>
            {row.name}
          </span>
          <span className="dsm-tags">
            <span
              className="dsm-tag"
              data-tone={ruleModeTone(row.mode)}
              title={tt(ruleModeLabelKey(row.mode))}
            >
              {tt(ruleModeLabelKey(row.mode))}
            </span>
            {row.activation === 'touched' ? (
              <span className="dsm-tag" data-tone="muted" title={tt('rules.activation.touchedHint')}>
                {tt('rules.activation.touched')}
              </span>
            ) : null}
            {row.invalid ? (
              <span className="dsm-tag" data-tone="warn" title={row.problem ?? tt('rules.invalidHint')}>
                {tt('rules.invalidTag')}
              </span>
            ) : null}
            {shadowed ? (
              <span className="dsm-tag" data-tone="warn" title={tt('rules.shadowedHint', { path: row.shadowedBy ?? '' })}>
                {tt('rules.shadowedTag')}
              </span>
            ) : null}
            {row.duplicate && !shadowed && !row.invalid ? (
              <span className="dsm-tag" data-tone="warn" title={tt('rules.duplicateHint')}>
                {tt('rules.duplicateTag')}
              </span>
            ) : null}
            {row.linked ? (
              <span className="dsm-tag" data-tone="muted" title={tt('rules.linkedHint')}>
                {tt('rules.linkedTag')}
              </span>
            ) : null}
            {row.writable ? null : (
              <span className="dsm-tag" data-tone="muted" title={tt('rules.readonlyHint')}>
                {tt('rules.readonlyTag')}
              </span>
            )}
          </span>
        </div>

        <span className="dsm-desc" title={row.description}>
          {row.description === '' ? tt('rules.noDescription') : row.description}
        </span>

        <span className="dsm-rulePath" title={row.path}>
          {row.displayPath}
        </span>

        <div className="dsm-cardFoot">
          <span
            className="dsm-statusPill"
            data-on={row.effectiveEnabled ? 'true' : undefined}
            data-scoped={overrideScoped ? 'true' : undefined}
            data-tone={row.invalid || shadowed ? 'warn' : row.paused === true ? 'warn' : undefined}
            title={row.invalid ? (row.problem ?? tt('rules.invalidHint')) : statusLabel}
          >
            {row.invalid
              ? tt('rules.invalidTag')
              : shadowed
                ? tt('rules.shadowedTag')
                : row.paused === true
                  ? tt('mcp.row.pausedPill')
                  : statusLabel}
          </span>
          <span className="dsm-callChip" title={tt('rules.bytesHint')}>
            {formatRuleBytes(row.bytes)}
          </span>
          {row.invalid ? (
            <span className="dsm-cardNote" title={row.problem ?? ''}>
              {row.problem ?? tt('rules.invalidHint')}
            </span>
          ) : row.writable ? null : (
            <span className="dsm-cardNote" title={tt('rules.readonlyHint')}>
              {tt('rules.readonlyHint')}
            </span>
          )}
          <span className="dsm-spacer" />
          {props.onCommand === undefined ? null : (
            <>
              <EnablementSplit
                main={state.main}
                busy={busy || row.paused === true}
                tt={tt}
                caretRef={caretRef}
                menuOpen={overrideMenu.open}
                onMenuToggle={overrideMenu.toggle}
                onRun={(action) => props.onCommand?.(row, action)}
                showCaret={state.choices.length > 0}
              />
              <AnchoredMenu
                anchor={caretRef}
                open={overrideMenu.open}
                onClose={overrideMenu.close}
                label={tt('switch.submenu')}
              >
                {state.choices.map((choice) => (
                  <button
                    key={choice.key}
                    type="button"
                    role="menuitem"
                    className="dsm-menuItem"
                    title={choice.title}
                    disabled={busy || choice.disabled}
                    onClick={() => {
                      overrideMenu.close()
                      props.onCommand?.(row, choice)
                    }}
                  >
                    {choice.label}
                  </button>
                ))}
              </AnchoredMenu>
            </>
          )}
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

        <AnchoredMenu anchor={moreRef} open={moreMenu.open} onClose={moreMenu.close} label={tt('action.more')}>
          <button
            type="button"
            role="menuitem"
            className="dsm-menuItem"
            onClick={() => {
              moreMenu.close()
              props.onPreview(row)
            }}
          >
            {tt('rules.preview')}
          </button>
          <button
            type="button"
            role="menuitem"
            className="dsm-menuItem"
            disabled={!row.writable || busy}
            title={row.writable ? undefined : tt('rules.readonlyHint')}
            onClick={() => {
              moreMenu.close()
              props.onEdit(row)
            }}
          >
            {tt('action.edit')}
          </button>
          <button
            type="button"
            role="menuitem"
            className="dsm-menuItem"
            data-danger="true"
            disabled={!row.writable || busy}
            title={row.writable ? undefined : tt('rules.readonlyHint')}
            onClick={() => {
              moreMenu.close()
              props.onDelete(row)
            }}
          >
            {tt('action.delete')}
          </button>
        </AnchoredMenu>
      </div>

      {props.error === undefined ? null : (
        <div className="dsm-banner" data-tone="error">
          {props.error}
        </div>
      )}
    </div>
  )
}

/** 导出行 key，供列表与预览用同一个标识。 */
export { ruleRowKey }
