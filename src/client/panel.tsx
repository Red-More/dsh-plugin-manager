/**
 * The skills panel: data flow and composition.
 *
 * This component owns fetching and the wiring around it only. Filtering lives in
 * `catalog-view.ts`, and the header, filters, groups and cards are their own
 * components, so a change to card design never means touching fetch logic.
 *
 * @module dsh-plugin-manager/client/panel
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ListPayload, OverrideValue, ScopeFilter, SkillRow, StatusFilter, TopTab } from '../shared/types.js'
import type { Api } from './api.js'
import { countRows, filterGroups } from './catalog-view.js'
import { FilterRow, SearchBox } from './components/filters.js'
import { PanelHeader } from './components/header.js'
import { SkillGroupSection, rowKey } from './components/skill-group.js'
import { TabPlaceholder, TopNav } from './components/top-nav.js'
import { dictionaryFor, format, type Translate } from './hooks.js'

/** Which dialog is open, and for which row. */
export type DialogState =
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
  const [topTab, setTopTab] = useState<TopTab>('skills')
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<ScopeFilter>('workspace')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [workspaceSel, setWorkspaceSel] = useState('')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})

  const generation = useRef(0)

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

  /** Run a mutation optimistically and roll it back if the route refuses. */
  const mutate = useCallback(
    async (skill: SkillRow, optimistic: Partial<SkillRow>, action: () => Promise<unknown>): Promise<void> => {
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
      } catch (caught) {
        const revert: Record<string, unknown> = {}
        for (const field of Object.keys(optimistic)) revert[field] = skill[field as keyof SkillRow]
        patchRow(key, revert as Partial<SkillRow>)
        setRowErrors((current) => ({ ...current, [key]: caught instanceof Error ? caught.message : String(caught) }))
      } finally {
        setBusyKey(null)
      }
    },
    [patchRow],
  )

  /** Set the global layer to an explicit value. */
  const setGlobal = useCallback(
    (skill: SkillRow, enabled: boolean): void => {
      const skillPath = skill.path
      if (!skill.fileWritable || skillPath === null) return
      const effective = skill.override === 'enabled' ? true : skill.override === 'disabled' ? false : enabled
      void mutate(skill, { globalModelInvocable: enabled, effectiveEnabled: effective }, () =>
        api.setGlobal(skill.name, skillPath, enabled, payload?.workspace),
      )
    },
    [api, mutate, payload],
  )

  /** The left half of a split control flips the global layer. */
  const toggleGlobal = useCallback(
    (skill: SkillRow): void => {
      setGlobal(skill, !skill.globalModelInvocable)
    },
    [setGlobal],
  )

  const setOverride = useCallback(
    (skill: SkillRow, value: OverrideValue): void => {
      if (value === 'enabled' && !skill.overrideWritable) return
      const effective = value === 'enabled' ? true : value === 'disabled' ? false : skill.globalModelInvocable
      // Send the row's identity along so a `disabled` override that hides a
      // provider-backed skill can still be listed and turned back on.
      const memory = {
        description: skill.description,
        whenToUse: skill.whenToUse ?? undefined,
        provider: skill.provider,
        path: skill.path ?? undefined,
      }
      void mutate(skill, { override: value, effectiveEnabled: effective }, () =>
        api.setOverride(skill.name, value, payload?.workspace, memory),
      )
    },
    [api, mutate, payload],
  )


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
      <div className="dsm-list">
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
            onToggleGlobal={toggleGlobal}
            onSetGlobal={setGlobal}
            onSetOverride={setOverride}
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
          value={workspaceSel}
          onChange={(event) => setWorkspaceSel(event.target.value)}
        >
          <option value="">{tt('workspace.all')}</option>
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
            onUpload={() => props.onOpenDialog({ kind: 'upload' })}
          />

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
    </div>
  )
}
