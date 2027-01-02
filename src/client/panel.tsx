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
import type { PreviewLayering } from '../shared/settings.js'
import type { Api } from './api.js'
import { countRows, filterGroups } from './catalog-view.js'
import { FilterRow, SearchBox } from './components/filters.js'
import { PanelHeader } from './components/header.js'
import { WorkspaceDisableNotice } from './components/notice-dialog.js'
import { RestoreDialog } from './components/restore-dialog.js'
import { RestoreBanner } from './components/restore-banner.js'
import { SkillDetailPanel, type DetailMode } from './components/skill-detail.js'
import { SkillGroupSection, rowKey } from './components/skill-group.js'
import { applyCommand, writesOf, type RowCommand } from './components/split-button.js'
import { TabPlaceholder, TopNav } from './components/top-nav.js'
import { dictionaryFor, format, type Translate } from './hooks.js'
import { dismissesDrawer, elementOf } from './drawer-dismiss.js'
import { loadViewState, normalizeInitialScope, saveViewState, type ViewState } from './view-state.js'
import { consumePanelTab, subscribePanelTab } from './panel-nav.js'
import { nextSelection } from './workspace-sync.js'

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
  /**
   * The MCP tab body.
   *
   * It is rendered by the page and passed in rather than imported here, because
   * the two tabs share one top bar: the segmented control and the workspace
   * picker live in this component, so switching tabs must never remount them or
   * the selection would flicker and the two tabs could disagree about which
   * workspace is in view. The render prop receives the workspace the picker is on.
   */
  readonly mcpContent?: (workspace: string) => ReactNode
  /**
   * The agents tab body.
   *
   * Passed in for the same reason the MCP body is: the segmented control and the
   * workspace picker live in this component, so every tab must render through the
   * one workspace the picker is on rather than fetching its own.
   */
  readonly agentContent?: (workspace: string) => ReactNode
  /**
   * The rules tab body, passed in for the same reason the other two are: the
   * segmented control and the workspace picker live in this component, so every
   * tab must render through the one workspace the picker is on.
   */
  readonly rulesContent?: (workspace: string) => ReactNode
  /** Reports the open top entry, so the page knows which tab's dialogs are valid. */
  readonly onTabChange?: (tab: TopTab) => void
  /**
   * How the preview occupies the workspace.
   *
   * Owned by the page, not fetched here: the settings dialog reports its saves
   * back to the page, so a layering changed there reaches an open preview in the
   * same commit. Reading it in this component would need its own request and
   * would go stale the moment the dialog wrote the file.
   */
  readonly previewLayering: PreviewLayering
  /** Tabs whose module is switched off in settings. */
  readonly disabledTabs?: readonly TopTab[] | undefined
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

  const [topTab, setTopTab] = useState<TopTab>(() => consumePanelTab() ?? initialView.topTab)

  // The settings page may ask for another tab while this panel is still mounted
  // (the main panel is already open); a mount-time consume alone would miss it.
  useEffect(
    () =>
      subscribePanelTab((tab) => {
        consumePanelTab()
        setTopTab(tab)
      }),
    [],
  )
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<ScopeFilter>(initialView.scope)
  const [status, setStatus] = useState<StatusFilter>(initialView.status)
  /**
   * The remembered view may still carry the old default workspace-only filter
   * even though the workspace has no workspace-scoped skills. Normalize it once
   * after the first payload arrives, so the catalog is visible and the stale
   * filter does not persist across reloads.
   */
  const scopeNormalized = useRef(false)
  useEffect(() => {
    if (scopeNormalized.current || payload === undefined) return
    scopeNormalized.current = true
    const hasWorkspaceRows = payload.groups.some((group) => group.category === 'workspace')
    const next = normalizeInitialScope(scope, hasWorkspaceRows)
    if (next !== scope) setScope(next)
  }, [payload, scope])
  const [workspaceSel, setWorkspaceSel] = useState(initialView.workspace)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(initialView.collapsed)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  /**
   * The row the side preview shows, as a key rather than a copy.
   *
   * Holding the key means the preview re-reads the row the list currently has,
   * so a toggle made while it is open -- from the card behind it or from the
   * preview's own actions -- is reflected instead of freezing a stale copy.
   */
  const [previewKey, setPreviewKey] = useState<string | null>(null)
  /**
   * How the preview is shown.
   *
   * Deliberately per-open rather than remembered: it starts as the plain side
   * preview every time, so a full-screen view left behind by a previous skill
   * cannot hide the list the user just came from. The persistent preference is
   * the layering below, which genuinely is about the user rather than the visit.
   */
  const [previewMode, setPreviewMode] = useState<DetailMode>('side')
  /** The workspace-disable notice for the current occurrence. */
  const [notice, setNotice] = useState(false)
  /** Whether the restore question is on screen, and whether an answer is in flight. */
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [restoreBusy, setRestoreBusy] = useState(false)
  /**
   * The retirement instant already answered or dismissed in this session.
   *
   * Keyed by `retiredAt`, not by root: every re-registration stamps a new
   * retirement instant, so a fresh delete-and-re-create always asks again, while
   * the same pending question is never reopened twice.
   */
  const handledRetirement = useRef<number | null>(null)

  const generation = useRef(0)
  /**
   * The workspace in view, readable from a stable callback.
   *
   * `fill` must not change identity when the selection changes: it is the single
   * read path, and an identity change would re-run every effect that lists it
   * (fetching twice per switch) or force those effects to omit it (fetching not
   * at all). Reading the ref keeps one stable function that always sees the
   * current selection.
   */
  const selected = useRef(initialView.workspace)
  /** The list offset to restore, then the last one seen. */
  const remembered = useRef(initialView.scrollTop)
  const listNode = useRef<HTMLDivElement | null>(null)
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  /** The retired configuration waiting for an answer, when there is one. */
  const restorable = payload?.restorable ?? null

  /**
   * Ask on every re-registration.
   *
   * Restoring or discarding is the user's decision, so the dialog is not
   * suppressible by closing it: closing only postpones, and the banner keeps the
   * choice reachable. The one thing that stops the dialog reopening is having
   * already handled that exact retirement in this session.
   */
  useEffect(() => {
    setRestoreBusy(false)
    if (restorable === null) return
    if (handledRetirement.current === restorable.retiredAt) return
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
   * in the middle of an unrelated list; the view starts at the top again. The
   * read is kicked here rather than from an effect on the selection, because
   * `fill` is deliberately stable: an effect listing it would either miss the
   * change or fire twice.
   */
  const fillRef = useRef<() => Promise<void>>(async () => {})

  const selectWorkspace = useCallback(
    (root: string): void => {
      selected.current = root
      setWorkspaceSel(root)
      remembered.current = 0
      if (listNode.current !== null) listNode.current.scrollTop = 0
      // A preview belongs to one observation of one workspace: the same name in
      // another workspace is a different row with a different override, so the
      // key it was opened under no longer identifies anything to show.
      setPreviewKey(null)
      void fillRef.current()
    },
    [],
  )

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
    props.onTabChange?.(topTab)
  }, [topTab, scope, status, workspaceSel, collapsed])

  /**
   * Load the catalog for the workspace in view.
   *
   * Every read also settles the picker: the payload carries the workspace the
   * host actually answered for, so a selection that no longer exists is replaced
   * in the same pass instead of surviving as a locked row. That makes the seam
   * between the shell and this panel get repaired wherever a read happens --
   * opening the panel, changing the picker, pressing refresh, or a mutation
   * reading back -- without a timer guessing when to look.
   */
  const fill = useCallback(async (): Promise<void> => {
    generation.current += 1
    const mine = generation.current
    const current = selected.current
    setLoading(true)
    setError(undefined)
    try {
      const next = await api.list(current === '' ? undefined : current)
      if (mine !== generation.current) return
      setPayload(next)
      onPayload(next)
      // The panel is always scoped to exactly one workspace: the host resolves
      // one, and the first load adopts it so the picker can never offer "all
      // workspaces" -- a scope no override is stored against and no session reads.
      const settled = nextSelection(current, next.workspace, next.workspaces)
      if (settled !== current && settled !== '') {
        selected.current = settled
        setWorkspaceSel(settled)
      }
    } catch (caught) {
      if (mine !== generation.current) return
      setError(tt('list.error', { error: caught instanceof Error ? caught.message : String(caught) }))
    } finally {
      // Always clear the flag. Guarding it by generation left `loading` stuck on
      // whenever a newer read superseded this one, which disabled the refresh
      // button permanently -- the panel then looked unresponsive until remount.
      setLoading(false)
    }
  }, [api, tt, onPayload])

  fillRef.current = fill

  /**
   * Re-read on every in-plugin page switch.
   *
   * Choosing another top entry (拓展 / MCP / 智能体 / 技能) or another scope chip
   * (全部 / 全局 / 工作区 / 拓展 / 内置) is a navigation, and a navigation must show
   * current data rather than whatever was cached when the panel first opened.
   * The scroll offset is deliberately untouched here: only a workspace change
   * resets the position, because only that changes what the list contains.
   *
   * `fill` is NOT in this list: it changes identity whenever the workspace
   * changes, and including it would fetch twice for one switch. The workspace
   * change is covered because `fill` is redefined by it and the next navigation
   * picks the new definition up -- plus `selectWorkspace` triggers a read itself.
   */
  useEffect(() => {
    void fill()
  }, [topTab, scope, status, props.revision])

  /**
   * Also refresh when the page becomes visible again.
   *
   * Mount is the normal path: leaving the panel unmounts it, so coming back runs
   * the effect above with the remembered filters and offset. A shell that merely
   * hides the panel would never remount it, so a document that returns to the
   * foreground refreshes too. This is not polling: it fires on an actual
   * visibility transition, never on a timer.
   */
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
    if (restorable !== null) handledRetirement.current = restorable.retiredAt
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

  /**
   * The row the preview shows, resolved by key on every render.
   *
   * Storing the row itself would freeze whatever the card looked like when it
   * was double-clicked, so the preview would keep claiming "enabled" after a
   * toggle. Resolving the key against the groups instead means the preview and
   * the card behind it are always the same observation.
   */
  const previewSkill = useMemo(() => {
    if (previewKey === null) return undefined
    for (const group of payload?.groups ?? []) {
      for (const skill of group.skills) {
        if (rowKey(skill) === previewKey) return skill
      }
    }
    return undefined
  }, [payload, previewKey])

  /**
   * Drop the preview when its row is no longer in the catalog.
   *
   * A refetch can retire a row -- deleting it, clearing its record, or renaming
   * it outside the panel -- and a preview of a row that no longer exists has
   * nothing left to read. Only an answered payload closes it: an unanswered
   * read must not blink the preview away while a refresh is in flight.
   */
  useEffect(() => {
    if (previewKey === null || payload === undefined || previewSkill !== undefined) return
    setPreviewKey(null)
  }, [payload, previewKey, previewSkill])

  /**
   * Close a floating preview on Escape.
   *
   * Only the modal and full modes behave like a layer that can be dismissed:
   * the side preview leaves the list visible, so Escape is not the only way out
   * of it and stealing the key would surprise a reader who is merely looking.
   */
  useEffect(() => {
    if (previewKey === null || previewMode === 'side') return undefined
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      setPreviewKey(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [previewKey, previewMode])

  /**
   * Close the side drawer on a pointer-down outside it.
   *
   * The listener is only armed for the side mode: modal and full views already
   * have their own escape paths. `dismissesDrawer` keeps presses inside the
   * panel, on another skill card (a content switch that must keep the drawer
   * open), and inside a dialog from taking the drawer down. Capture phase makes
   * the rule independent of React's synthetic bubbling.
   */
  useEffect(() => {
    if (previewKey === null || previewMode !== 'side' || typeof document === 'undefined') return undefined
    const onPointerDown = (event: PointerEvent): void => {
      if (!dismissesDrawer(elementOf(event.target))) return
      setPreviewKey(null)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [previewKey, previewMode])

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
            openKey={previewKey}
            onPreview={(skill) => {
              setPreviewKey(rowKey(skill))
              // Opening the preview is a deliberate request to read it, so it
              // always starts as the side preview: inheriting a modal or a
              // full-screen view left behind by a previous row would put an
              // extra dismissal between the user and the list they came from.
              setPreviewMode('side')
            }}
          />
        ))}
      </div>
    )
  }

  return (
    <div className="dsm-root">
      <div className="dsm-topbar">
        <TopNav active={topTab} tt={tt} onChange={setTopTab} disabled={props.disabledTabs} />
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

      {/* The preview lives inside the workspace body in every mode, which is what
          keeps the shell's global header uncovered no matter how the user asked
          the preview to sit. The body is the positioning context; the CSS decides
          whether the preview squeezes the list, floats over it, or replaces it. */}
      <div
        className="dsm-body"
        data-detail-mode={previewSkill === undefined ? undefined : previewMode}
        data-detail-layering={previewSkill === undefined ? undefined : props.previewLayering}
      >
        <div className="dsm-main">
          {topTab === 'mcp' && props.mcpContent !== undefined ? (
            props.mcpContent(workspaceSel)
          ) : topTab === 'agents' && props.agentContent !== undefined ? (
            props.agentContent(workspaceSel)
          ) : topTab === 'rules' && props.rulesContent !== undefined ? (
            props.rulesContent(workspaceSel)
          ) : topTab === 'rules' ? (
            // The page supplies no rules body, which means the module is
            // switched off; the segmented control already says so.
            null
          ) : topTab !== 'skills' ? (
            <>
              <PanelHeader
                stats={stats}
                loading={loading}
                tt={tt}
                onRefresh={() => void fill()}
                onOpenSettings={() => props.onOpenDialog({ kind: 'settings' })}
                onUpload={() => props.onOpenDialog({ kind: 'upload' })}
              />
              <TabPlaceholder tab={topTab} tt={tt} />
            </>
          ) : (
            <>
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

        {previewSkill === undefined ? null : (
          <>
            {/* Only the modal floats a scrim. The side drawer sits beside the
                list without dimming it, so opening and closing the preview
                keeps the same page background; its shadow and edge carry the
                separation instead. The backdrop covers only the workspace,
                never the shell's header. */}
            {previewMode === 'modal' ? (
              <div
                className="dsm-detailScrim"
                role="presentation"
                onClick={() => setPreviewKey(null)}
              />
            ) : null}
            <SkillDetailPanel
              api={api}
              skill={previewSkill}
              workspace={payload?.workspace === '' ? undefined : payload?.workspace}
              locale={locale}
              tt={tt}
              mode={previewMode}
              layering={props.previewLayering}
              onBack={() => setPreviewKey(null)}
              onMode={setPreviewMode}
            />
          </>
        )}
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
          onClose={() => setRestoreOpen(false)}
          onDecide={(restore) => decideRestore(restorable.root, restore)}
        />
      ) : null}
    </div>
  )
}
