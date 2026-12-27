/**
 * 规则的新建/编辑对话框与删除确认。
 *
 * 表单有四个可管字段：名字、生效方式、描述、正文。模式按钮与 frontmatter 编辑器
 * 是同一份状态的两种视图：
 *
 * - 点模式按钮会**自动改写** `alwaysApply` 与 `description`，把字段同步到该模式；
 * - 高级模式（直接编辑 frontmatter 文本）**允许手改**，提交时由宿主解析；只要
 *   `alwaysApply` 读不成布尔值，宿主就返回警告并拒绝保存，表单停留在编辑状态，
 *   用户改正后才能提交。手改的内容原样保存，包括宿主不管理的键。
 *
 * 这与「直接导入的 rules」是两套逻辑：导入的无效文件已由宿主在列表里标出问题、
 * 不参与注入；在面板里把模式改回合法值即可修复，保存时宿主按上一条拒绝无效输入。
 *
 * 两处本地校验是刻意的：
 * - **描述在「智能」模式下必填。** 智能生效的规则正文不注入，模型只看到名字和
 *   描述；没有描述的智能规则对模型来说等于不存在，而面板却会显示它「已配置」。
 * - **名字不合法或与同层已有规则重名时提交按钮禁用。** 同层不允许重名；跨层同名
 *   是允许的，因为更具体的层会覆盖更宽泛的层。
 *
 * @module dsh-plugin-manager/client/components/rule-form-dialog
 */

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { RULES_BODY_MAX, RULES_DESCRIPTION_MAX, isRuleName } from '../../shared/rules-constants.js'
import {
  frontmatterWithMode,
  readRuleFrontmatter,
} from '../../shared/rules-frontmatter.js'
import type { RuleMode, RuleRow } from '../../shared/rules-types.js'
import type { Translate } from '../hooks.js'
import type { RulesApi } from '../rules-api.js'
import {
  RULE_MODE_ORDER,
  defaultRuleFileName,
  ruleBodyBytes,
  ruleModeHintKey,
  ruleModeLabelKey,
} from '../rules-view.js'
import { Dialog } from './dialog.js'

/** 表单草稿。 */
interface RuleDraft {
  readonly name: string
  readonly mode: RuleMode
  readonly description: string
  readonly body: string
  /** 新建时写到哪里；编辑时不起作用（改写原文件）。 */
  readonly scope: 'global' | 'project'
  /** 新建项目规则时写入哪个目录层；未设置表示工作区根目录。 */
  readonly scopeDir: string | undefined
  /** 手改的 frontmatter 原文；空串表示没有 frontmatter（仅全局规则新建时）。 */
  readonly frontmatter: string
  /** 是否处于直接编辑 frontmatter 的模式。 */
  readonly advanced: boolean
}

/** Props for {@link RuleFormDialog}. */
export interface RuleFormDialogProps {
  readonly api: RulesApi
  readonly tt: Translate
  /** 正在编辑的规则；缺省表示新建。 */
  readonly row: RuleRow | undefined
  /** 当前列表里的全部规则，用于同层重名校验。 */
  readonly rows?: readonly RuleRow[] | undefined
  readonly workspace: string | undefined
  /** 新建时初始选中的层（来自分组里的「+」）。 */
  readonly initialScope?: 'global' | 'project' | undefined
  /** 新建项目规则时初始选中的目录层（来自分组里的「+」）。 */
  readonly initialScopeDir?: string | undefined
  readonly onClose: () => void
  readonly onSaved: () => void
}

/** 某个层里是否已有这个名字的规则。 */
function sameLayerNames(
  rows: readonly RuleRow[],
  scope: 'global' | 'project',
  scopeDir: string | undefined,
): readonly string[] {
  return rows
    .filter((row) => row.origin === scope)
    .filter((row) => scope !== 'project' || scopeDir === undefined
      || row.scopeDir === scopeDir)
    .map((row) => row.name)
}

/** 渲染新建/编辑表单。 */
export function RuleFormDialog(props: RuleFormDialogProps): ReactNode {
  const { api, tt, row, workspace } = props
  const editing = row !== undefined
  const rows = props.rows ?? []

  const [draft, setDraft] = useState<RuleDraft>({
    name: row?.name ?? '',
    mode: row?.mode ?? 'always',
    description: row?.description ?? '',
    body: '',
    scope: props.initialScope ?? 'project',
    scopeDir: props.initialScopeDir,
    frontmatter: '',
    advanced: false,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  /** 导入的无效规则：高级模式默认打开，但用户仍可切换回去把问题字段改对。 */
  /** 编辑时正文要现读；读取失败时禁止保存，否则会用空正文覆盖原文件。 */
  const [loadingBody, setLoadingBody] = useState(editing)
  const [bodyError, setBodyError] = useState<string | undefined>(undefined)

  useEffect(() => {
    if (row === undefined) return undefined
    let alive = true
    setLoadingBody(true)
    setBodyError(undefined)
    api
      .read(row.path, workspace)
      .then((detail) => {
        if (!alive) return
        const reading = readRuleFrontmatter(detail.frontmatter)
        setDraft((current) => ({
          ...current,
          body: detail.body,
          frontmatter: detail.frontmatter,
          mode: detail.mode,
          description: detail.description,
          name: detail.name,
        }))
        // 导入的无效规则（例如无法识别的 alwaysApply）直接打开高级模式并显示问题，
        // 让用户在原文上修改，而不是被模式按钮悄悄改掉他写的字段。
        if (row.invalid) {
          setError(row.problem ?? tt('rules.invalidHint'))
          setDraft((current) => ({ ...current, advanced: true }))
        } else if (reading.alwaysApplyInvalid) {
          setError(tt('rules.invalidHint'))
        }
      })
      .catch((caught: unknown) => {
        if (alive) setBodyError(caught instanceof Error ? caught.message : String(caught))
      })
      .finally(() => {
        if (alive) setLoadingBody(false)
      })
    return () => {
      alive = false
    }
  }, [api, row, workspace, tt])

  /** 点模式按钮：自动同步 frontmatter 字段。 */
  const pickMode = useCallback(
    (mode: RuleMode): void => {
      setDraft((current) => ({
        ...current,
        mode,
        frontmatter: frontmatterWithMode(current.frontmatter, mode, current.description),
      }))
      setError(undefined)
    },
    [],
  )

  /** 全局规则始终生效（它自己的 frontmatter 不参与模式判断），模式不可选。 */
  const globalOrigin = editing ? row.origin === 'global' : draft.scope === 'global'
  const modeDisabled = busy || globalOrigin

  const nameValid = editing || isRuleName(draft.name.trim())
  const scopeNames = useMemo(
    () => sameLayerNames(rows, draft.scope, draft.scopeDir ?? workspace),
    [rows, draft.scope, draft.scopeDir, workspace],
  )
  const trimmedName = draft.name.trim()
  const nameTaken = !editing && trimmedName !== '' && scopeNames.includes(trimmedName)

  const fmReading = readRuleFrontmatter(draft.frontmatter)
  const fmInvalid = fmReading.alwaysApplyInvalid
  const fmNameMismatch = fmReading.name !== '' && !editing && fmReading.name !== trimmedName

  const needsDescription = draft.mode === 'smart'
  const descriptionOk = !needsDescription || draft.description.trim() !== ''
  const bodyBytes = ruleBodyBytes(draft.body)
  const bodyOk = bodyBytes <= RULES_BODY_MAX
  const canSubmit =
    !busy
    && !loadingBody
    && bodyError === undefined
    && nameValid
    && !nameTaken
    && !fmInvalid
    && !fmNameMismatch
    && descriptionOk
    && bodyOk

  const submit = useCallback(async (): Promise<void> => {
    if (!canSubmit) return
    setBusy(true)
    setError(undefined)
    try {
      await api.save({
        ...(workspace === undefined ? {} : { workspace }),
        name: trimmedName,
        ...(row === undefined
          ? {
              scope: draft.scope,
              ...(draft.scope === 'project' && draft.scopeDir !== undefined
                ? { scopeDir: draft.scopeDir }
                : {}),
            }
          : { path: row.path }),
        mode: draft.mode,
        description: draft.description.trim(),
        body: draft.body,
        ...(draft.advanced ? { frontmatter: draft.frontmatter } : {}),
      })
      props.onSaved()
    } catch (caught) {
      // 宿主返回的 400 警告原样显示，并停留在编辑状态等待改正。
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }, [api, canSubmit, draft, fmReading.alwaysApplyInvalid, props, row, trimmedName, workspace])

  const fileName = defaultRuleFileName(draft.name)

  return (
    <Dialog
      title={editing ? tt('rules.dialogEdit') : tt('rules.dialogNew')}
      wide
      onClose={props.onClose}
      footer={(
        <>
          <button type="button" className="dsm-btn" disabled={busy} onClick={props.onClose}>
            {tt('common.cancel')}
          </button>
          <button
            type="button"
            className="dsm-btn dsm-btnPrimary"
            disabled={!canSubmit}
            onClick={() => void submit()}
          >
            {busy ? <span className="dsm-spinner" /> : null}
            {tt('edit.submit')}
          </button>
        </>
      )}
    >
      {error === undefined ? null : (
        <div className="dsm-banner" data-tone="error">
          {error}
        </div>
      )}
      {bodyError === undefined ? null : (
        <div className="dsm-banner" data-tone="error">
          {tt('rules.loadFailed', { error: bodyError })}
        </div>
      )}

      <label className="dsm-field">
        <span className="dsm-label">{tt('rules.fieldName')}</span>
        <input
          className="dsm-input"
          value={draft.name}
          spellCheck={false}
          disabled={busy || editing}
          aria-invalid={!nameValid || nameTaken}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        />
        {nameValid ? null : <span className="dsm-hintError">{tt('common.nameInvalid')}</span>}
        {nameTaken ? <span className="dsm-hintError">{tt('rules.nameTaken')}</span> : null}
        <span className="dsm-hint">{tt('rules.fieldNameHint')}</span>
      </label>

      <div className="dsm-field">
        <span className="dsm-label">{tt('rules.fieldMode')}</span>
        <div className="dsm-tabs" role="group" aria-label={tt('rules.fieldMode')}>
          {RULE_MODE_ORDER.map((mode) => (
            <button
              key={mode}
              type="button"
              className="dsm-tabBtn"
              data-active={draft.mode === mode ? 'true' : undefined}
              aria-pressed={draft.mode === mode}
              disabled={modeDisabled}
              onClick={() => pickMode(mode)}
            >
              {tt(ruleModeLabelKey(mode))}
            </button>
          ))}
        </div>
        <p className="dsm-hint">
          {globalOrigin ? tt('rules.globalModeHint') : tt(ruleModeHintKey(draft.mode))}
        </p>
      </div>

      <label className="dsm-field">
        <span className="dsm-label">{tt('rules.fieldDescription')}</span>
        <input
          className="dsm-input"
          value={draft.description}
          disabled={busy}
          maxLength={RULES_DESCRIPTION_MAX}
          aria-invalid={!descriptionOk}
          onChange={(event) => {
            const description = event.target.value
            setDraft((current) => ({
              ...current,
              description,
              // 已开高级模式时不自动改写原文：那是用户正在手编的字段。
              frontmatter: current.advanced
                ? current.frontmatter
                : frontmatterWithMode(current.frontmatter, current.mode, description),
            }))
          }}
        />
        {descriptionOk ? null : <span className="dsm-hintError">{tt('rules.descriptionRequired')}</span>}
        <span className="dsm-hint">{tt('rules.fieldDescriptionHint')}</span>
      </label>

      {/* 保存位置只在新建时可选：把一条已有规则搬到另一层，等于让所有工作区同时
          改变它的可见性，那是一次删除加一次新建，不是一次编辑。 */}
      {editing ? null : (
        <div className="dsm-field">
          <span className="dsm-label">{tt('rules.fieldScope')}</span>
          <div className="dsm-tabs" role="group" aria-label={tt('rules.fieldScope')}>
            <button
              type="button"
              className="dsm-tabBtn"
              data-active={draft.scope === 'project' ? 'true' : undefined}
              aria-pressed={draft.scope === 'project'}
              disabled={busy || workspace === undefined}
              onClick={() => setDraft({ ...draft, scope: 'project', scopeDir: props.initialScopeDir })}
            >
              {tt('rules.scopeProject')}
            </button>
            <button
              type="button"
              className="dsm-tabBtn"
              data-active={draft.scope === 'global' ? 'true' : undefined}
              aria-pressed={draft.scope === 'global'}
              disabled={busy}
              onClick={() => setDraft({ ...draft, scope: 'global', scopeDir: undefined })}
            >
              {tt('rules.scopeGlobal')}
            </button>
          </div>
          <p className="dsm-hint">
            {tt(draft.scope === 'global' ? 'rules.scopeGlobalHint' : 'rules.scopeProjectHint', {
              file: fileName ?? '',
              dir: draft.scopeDir ?? workspace ?? '<工作区>',
            })}
          </p>
        </div>
      )}

      {globalOrigin ? null : (
        <label className="dsm-checkLabel">
          <input
            className="dsm-check"
            type="checkbox"
            checked={draft.advanced}
            disabled={busy || loadingBody}
            onChange={(event) => setDraft({ ...draft, advanced: event.target.checked })}
          />
          <span>{tt('rules.advanced')}</span>
        </label>
      )}

      {draft.advanced ? (
        <label className="dsm-field">
          <span className="dsm-label">{tt('rules.fieldFrontmatter')}</span>
          <textarea
            className="dsm-textarea dsm-ruleFrontmatter"
            value={loadingBody ? tt('browse.loading') : draft.frontmatter}
            disabled={busy || loadingBody}
            spellCheck={false}
            aria-invalid={fmInvalid || fmNameMismatch}
            onChange={(event) => setDraft({ ...draft, frontmatter: event.target.value })}
          />
          {fmInvalid ? (
            <span className="dsm-hintError">{tt('rules.alwaysApplyInvalid')}</span>
          ) : null}
          {fmNameMismatch ? <span className="dsm-hintError">{tt('rules.frontmatterNameMismatch')}</span> : null}
          <span className="dsm-hint">{tt('rules.fieldFrontmatterHint')}</span>
        </label>
      ) : null}

      <label className="dsm-field">
        <span className="dsm-label">{tt('rules.fieldBody')}</span>
        <textarea
          className="dsm-textarea dsm-ruleBody"
          value={loadingBody ? tt('browse.loading') : draft.body}
          disabled={busy || loadingBody}
          spellCheck={false}
          onChange={(event) => setDraft({ ...draft, body: event.target.value })}
        />
        {bodyOk ? null : <span className="dsm-hintError">{tt('rules.bodyTooLarge')}</span>}
        <span className="dsm-hint">{tt('rules.fieldBodyHint')}</span>
      </label>
    </Dialog>
  )
}

/** Props for {@link RuleDeleteDialog}. */
export interface RuleDeleteDialogProps {
  readonly api: RulesApi
  readonly tt: Translate
  readonly row: RuleRow
  readonly workspace: string | undefined
  readonly onClose: () => void
  readonly onDeleted: () => void
}

/** 渲染删除确认。 */
export function RuleDeleteDialog(props: RuleDeleteDialogProps): ReactNode {
  const { api, tt, row, workspace } = props
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  const confirm = useCallback(async (): Promise<void> => {
    setBusy(true)
    setError(undefined)
    try {
      await api.remove(row.path, workspace)
      props.onDeleted()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }, [api, props, row.path, workspace])

  return (
    <Dialog
      title={tt('rules.delete.title')}
      onClose={props.onClose}
      footer={(
        <>
          <button type="button" className="dsm-btn" onClick={props.onClose}>
            {tt('common.cancel')}
          </button>
          <button
            type="button"
            className="dsm-btn dsm-btnDanger"
            disabled={busy}
            onClick={() => void confirm()}
          >
            {busy ? <span className="dsm-spinner" /> : null}
            {tt('common.confirm')}
          </button>
        </>
      )}
    >
      {error === undefined ? null : (
        <div className="dsm-banner" data-tone="error">
          {error}
        </div>
      )}
      {/* 删除是移进同目录的 .trash，不是销毁：这句话决定用户敢不敢点确定。 */}
      <p className="dsm-hint">{tt('rules.delete.confirm', { name: row.name })}</p>
      <p className="dsm-hint">{tt('rules.delete.trash', { path: row.displayPath })}</p>
    </Dialog>
  )
}
