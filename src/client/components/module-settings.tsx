/**
 * The system-settings module-management page.
 *
 * Registered through the shell's `settings.section` slot so it appears as its
 * own page in the system settings navigation; no plugin uninstall is needed to
 * stop one module. The page is split the same way the settings dialog is:
 *
 * - {@link ModuleSettingsView} is presentational and renders from a settings
 *   value, so its structure and copy can be tested without a network call;
 * - {@link ModuleSettingsPage} owns loading, optimistic saving and the three
 *   module lists read from the existing routes.
 *
 * Each of the three modules (MCP, subagent presets, skills) carries an
 * independent switch persisted in `settings.json` under `modules.<id>`, a
 * compact live list, and a link to the full manager page.
 *
 * @module dsh-plugin-manager/client/components/module-settings
 */

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { AgentsPayload } from '../../shared/agent-types.js'
import type { McpCustomServerView, McpOverridesPayload, McpServerVisibilityState } from '../../shared/mcp-types.js'
import type { RulesPayload } from '../../shared/rules-types.js'
import {
  MODULE_IDS,
  mergeSettings,
  type ModuleId,
  type Settings,
  type SettingsPatch,
} from '../../shared/settings.js'
import type { ListPayload } from '../../shared/types.js'
import type { Api } from '../api.js'
import type { Translate } from '../hooks.js'
import type { McpSyncController, McpSyncState } from '../mcp-controller.js'
import { mcpRowEnablement } from '../mcp-view.js'
import type { RulesApi } from '../rules-api.js'
import { CSS } from '../styles.js'

/** One item shown in a module's compact list. */
export interface ModuleEntry {
  readonly key: string
  readonly name: string
  readonly description: string
  readonly enabled: boolean
}

/** One module's compact list state. */
export interface ModuleListState {
  readonly loading: boolean
  readonly error: string | undefined
  readonly entries: readonly ModuleEntry[]
}

/** The loading placeholder before the first list read settles. */
export const EMPTY_MODULE_LIST: ModuleListState = { loading: true, error: undefined, entries: [] }

/** Props for {@link ModuleSettingsView}. */
export interface ModuleSettingsViewProps {
  readonly settings: Settings | undefined
  readonly lists: Readonly<Record<ModuleId, ModuleListState>>
  readonly busy: ModuleId | null
  readonly error: string | undefined
  readonly tt: Translate
  readonly onToggle: (id: ModuleId, enabled: boolean) => void
  /** Open the full plugin panel on a given top tab. */
  readonly onOpenPanel?: ((tab: 'mcp' | 'skills' | 'agents' | 'rules') => void) | undefined
}

/** The copy for one module. */
function moduleCopy(id: ModuleId, tt: Translate): { title: string; hint: string } {
  if (id === 'mcp') return { title: tt('modules.mcp'), hint: tt('modules.mcpHint') }
  if (id === 'agents') return { title: tt('modules.agents'), hint: tt('modules.agentsHint') }
  if (id === 'rules') return { title: tt('modules.rules'), hint: tt('modules.rulesHint') }
  return { title: tt('modules.skills'), hint: tt('modules.skillsHint') }
}

/** The empty-list sentence for one module. */
function emptyCopy(id: ModuleId, tt: Translate): string {
  if (id === 'mcp') return tt('modules.mcpEmpty')
  if (id === 'agents') return tt('modules.agentsEmpty')
  if (id === 'rules') return tt('modules.rulesEmpty')
  return tt('modules.skillsEmpty')
}

/** Build a compact list payload from raw route data. */
export function entriesFromSkills(payload: ListPayload): ModuleEntry[] {
  return payload.groups.flatMap((group) =>
    group.skills.map((skill) => ({
      key: `${group.source}:${skill.name}`,
      name: skill.name,
      description: skill.description,
      enabled: skill.effectiveEnabled,
    })),
  )
}

/**
 * Build the compact MCP list from the official Connectors rows.
 *
 * The enabled column reports the merged state for the workspace in view, the
 * same value the MCP tab shows: a workspace-disabled server reads as disabled
 * here even though the official row is on, and a paused workspace's overrides
 * are ignored.
 */
export function entriesFromMcp(
  servers: readonly McpCustomServerView[],
  overrides: Readonly<Record<string, 'enabled' | 'disabled'>> = {},
  paused = false,
  serverStates: Readonly<Record<string, McpServerVisibilityState>> = {},
): ModuleEntry[] {
  return servers.map((server) => {
    const raw = server.raw
    let description = ''
    if (raw !== undefined) {
      if (raw['transport'] === 'stdio') {
        const command = typeof raw['command'] === 'string' ? raw['command'] : ''
        const args = Array.isArray(raw['args'])
          ? raw['args'].filter((arg): arg is string => typeof arg === 'string' && arg !== '')
          : []
        description = [command, ...args].filter((part) => part !== '').join(' ')
      } else {
        description = typeof raw['url'] === 'string' ? raw['url'] : ''
      }
    }
    if (server.state === 'failed') description = server.error
    const override = paused ? 'default' : overrides[server.name] ?? 'default'
    const globalEnabled = serverStates[server.name]?.globalEnabled ?? server.state !== 'off'
    return {
      key: server.id,
      name: server.name,
      description,
      enabled: mcpRowEnablement(server, override, globalEnabled).effectiveEnabled,
    }
  })
}

/** Build the compact subagent list from an agents payload. */
export function entriesFromAgents(payload: AgentsPayload): ModuleEntry[] {
  return payload.cards
    .filter((card) => card.shadowedBy === null)
    .map((card) => ({
      key: `${card.source}:${card.name}`,
      name: card.name,
      description: card.description,
      enabled: card.effectiveEnabled ?? card.globalEnabled ?? !card.disabled,
    }))
}

/** Build the compact rule list from a rules payload. */
export function entriesFromRules(payload: RulesPayload): ModuleEntry[] {
  return payload.rules
    .filter((row) => row.shadowedBy === null)
    .map((row) => ({
      key: row.path,
      name: row.name,
      description: row.description === '' ? row.displayPath : row.description,
      // 规则现在和其余三个模块一样有两级启停：状态列报告生效值，而不是模式。
      enabled: row.effectiveEnabled,
    }))
}

/**
 * Render the module-management page from a settings value, without transport.
 *
 * @param props - current settings, list states and handlers.
 */
export function ModuleSettingsView(props: ModuleSettingsViewProps): ReactNode {
  const { settings, lists, busy, error, tt } = props

  return (
    <>
      <style>{CSS}</style>
      <div className="dsm-modulePage">
        <p className="dsm-hint">{tt('modules.hint')}</p>
        {error === undefined ? null : (
          <div className="dsm-banner" data-tone="error">
            {error}
          </div>
        )}
        {settings === undefined ? (
          <p className="dsm-hint">{tt('modules.loading')}</p>
        ) : (
          MODULE_IDS.map((id) => {
            const on = settings.modules[id] !== false
            const copy = moduleCopy(id, tt)
            const list = lists[id]
            return (
              <section key={id} className="dsm-settingsSection dsm-moduleSection" data-module={id}>
                <div className="dsm-moduleHead">
                  <div className="dsm-moduleTitleBlock">
                    <h4 className="dsm-settingsTitle">{copy.title}</h4>
                    <p className="dsm-hint">{copy.hint}</p>
                  </div>
                  <span className="dsm-spacer" />
                  <span
                    className="dsm-statusPill"
                    data-on={on ? 'true' : undefined}
                  >
                    {on ? tt('modules.status.enabled') : tt('modules.status.disabled')}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={on}
                    aria-label={`${copy.title} · ${on ? tt('modules.toggleOff') : tt('modules.toggleOn')}`}
                    title={on ? tt('modules.toggleOff') : tt('modules.toggleOn')}
                    className="dsm-switch"
                    data-on={on ? 'true' : undefined}
                    disabled={busy === id}
                    onClick={() => props.onToggle(id, !on)}
                  >
                    <span className="dsm-switchKnob" aria-hidden="true" />
                  </button>
                  {props.onOpenPanel === undefined ? null : (
                    <button
                      type="button"
                      className="dsm-btn dsm-btnSm"
                      title={tt('modules.openPanel')}
                      onClick={() => props.onOpenPanel?.(id)}
                    >
                      {tt('modules.manage')}
                    </button>
                  )}
                </div>

                {!on ? (
                  <p className="dsm-hint">{tt('modules.moduleDisabledHint')}</p>
                ) : list.loading ? (
                  <p className="dsm-hint">{tt('modules.loading')}</p>
                ) : list.error !== undefined ? (
                  <div className="dsm-banner" data-tone="error">
                    {tt('modules.loadFailed', { error: list.error })}
                  </div>
                ) : list.entries.length === 0 ? (
                  <p className="dsm-hint">{emptyCopy(id, tt)}</p>
                ) : (
                  <ul className="dsm-moduleList">
                    {list.entries.map((entry) => (
                      <li key={entry.key} className="dsm-moduleItem">
                        <span className="dsm-moduleItemName" title={entry.name}>
                          {entry.name}
                        </span>
                        <span className="dsm-moduleItemDesc" title={entry.description}>
                          {entry.description}
                        </span>
                        <span className="dsm-statusPill" data-on={entry.enabled ? 'true' : undefined}>
                          {entry.enabled ? tt('modules.status.enabled') : tt('modules.status.disabled')}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )
          })
        )}
      </div>
    </>
  )
}

/** Props for {@link ModuleSettingsPage}. */
export interface ModuleSettingsPageProps {
  readonly api: Api
  /** Shared controller of the official Connectors and MCP manager Remotes. */
  readonly mcpController?: McpSyncController | undefined
  readonly rulesApi?: RulesApi | undefined
  readonly tt: Translate
  /** The workspace the lists should be read for; undefined means the host default. */
  readonly workspace?: string | undefined
  /** Open the full plugin panel on a given top tab. */
  readonly onOpenPanel?: ((tab: 'mcp' | 'skills' | 'agents' | 'rules') => void) | undefined
}

/**
 * Load, edit and render the module-management page.
 *
 * The switch is applied optimistically and rolled back if the host refuses the
 * write, mirroring the settings dialog.
 *
 * @param props - the clients, copy and host wiring.
 */
export function ModuleSettingsPage({ api, mcpController, rulesApi, tt, workspace, onOpenPanel }: ModuleSettingsPageProps): ReactNode {
  const [settings, setSettings] = useState<Settings | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState<ModuleId | null>(null)
  const [resolvedWorkspace, setResolvedWorkspace] = useState<string | undefined>(workspace)
  const [mcpSnapshot, setMcpSnapshot] = useState<McpSyncState | undefined>(() => mcpController?.getSnapshot())
  const [lists, setLists] = useState<Record<ModuleId, ModuleListState>>({
    mcp: EMPTY_MODULE_LIST,
    agents: EMPTY_MODULE_LIST,
    skills: EMPTY_MODULE_LIST,
    rules: EMPTY_MODULE_LIST,
  })

  useEffect(() => {
    let alive = true
    api
      .settings()
      .then((next) => {
        if (alive) setSettings(next)
      })
      .catch((caught: unknown) => {
        if (alive) {
          setError(tt('modules.loadFailed', { error: caught instanceof Error ? caught.message : String(caught) }))
        }
      })
    return () => {
      alive = false
    }
  }, [api, tt])

  // The MCP rows come from the official connectors stream, not from a plugin route.
  useEffect(() => {
    setResolvedWorkspace(workspace)
  }, [workspace])

  // The settings page has no workspace picker. Without an explicit workspace it
  // asks the host for the default one, so the MCP compact list reports the
  // merged state for the same workspace the other module lists read.
  useEffect(() => {
    if (workspace !== undefined) return undefined
    let alive = true
    api
      .workspaces()
      .then((payload) => {
        if (alive && payload.workspace !== '') setResolvedWorkspace(payload.workspace)
      })
      .catch(() => {
        // The global layer alone is still a useful compact list.
      })
    return () => {
      alive = false
    }
  }, [api, workspace])

  useEffect(() => {
    if (mcpController === undefined) {
      setMcpSnapshot(undefined)
      return undefined
    }
    mcpController.ensure()
    setMcpSnapshot(mcpController.getSnapshot())
    return mcpController.subscribe(() => setMcpSnapshot(mcpController.getSnapshot()))
  }, [mcpController])

  // The compact list reads the workspace layer straight from the host route
  // for the workspace in view. It must not rebind the shared MCP controller:
  // the panel owns that controller's workspace scope, and a settings-page
  // rebinding would silently point the panel's rows — and their row actions,
  // which write through the controller's scope — at another workspace.
  const [mcpOverrides, setMcpOverrides] = useState<McpOverridesPayload | undefined>(undefined)
  useEffect(() => {
    if (resolvedWorkspace === undefined || resolvedWorkspace === '') {
      setMcpOverrides(undefined)
      return undefined
    }
    let alive = true
    api
      .mcpOverrides(resolvedWorkspace)
      .then((payload) => {
        if (alive) setMcpOverrides(payload)
      })
      .catch(() => {
        // The global layer alone is still a useful compact list.
        if (alive) setMcpOverrides(undefined)
      })
    return () => {
      alive = false
    }
  }, [api, resolvedWorkspace])

  const loadList = useCallback(
    (id: ModuleId): void => {
      setLists((current) => ({ ...current, [id]: { ...current[id], loading: true, error: undefined } }))
      const fail = (caught: unknown): void => {
        setLists((current) => ({
          ...current,
          [id]: {
            loading: false,
            error: caught instanceof Error ? caught.message : String(caught),
            entries: [],
          },
        }))
      }
      const done = (entries: readonly ModuleEntry[]): void => {
        setLists((current) => ({ ...current, [id]: { loading: false, error: undefined, entries } }))
      }
      if (id === 'skills') {
        api.list(workspace).then((payload) => done(entriesFromSkills(payload))).catch(fail)
      } else if (id === 'rules') {
        if (rulesApi === undefined) done([])
        else rulesApi.list(workspace).then((payload) => done(entriesFromRules(payload))).catch(fail)
      } else {
        api.agents(workspace).then((payload) => done(entriesFromAgents(payload))).catch(fail)
      }
    },
    [api, rulesApi, workspace],
  )

  /** Load a module's list whenever its switch is on (or settings arrived). */
  useEffect(() => {
    if (settings === undefined) return
    for (const id of MODULE_IDS) {
      if (settings.modules[id] && id !== 'mcp') loadList(id)
    }
  }, [settings, loadList])

  const toggle = useCallback(
    (id: ModuleId, enabled: boolean): void => {
      if (settings === undefined) return
      const previous = settings
      const patch: SettingsPatch = {
        modules: { [id]: enabled },
      }
      setSettings(mergeSettings(settings, patch))
      setBusy(id)
      setError(undefined)
      api
        .saveSettings(patch)
        .then((saved) => {
          setSettings(saved)
          if (enabled) {
            if (id === 'mcp') mcpController?.ensure()
            else loadList(id)
          } else {
            setLists((current) => ({ ...current, [id]: { loading: false, error: undefined, entries: [] } }))
          }
        })
        .catch((caught: unknown) => {
          setSettings(previous)
          setError(tt('modules.saveFailed', { error: caught instanceof Error ? caught.message : String(caught) }))
        })
        .finally(() => setBusy(null))
    },
    [api, loadList, mcpController, settings, tt],
  )

  const mcpList: ModuleListState = (() => {
    if (mcpController === undefined || mcpSnapshot === undefined) {
      return { loading: false, error: tt('mcp.sync.unavailableTitle'), entries: [] }
    }
    if (!mcpSnapshot.connectorsAttached) {
      if (mcpSnapshot.status === 'idle' || mcpSnapshot.status === 'loading') return EMPTY_MODULE_LIST
      return { loading: false, error: tt('mcp.sync.unavailableTitle'), entries: [] }
    }
    if (mcpSnapshot.status === 'unavailable') {
      return { loading: false, error: tt('mcp.sync.unavailableHost'), entries: [] }
    }
    if (mcpSnapshot.status === 'error') {
      return {
        loading: false,
        error: mcpSnapshot.streamError === undefined
          ? tt('mcp.sync.streamErrorGeneric')
          : tt('mcp.sync.streamError', { message: mcpSnapshot.streamError }),
        entries: [],
      }
    }
    if (mcpSnapshot.status !== 'ready') return EMPTY_MODULE_LIST
    return {
      loading: false,
      error: undefined,
      entries: entriesFromMcp(
        mcpSnapshot.servers,
        mcpOverrides?.overrides ?? {},
        mcpOverrides?.paused === true,
        mcpOverrides?.states ?? {},
      ),
    }
  })()

  return (
    <ModuleSettingsView
      settings={settings}
      lists={{ ...lists, mcp: mcpList }}
      busy={busy}
      error={error}
      tt={tt}
      onToggle={toggle}
      onOpenPanel={onOpenPanel}
    />
  )
}
