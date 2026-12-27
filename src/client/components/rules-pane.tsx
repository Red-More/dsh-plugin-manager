/**
 * 规则面板：数据流与组合。
 *
 * 和技能、MCP、子智能体面板同构：同一套头部（标题、计数、刷新、设置、主操作），
 * 同一个搜索与筛选行（来源、状态、生效方式），可折叠的分组与卡片网格，以及同一套
 * 恢复询问与视图记忆。面板不渲染顶栏（分段控件与工作区选择器）——那属于共享面板，
 * 切页签时工作区不能跟着变。
 *
 * 每个启停动作都先乐观更新一行、失败回滚并把原因显示在该行下面，与 MCP/子智能体
 * 面板走同一条路径；命中搜索只过滤、不重排，以保持屏幕顺序与模型看到的顺序一致。
 *
 * @module dsh-plugin-manager/client/components/rules-pane
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from 'react'
import type { RuleRow, RulesPayload } from '../../shared/rules-types.js'
import type { ScopeFilter, StatusFilter } from '../../shared/types.js'
import type { Translate } from '../hooks.js'
import type { RulesApi } from '../rules-api.js'
import {
  RULE_MODE_FILTERS,
  RULE_SCOPE_FILTERS,
  budgetRatio,
  budgetTone,
  filterRules,
  formatRuleBytes,
  groupRules,
  ruleScopeOf,
  ruleStatsOf,
  type RuleAction,
  type RuleModeFilter,
} from '../rules-view.js'
import { loadViewState, normalizeInitialScope, saveViewState } from '../view-state.js'
import { Dialog } from './dialog.js'
import { FilterRow, SearchBox } from './filters.js'
import { RestoreBanner } from './restore-banner.js'
import { RestoreDialog } from './restore-dialog.js'
import { RuleDetailDialog } from './rule-detail.js'
import { RuleDeleteDialog, RuleFormDialog } from './rule-form-dialog.js'
import { RuleGroupSection } from './rule-group.js'

/** Props for {@link RulesPane}. */
export interface RulesPaneProps {
  readonly api: RulesApi
  readonly tt: Translate
  /** The workspace the panel is showing. */
  readonly workspace: string | undefined
  /** Bumped by the page after a dialog finishes, to force a refetch. */
  readonly revision: number
  /** Answer the restore question, shared with the other tabs. */
  readonly onRestore?: ((root: string, restore: boolean) => void) | undefined
  /** Asked when the host resolves a different workspace than the one requested. */
  readonly onWorkspaceSettled?: ((root: string) => void) | undefined
  /** Open the shared settings dialog. */
  readonly onOpenSettings?: (() => void) | undefined
}

/** Which dialog is open. */
type PaneDialog =
  | { readonly kind: 'none' }
  | { readonly kind: 'preview'; readonly row: RuleRow }
  | {
      readonly kind: 'edit'
      readonly row: RuleRow | undefined
      readonly scope: 'global' | 'project'
      /** The project layer the "+" was clicked on, for a new rule. */
      readonly scopeDir?: string | undefined
    }
  | { readonly kind: 'delete'; readonly row: RuleRow }

/**
 * Render the rules pane.
 *
 * @param props - the API client, copy, and the workspace in view.
 */
export function RulesPane(props: RulesPaneProps): ReactNode {
  const { api, tt, workspace, revision } = props
  const [payload, setPayload] = useState<RulesPayload | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | undefined>(undefined)
  const [notice, setNotice] = useState<string | undefined>(undefined)
  const [dialog, setDialog] = useState<PaneDialog>({ kind: 'none' })
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [restoreBusy, setRestoreBusy] = useState(false)
  const handledRetirement = useRef<number | null>(null)

  const [initialView] = useState(() => loadViewState())
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<ScopeFilter>(() => ruleScopeOf(initialView.scope))
  const [status, setStatus] = useState<StatusFilter>(initialView.status)
  const [mode, setMode] = useState<RuleModeFilter>('all')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(initialView.collapsed)

  const generation = useRef(0)
  const remembered = useRef(initialView.scrollTop)
  const listNode = useRef<HTMLDivElement | null>(null)
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const { onWorkspaceSettled } = props
  const restorable = payload?.restorable ?? null

  /** Ask when a pending restore question appears, sharing the other tabs' rule. */
  useEffect(() => {
    setRestoreBusy(false)
    if (restorable === null) return
    if (handledRetirement.current === restorable.retiredAt) return
    setRestoreOpen(true)
  }, [restorable])

  /** Load the rules in scope for the workspace in view. */
  const fill = useCallback(async (): Promise<void> => {
    generation.current += 1
    const mine = generation.current
    setLoading(true)
    setError(undefined)
    try {
      const next = await api.list(workspace)
      if (mine !== generation.current) return
      setPayload(next)
      if (workspace !== undefined && next.workspace !== workspace && next.workspace !== '') {
        onWorkspaceSettled?.(next.workspace)
      }
    } catch (caught: unknown) {
      if (mine !== generation.current) return
      setError(tt('rules.loadFailed', { error: caught instanceof Error ? caught.message : String(caught) }))
    } finally {
      if (mine === generation.current) setLoading(false)
    }
  }, [api, workspace, tt, onWorkspaceSettled])

  const fillRef = useRef(fill)
  fillRef.current = fill

  // Switching workspace starts at the top, like the other tabs.
  useEffect(() => {
    remembered.current = 0
    if (listNode.current !== null) listNode.current.scrollTop = 0
    void fillRef.current()
  }, [workspace])

  // Re-read on an explicit revision bump or when the tab becomes visible again.
  useEffect(() => {
    void fillRef.current()
  }, [revision])

  useEffect(() => {
    const onVisible = (): void => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      void fillRef.current()
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
    if (typeof window !== 'undefined') window.addEventListener('pageshow', onVisible)
    return () => {
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
      if (typeof window !== 'undefined') window.removeEventListener('pageshow', onVisible)
    }
  }, [])

  /**
   * Drop the stale workspace-only filter when this workspace has no
   * workspace-scoped rules, mirroring the sibling tabs.
   */
  const scopeNormalized = useRef(false)
  useEffect(() => {
    if (scopeNormalized.current || payload === undefined) return
    scopeNormalized.current = true
    const hasWorkspaceRows = payload.rules.some((row) => row.origin === 'project')
    const next = normalizeInitialScope(ruleScopeOf(scope), hasWorkspaceRows)
    if (next !== scope) setScope(next)
  }, [payload, scope])

  /** Persist the filters and collapsed groups, like the sibling tabs. */
  useEffect(() => {
    saveViewState({ scope, status, collapsed })
  }, [scope, status, collapsed])

  /** Restore the remembered offset as soon as the list exists. */
  const listRef = useCallback((node: HTMLDivElement | null): void => {
    listNode.current = node
    if (node === null) return
    if (remembered.current > 0) node.scrollTop = remembered.current
  }, [])

  /** Track the offset; the write is trailing so scrolling stays cheap. */
  const onListScroll = useCallback((event: UIEvent<HTMLDivElement>): void => {
    remembered.current = event.currentTarget.scrollTop
    if (scrollTimer.current !== null) return
    scrollTimer.current = setTimeout(() => {
      scrollTimer.current = null
      saveViewState({ scrollTop: remembered.current })
    }, 200)
  }, [])

  useEffect(
    () => () => {
      if (scrollTimer.current === null) return
      clearTimeout(scrollTimer.current)
      scrollTimer.current = null
      saveViewState({ scrollTop: remembered.current })
    },
    [],
  )

  /** Show a one-line success message until the next action replaces it. */
  const announce = useCallback((message: string): void => {
    setNotice(message)
    setError(undefined)
  }, [])

  /** Patch one row in place so a toggle does not refetch the whole catalog. */
  const patchRow = useCallback((key: string, patch: Partial<RuleRow>): void => {
    setPayload((current) => {
      if (current === undefined) return current
      return {
        ...current,
        rules: current.rules.map((row) => (row.path === key ? { ...row, ...patch } : row)),
      }
    })
  }, [])

  const decideRestore = useCallback(
    (root: string, restore: boolean): void => {
      // Keyed by the retirement instant, so the same pending question is never
      // reopened twice while a fresh delete-and-re-create asks again.
      if (restorable !== null) handledRetirement.current = restorable.retiredAt
      setRestoreBusy(true)
      setRestoreOpen(false)
      props.onRestore?.(root, restore)
    },
    [props, restorable],
  )

  /**
   * Run one enablement action optimistically and roll back on refusal.
   *
   * Mirrors the MCP and agent panes: the row updates in place at once, the host
   * write either confirms it or is refetched, and a failure shows under the row.
   */
  const runCommand = useCallback(
    (row: RuleRow, action: RuleAction): void => {
      if (restorable !== null) {
        setRestoreOpen(true)
        return
      }
      if (action.disabled) return
      const key = row.path
      const original: RuleRow = { ...row }
      const nextOverride =
        action.override !== undefined
          ? action.override
          : action.layer === 'global'
            ? 'default'
            : (row.override ?? 'default')
      const globalEnabled = action.global ?? row.globalEnabled
      const effective =
        row.invalid || row.shadowedBy !== null
          ? false
          : nextOverride === 'enabled'
            ? true
            : nextOverride === 'disabled'
              ? false
              : globalEnabled
      setBusyKey(key)
      setRowErrors((current) => {
        const next = { ...current }
        delete next[key]
        return next
      })
      patchRow(key, { override: nextOverride, globalEnabled, effectiveEnabled: effective })
      void (async () => {
        try {
          if (action.layer === 'global') {
            await api.setGlobal(row.path, action.global === true, workspace)
          } else {
            await api.setOverride(row.path, action.override ?? 'default', workspace)
          }
          await fillRef.current()
        } catch (caught: unknown) {
          patchRow(key, {
            override: original.override,
            globalEnabled: original.globalEnabled,
            effectiveEnabled: original.effectiveEnabled,
          })
          setRowErrors((current) => ({
            ...current,
            [key]: caught instanceof Error ? caught.message : String(caught),
          }))
        } finally {
          setBusyKey(null)
        }
      })()
    },
    [api, patchRow, restorable, workspace],
  )

  const rules = payload?.rules ?? []
  const stats = useMemo(() => ruleStatsOf(rules), [rules])
  const shown = useMemo(
    () => filterRules(rules, { query, scope, status, mode }),
    [rules, query, scope, status, mode],
  )
  const groups = useMemo(() => groupRules(shown), [shown])

  const toggleGroup = useCallback((key: string): void => {
    setCollapsed((current) => ({ ...current, [key]: current[key] !== true }))
  }, [])

  const clearFilters = useCallback((): void => {
    setQuery('')
    setScope('all')
    setStatus('all')
    setMode('all')
  }, [])

  const close = useCallback((): void => setDialog({ kind: 'none' }), [])
  const done = useCallback((): void => {
    setDialog({ kind: 'none' })
    void fillRef.current()
  }, [])

  const filtered = query !== '' || scope !== 'all' || status !== 'all' || mode !== 'all'
  const budget = payload?.budgetBytes ?? 0
  const used = payload?.totalBytes ?? 0

  let listArea: ReactNode
  if (error !== undefined && payload === undefined) {
    listArea = (
      <div className="dsm-empty">
        <span className="dsm-emptyTitle">{error}</span>
        <button type="button" className="dsm-btn" onClick={() => void fillRef.current()}>
          {tt('list.retry')}
        </button>
      </div>
    )
  } else if (payload === undefined && loading) {
    listArea = (
      <div className="dsm-empty">
        <span className="dsm-emptyTitle">{tt('browse.loading')}</span>
      </div>
    )
  } else if (groups.length === 0) {
    listArea = (
      <div className="dsm-empty dsm-emptyPanel">
        <span className="dsm-emptyTitle">{filtered ? tt('rules.emptyFiltered') : tt('rules.empty')}</span>
        <span className="dsm-emptyHint">{filtered ? '' : tt('rules.emptyHint')}</span>
        {filtered ? (
          <button type="button" className="dsm-btn" onClick={clearFilters}>
            {tt('list.clearFilters')}
          </button>
        ) : (
          <button
            type="button"
            className="dsm-btn dsm-btnPrimary"
            onClick={() => setDialog({ kind: 'edit', row: undefined, scope: 'project' })}
          >
            {tt('rules.new')}
          </button>
        )}
      </div>
    )
  } else {
    listArea = (
      <div className="dsm-list" ref={listRef} onScroll={onListScroll}>
        {groups.map((group) => (
          <RuleGroupSection
            key={group.key}
            group={group}
            collapsed={collapsed[group.key] === true}
            tt={tt}
            hint={tt(group.scope === 'global' ? 'rules.groupGlobalHint' : 'rules.groupProjectHint')}
            openKey={dialog.kind === 'preview' ? dialog.row.path : null}
            busyKey={busyKey}
            rowErrors={rowErrors}
            onToggle={() => toggleGroup(group.key)}
            onAdd={
              group.scope === 'global'
                ? () => setDialog({ kind: 'edit', row: undefined, scope: 'global' })
                : workspace === undefined
                ? undefined
                : () => setDialog({
                    kind: 'edit',
                    row: undefined,
                    scope: 'project',
                    scopeDir: group.dir ?? workspace,
                  })
            }
            onCommand={runCommand}
            onPreview={(row) => setDialog({ kind: 'preview', row })}
            onEdit={(row) => setDialog({ kind: 'edit', row, scope: 'project' })}
            onDelete={(row) => setDialog({ kind: 'delete', row })}
          />
        ))}
      </div>
    )
  }

  return (
    <>
      <div className="dsm-titleRow">
        <h2 className="dsm-title">{tt('rules.title')}</h2>
        <span className="dsm-spacer" />
        <div className="dsm-actions">
          <button
            type="button"
            className="dsm-btn"
            disabled={loading}
            aria-busy={loading}
            title={tt('refresh')}
            onClick={() => void fillRef.current()}
          >
            {loading ? <span className="dsm-spinner" /> : null}
            <span>{loading ? tt('refreshing') : tt('refresh')}</span>
          </button>
          {props.onOpenSettings === undefined ? null : (
            <button
              type="button"
              className="dsm-btn"
              title={tt('settings.title')}
              onClick={props.onOpenSettings}
            >
              {tt('settings.title')}
            </button>
          )}
          <button
            type="button"
            className="dsm-btn dsm-btnPrimary"
            onClick={() => {
              setNotice(undefined)
              setDialog({ kind: 'edit', row: undefined, scope: 'project' })
            }}
          >
            {tt('rules.new')}
          </button>
        </div>
      </div>

      <p className="dsm-stats">
        {tt('rules.stats.line', {
          total: stats.total,
          enabled: stats.enabled,
          disabled: stats.disabled,
          always: stats.always,
          smart: stats.smart,
          manual: stats.manual,
        })}
      </p>

      {payload === undefined ? null : (
        <div className="dsm-ruleBudget" data-tone={budgetTone(used, budget)} title={tt('rules.budgetHint')}>
          <p className="dsm-hint">
            {tt('rules.budget', { used: formatRuleBytes(used), budget: formatRuleBytes(budget) })}
          </p>
          <div className="dsm-ruleBudgetBar" aria-hidden="true">
            <div className="dsm-ruleBudgetFill" style={{ width: `${Math.round(budgetRatio(used, budget) * 100)}%` }} />
          </div>
        </div>
      )}

      <div className="dsm-banner" data-tone="info">
        {tt('rules.intro')}
      </div>
      {payload !== undefined && !payload.injectionReady ? (
        <div className="dsm-banner" data-tone="warn">
          {tt('rules.injectionOff', { notes: payload.injectionNotes.join('；') })}
        </div>
      ) : null}
      {payload !== undefined && !payload.loaderReady ? (
        <div className="dsm-banner" data-tone="warn">
          {tt('rules.loaderOff', { notes: payload.loaderNotes.join('；') })}
        </div>
      ) : null}
      {error === undefined ? null : (
        <div className="dsm-banner" data-tone="error">
          {error}
        </div>
      )}
      {notice === undefined ? null : (
        <div className="dsm-banner" data-tone="ok" role="status">
          {notice}
        </div>
      )}
      {payload !== undefined && payload.warnings.length > 0 ? (
        <div className="dsm-banner" data-tone="warn">
          <div className="dsm-agentWarnings">
            <span className="dsm-agentWarningsTitle">{tt('rules.warningsTitle')}</span>
            <ul className="dsm-agentWarningsList">
              {payload.warnings.map((warning, index) => (
                <li key={`${index}:${warning}`}>{warning}</li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
      {restorable === null ? null : (
        <RestoreBanner
          info={restorable}
          busy={restoreBusy}
          tt={tt}
          onDecide={(restore) => decideRestore(restorable.root, restore)}
        />
      )}

      <SearchBox value={query} tt={tt} onChange={setQuery} />
      <FilterRow
        scope={scope}
        status={status}
        shown={shown.length}
        tt={tt}
        onScope={setScope}
        onStatus={setStatus}
        scopeFilters={RULE_SCOPE_FILTERS}
      />
      <div className="dsm-filterRow">
        <div className="dsm-chipGroup" role="group" aria-label={tt('rules.filter.mode')}>
          {RULE_MODE_FILTERS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className="dsm-chip"
              data-active={mode === entry.id ? 'true' : undefined}
              aria-pressed={mode === entry.id}
              onClick={() => setMode(entry.id)}
            >
              {tt(entry.labelKey)}
            </button>
          ))}
        </div>
      </div>

      {listArea}

      <div className="dsm-agentNotes">
        <p>{tt('rules.disclaimer.scope')}</p>
        <p>{tt('rules.disclaimer.mention')}</p>
        <p>{tt('rules.disclaimer.notSystem')}</p>
      </div>

      {dialog.kind === 'preview' ? (
        <Dialog title={dialog.row.name} wide onClose={close}>
          <RuleDetailDialog
            api={api}
            tt={tt}
            row={dialog.row}
            workspace={workspace}
            onClose={close}
            onEdit={(row) => setDialog({ kind: 'edit', row, scope: 'project' })}
          />
        </Dialog>
      ) : null}

      {dialog.kind === 'edit' ? (
        <RuleFormDialog
          api={api}
          tt={tt}
          row={dialog.row}
          rows={rules}
          workspace={workspace}
          initialScope={dialog.scope}
          initialScopeDir={dialog.scopeDir}
          onClose={close}
          onSaved={() => {
            announce(tt('rules.saved'))
            done()
          }}
        />
      ) : null}

      {dialog.kind === 'delete' ? (
        <RuleDeleteDialog
          api={api}
          tt={tt}
          row={dialog.row}
          workspace={workspace}
          onClose={close}
          onDeleted={() => {
            announce(tt('rules.deleted'))
            done()
          }}
        />
      ) : null}

      {restoreOpen && restorable !== null ? (
        <RestoreDialog
          info={restorable}
          busy={restoreBusy}
          tt={tt}
          onClose={() => setRestoreOpen(false)}
          onDecide={(restore) => decideRestore(restorable.root, restore)}
        />
      ) : null}
    </>
  )
}
