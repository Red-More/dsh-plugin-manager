/**
 * The skills panel: data flow and composition.
 *
 * This component owns fetching and the wiring around it only. Filtering lives in
 * `catalog-view.ts`, and the header, filters, groups and cards are their own
 * components, so a change to card design never means touching fetch logic.
 *
 * @module dsh-plugin-manager/client/panel
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from 'react'
import type { ListPayload, ScopeFilter, SkillRow, StatusFilter, TopTab } from '../shared/types.js'
import type { Api } from './api.js'
import { countRows, filterGroups } from './catalog-view.js'
import { FilterRow, SearchBox } from './components/filters.js'
import { PanelHeader } from './components/header.js'
import { WorkspaceDisableNotice } from './components/notice-dialog.js'
import { RestoreDialog } from './components/restore-dialog.js'
import { RestoreBanner } from './components/restore-banner.js'
import { SkillGroupSection, rowKey } from './components/skill-group.js'
import { applyCommand, writesOf, type RowCommand } from './components/split-button.js'
import { TabPlaceholder, TopNav } from './components/top-nav.js'
import { dictionaryFor, format, type Translate } from './hooks.js'
import { loadViewState, saveViewState, type ViewState } from './view-state.js'
import { nextSelection, sameWorkspaceList } from './workspace-sync.js'

/** Which dialog is open, and for which row. */
export type DialogState =
  | { readonly kind: 'settings' }
  | { readonly kind: 'upload' }
  | { readonly kind: 'edit'; readonly row: SkillRow }
  | { readonly kind: 'duplicate'; readonly row: SkillRow }
  | { readonly kind: 'delete'; readonly row: SkillRow }

/** Props for the panel. */
export interface SkillManagerPanelProps {
  readonly api: Api
  readonly locale: string
  readonly revision: number
  readonly onOpenDialog: (dialog: DialogState) => void
  readonly onPayload: (payload: ListPayload | undefined) => void
  /** Whether the workspace-disable notice is enabled in settings. */
  readonly noticeEnabled: boolean
  /** Turn the notice off for good. */
  readonly onSilenceNotice: () => void
  /** Answer the restore question for the workspace's retired configuration. */
  readonly onRestore: (root: string, restore: boolean) => void
}

/** Counters shown before the first load. */
const EMPTY_STATS = { total: 0, enabled: 0, disabled: 0 } as const

/** Render the panel. */
export function SkillManagerPanel(props: SkillManagerPanelProps): ReactNode {
  const { api, locale, onPayload } = props

  const tt: Translate = useMemo(() => {
    const dictionary = dictionaryFor(locale)
    return (key, values) => format(key, values, dictionary)
  }, [locale])

  const [payload, setPayload] = useState<ListPayload | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | undefined>(undefined)

  // The remembered view seeds the controls below, so opening the panel -- or
  // coming back to it after another page -- lands where it was left instead of
  // snapping back to the workspace bucket.
  const [initialView] = useState<ViewState>(() => loadViewState())

  const [topTab, setTopTab] = useState<TopTab>(initialView.topTab)
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<ScopeFilter>(initialView.scope)
  const [status, setStatus] = useState<StatusFilter>(initialView.status)
  const [workspaceSel, setWorkspaceSel] = useState(initialView.workspace)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(initialView.collapsed)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  /** The workspace-disable notice for the current occurrence. */
  const [notice, setNotice] = useState(false)
  /** Whether the restore question is on screen, and whether an answer is in flight. */
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [restoreBusy, setRestoreBusy] = useState(false)
  /** A root whose question was already dismissed this session. */
  const dismissedRestore = useRef<string | null>(null)

  const generation = useRef(0)
  /** The list offset to restore, then the last one seen. */
  const remembered = useRef(initialView.scrollTop)
  const listNode = useRef<HTMLDivElement | null>(null)
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  /** The retired configuration waiting for an answer, when there is one. */
  const restorable = payload?.restorable ?? null

  /**
   * Ask once per registration: the question opens automatically unless this
   * session already dismissed it, and it stops once the user answered.
   */
  useEffect(() => {
    setRestoreBusy(false)
    if (restorable === null || restorable.prompted) return
    if (dismissedRestore.current === restorable.root) return
    setRestoreOpen(true)
  }, [restorable])

  /**
   * Restore the remembered offset as soon as the list exists.
   *
   * A callback ref rather than an effect: the list is the scroll container and
   * is recreated both when the page is opened again and when the skills tab is
   * re-selected, and in both cases the offset must come back with it.
   */
  const listRef = useCallback((node: HTMLDivElement | null): void => {
    listNode.current = node
    if (node === null) return
    if (remembered.current > 0) node.scrollTop = remembered.current
  }, [])

  /**
   * Switch the workspace in view.
   *
   * A different workspace is a different catalog, so the old offset would land
   * in the middle of an unrelated list; the view starts at the top again.
   */
  const selectWorkspace = useCallback((root: string): void => {
    setWorkspaceSel(root)
    remembered.current = 0
    if (listNode.current !== null) listNode.current.scrollTop = 0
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

  // A pending offset must not be lost when the page is left mid-scroll.
  useEffect(
    () => () => {
      if (scrollTimer.current === null) return
      clearTimeout(scrollTimer.current)
      scrollTimer.current = null
      saveViewState({ scrollTop: remembered.current })
    },
    [],
  )

  // The filters, the tab, the workspace and the collapsed groups share one
  // writer; the offset is saved separately. The search text stays out of it: a
  // restored query would silently hide rows on the next visit.
  useEffect(() => {
    saveViewState({ topTab, scope, status, workspace: workspaceSel, collapsed })
  }, [topTab, scope, status, workspaceSel, collapsed])

  // The panel is always scoped to exactly one workspace: the first load lets the
  // host resolve one, then that root is adopted so the picker can never offer
  // "all workspaces" -- a scope no override is stored against and no session
  // reads. Only an unset selector is adopted, and only a root the payload still
  // lists: adopting a root the user just deleted would re-select it and leave the
  // picker showing a workspace the shell no longer has.
  useEffect(() => {
    if (workspaceSel !== '' || payload === undefined) return
    const adoptable = payload.workspaces.some((entry) => entry.root === payload.workspace)
    if (adoptable) setWorkspaceSel(payload.workspace)
  }, [payload, workspaceSel])

  const fill = useCallback(async (): Promise<void> => {
    generation.current += 1
    const mine = generation.current
    setLoading(true)
    setError(undefined)
    try {
      const next = await api.list(workspaceSel === '' ? undefined : workspaceSel)
      if (mine !== generation.current) return
      setPayload(next)
      onPayload(next)
    } catch (caught) {
      if (mine !== generation.current) return
      setError(tt('list.error', { error: caught instanceof Error ? caught.message : String(caught) }))
    } finally {
      if (mine === generation.current) setLoading(false)
    }
  }, [api, workspaceSel, tt, onPayload])

  useEffect(() => {
    void fill()
  }, [fill, props.revision])

  /**
   * Keep the workspace picker in step with the shell.
   *
   * The shell owns the registry and gives plugins no client event for it, so the
   * panel re-reads the small workspace list while it is visible. A workspace
   * deleted on the left disappears from the picker and the catalog refetches; if
   * the selection itself was deleted, the panel moves to a workspace that still
   * exists instead of staying locked to the one that is gone.
   */
  useEffect(() => {
    const POLL_MS = 3000
    let alive = true
    let checking = false

    const check = async (): Promise<void> => {
      if (!alive || checking) return
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      checking = true
      try {
        const answer = await api.workspaces(workspaceSel === '' ? undefined : workspaceSel)
        if (!alive) return
        const changed = !sameWorkspaceList(answer.workspaces, payload?.workspaces ?? [])
        const next = nextSelection(workspaceSel, answer.workspace, answer.workspaces)
        // A different scope is a different catalog: drop the old one first so the
        // picker, the header counters and the rows cannot show two workspaces at
        // once while the replacement is in flight.
        if (next !== workspaceSel) {
          setPayload(undefined)
          setWorkspaceSel(next)
          return
        }
        if (changed) void fill()
      } catch {
        // A transient read failure only delays the next tick.
      } finally {
        checking = false
      }
    }

    const timer = setInterval(() => void check(), POLL_MS)
    const onActivity = (): void => void check()
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onActivity)
    if (typeof window !== 'undefined') window.addEventListener('focus', onActivity)
    return () => {
      alive = false
      clearInterval(timer)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onActivity)
      if (typeof window !== 'undefined') window.removeEventListener('focus', onActivity)
    }
  }, [api, fill, payload?.workspaces, workspaceSel])

  /** Patch one row in place so a toggle does not refetch the whole catalog. */
  const patchRow = useCallback((key: string, patch: Partial<SkillRow>): void => {
    setPayload((current) => {
      if (current === undefined) return current
      let delta = 0
      const groups = current.groups.map((group) => ({
        ...group,
        skills: group.skills.map((skill) => {
          if (rowKey(skill) !== key) return skill
          const next = { ...skill, ...patch }
          delta += Number(next.effectiveEnabled) - Number(skill.effectiveEnabled)
          return next
        }),
      }))
      return {
        ...current,
        groups,
        stats: { ...current.stats, enabled: current.stats.enabled + delta, disabled: current.stats.disabled - delta },
      }
    })
  }, [])

  /**
   * Run a mutation optimistically and roll it back if the route refuses.
   *
   * `reload` reads the catalog back once the writes land. It is for changes
   * whose outcome cannot be predicted from the row -- clearing an override on a
   * provider-backed row hands that row back to a provider this panel does not
   * own.
   */
  const mutate = useCallback(
    async (
      skill: SkillRow,
      optimistic: Partial<SkillRow>,
      action: () => Promise<unknown>,
      reload = false,
    ): Promise<void> => {
      const key = rowKey(skill)
      setBusyKey(key)
      setRowErrors((current) => {
        const next = { ...current }
        delete next[key]
        return next
      })
      patchRow(key, optimistic)
      try {
        await action()
        if (reload) await fill()
      } catch (caught) {
        const revert: Record<string, unknown> = {}
        for (const field of Object.keys(optimistic)) revert[field] = skill[field as keyof SkillRow]
        patchRow(key, revert as Partial<SkillRow>)
        setRowErrors((current) => ({ ...current, [key]: caught instanceof Error ? caught.message : String(caught) }))
      } finally {
        setBusyKey(null)
      }
    },
    [fill, patchRow],
  )

  /**
   * Run one enablement command for a row.
   *
   * A command may write both layers: a global flip also clears the workspace
   * override, because an override that stays behind would keep deciding the row
   * and the button would appear to do nothing. The optimistic patch is the state
   * after *both* writes, so the main label, the status pill and the caret menu
   * all refresh in the same commit.
   */
  const runCommand = useCallback(
    (skill: SkillRow, command: RowCommand): void => {
      // Workspace overrides are paused until the restore question is answered;
      // the route refuses the write, so ask first instead of surfacing an error.
      if (restorable !== null) {
        setRestoreOpen(true)
        return
      }
      // Explaining the stricter scope right when it was chosen: this is the only
      // action whose effect can surprise (it also closes `/name`).
      if (command.override === 'disabled' && props.noticeEnabled) setNotice(true)
      const writes = writesOf(skill, command)
      const skillPath = skill.path
      // Send the row's identity along so a `disabled` override that hides a
      // provider-backed skill can still be listed and turned back on.
      const memory = {
        description: skill.description,
        whenToUse: skill.whenToUse ?? undefined,
        provider: skill.provider,
        path: skill.path ?? undefined,
        source: skill.source,
      }
      void mutate(
        skill,
        // Clearing a leftover record makes the row disappear; predicting an
        // enablement state for a skill that is gone would only flash a lie.
        skill.orphaned ? {} : applyCommand(skill, command),
        async () => {
          if (writes.global !== undefined && skillPath !== null) {
            await api.setGlobal(skill.name, skillPath, writes.global, payload?.workspace)
          }
          if (writes.override !== undefined) {
            await api.setOverride(
              skill.name,
              writes.override,
              payload?.workspace,
              writes.override === 'default' ? undefined : memory,
            )
          }
        },
        // Only a row whose file cannot decide the outcome needs the read-back.
        writes.override === 'default' && writes.global === undefined,
      )
    },
    [api, mutate, payload, props.noticeEnabled, restorable],
  )

  /** Answer the restore question; closing the dialog only postpones it. */
  const decideRestore = (root: string, restore: boolean): void => {
    dismissedRestore.current = root
    setRestoreOpen(false)
    setRestoreBusy(true)
    props.onRestore(root, restore)
  }

  const groups = useMemo(
    () => filterGroups(payload?.groups ?? [], { query, scope, status }),
    [payload, query, scope, status],
  )
  const shown = countRows(groups)
  const stats = payload?.stats ?? EMPTY_STATS
  const workspaces = payload?.workspaces ?? []
  const warnings = payload?.warnings ?? []

  const toggleGroup = useCallback((source: string): void => {
    setCollapsed((current) => ({ ...current, [source]: current[source] !== true }))
  }, [])

  const clearFilters = useCallback((): void => {
    setQuery('')
    setStatus('all')
    setScope('all')
  }, [])

  let listArea: ReactNode
  if (error !== undefined && payload === undefined) {
    listArea = (
      <div className="dsm-empty">
        <span className="dsm-emptyTitle">{error}</span>
        <button type="button" className="dsm-btn" onClick={() => void fill()}>
          {tt('list.retry')}
        </button>
      </div>
    )
  } else if (loading && payload === undefined) {
    listArea = (
      <div className="dsm-empty">
        <span className="dsm-emptyTitle">{tt('browse.loading')}</span>
      </div>
    )
  } else if (shown === 0) {
    const filtered = query !== '' || scope !== 'all' || status !== 'all'
    listArea = (
      <div className="dsm-empty">
        <span className="dsm-emptyTitle">{filtered ? tt('list.emptyFiltered') : tt('list.empty')}</span>
        {filtered ? (
          <button type="button" className="dsm-btn" onClick={clearFilters}>
            {tt('list.clearFilters')}
          </button>
        ) : null}
      </div>
    )
  } else {
    listArea = (
      <div className="dsm-list" ref={listRef} onScroll={onListScroll}>
        {groups.map((group) => (
          <SkillGroupSection
            key={group.source}
            group={group}
            collapsed={collapsed[group.source] === true}
            locale={locale}
            tt={tt}
            busyKey={busyKey}
            rowErrors={rowErrors}
            onToggle={() => toggleGroup(group.source)}
            onCommand={runCommand}
            onEdit={(skill) => props.onOpenDialog({ kind: 'edit', row: skill })}
            onDuplicate={(skill) => props.onOpenDialog({ kind: 'duplicate', row: skill })}
            onDelete={(skill) => props.onOpenDialog({ kind: 'delete', row: skill })}
          />
        ))}
      </div>
    )
  }

  return (
    <div className="dsm-root">
      <div className="dsm-topbar">
        <TopNav active={topTab} tt={tt} onChange={setTopTab} />
        <span className="dsm-spacer" />
        <select
          className="dsm-select"
          aria-label={tt('workspace.label')}
          title={workspaceSel}
          value={workspaceSel}
          onChange={(event) => selectWorkspace(event.target.value)}
          disabled={workspaces.length === 0}
        >
          {workspaces.map((workspace) => (
            <option key={workspace.root} value={workspace.root}>
              {workspace.missing ? `${workspace.name} (${tt('workspace.missing')})` : workspace.name}
            </option>
          ))}
        </select>
      </div>

      <div className="dsm-body">
        <div className="dsm-main">
          <PanelHeader
            stats={stats}
            loading={loading}
            tt={tt}
            onRefresh={() => void fill()}
            onOpenSettings={() => props.onOpenDialog({ kind: 'settings' })}
            onUpload={() => props.onOpenDialog({ kind: 'upload' })}
          />

          {restorable === null ? null : (
            <RestoreBanner
              info={restorable}
              busy={restoreBusy}
              tt={tt}
              onDecide={(restore) => decideRestore(restorable.root, restore)}
            />
          )}

          {topTab !== 'skills' ? (
            <TabPlaceholder tab={topTab} tt={tt} />
          ) : (
            <>
              {payload !== undefined && !payload.complete ? (
                <div className="dsm-banner" data-tone="warn">
                  {tt('list.incomplete')}
                </div>
              ) : null}
              {error !== undefined && payload !== undefined ? (
                <div className="dsm-banner" data-tone="error">
                  {error}
                </div>
              ) : null}
              {warnings.length > 0 ? (
                <div className="dsm-banner" data-tone="warn" title={warnings.join('\n')}>
                  {`${tt('list.warnings', { count: warnings.length })} · ${warnings[0] ?? ''}`}
                </div>
              ) : null}

              <SearchBox value={query} tt={tt} onChange={setQuery} />
              <FilterRow scope={scope} status={status} shown={shown} tt={tt} onScope={setScope} onStatus={setStatus} />
              {listArea}
            </>
          )}
        </div>
      </div>

      {notice ? (
        <WorkspaceDisableNotice
          tt={tt}
          onClose={() => setNotice(false)}
          onSilence={() => {
            setNotice(false)
            props.onSilenceNotice()
          }}
        />
      ) : null}

      {restoreOpen && restorable !== null ? (
        <RestoreDialog
          info={restorable}
          busy={restoreBusy}
          tt={tt}
          onClose={() => {
            dismissedRestore.current = restorable.root
            setRestoreOpen(false)
          }}
          onDecide={(restore) => decideRestore(restorable.root, restore)}
        />
      ) : null}
    </div>
  )
}
