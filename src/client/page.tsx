/**
 * The page shell: styles plus whichever modal the panel asked for.
 *
 * The panel owns its data and asks for a dialog by identity; this file only
 * decides what is currently on top, keeping the catalog state machines out of the
 * modal plumbing. Both modules' dialogs live here because a dialog always floats
 * above the whole page, not inside one tab.
 *
 * @module dsh-plugin-manager/client/page
 */

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { McpListPayload, McpRow } from '../shared/mcp-types.js'
import type { ListPayload, TopTab } from '../shared/types.js'
import { DEFAULT_SETTINGS, mergeSettings, type Settings, type SettingsPatch } from '../shared/settings.js'
import type { Api } from './api.js'
import { AgentsPane } from './components/agents-pane.js'
import { CreateDialog, ConfirmDeleteDialog, EditDialog } from './components/form-dialogs.js'
import { McpDeleteDialog, McpFormDialog } from './components/mcp-form-dialog.js'
import { SettingsDialog } from './components/settings-dialog.js'
import { UploadDialog } from './components/upload-dialog.js'
import { RulesPane } from './components/rules-pane.js'
import { dictionaryFor, format, type Translate } from './hooks.js'
import { createMcpApi, type McpApi } from './mcp-api.js'
import { McpPanel, type McpDialogState } from './mcp-panel.js'
import { createRulesApi, type RulesApi } from './rules-api.js'
import { SkillManagerPanel, type DialogState } from './panel.js'
import { CSS } from './styles.js'

/** Props for the page. */
export interface SkillManagerPageProps {
  readonly api: Api
  readonly locale: string
}

/**
 * Which dialog is on top.
 *
 * The two modules' states are kept apart rather than merged into one union: a
 * skills dialog can never be opened from the MCP tab, and merging them would make
 * every branch have to prove that.
 */
type AnyDialog =
  | { readonly module: 'skills'; readonly state: DialogState }
  | { readonly module: 'mcp'; readonly state: McpDialogState }

/** Render the panel surface and its dialogs. */
export function SkillManagerPage({ api, locale }: SkillManagerPageProps): ReactNode {
  const mcpApi: McpApi = useMemo(() => createMcpApi(), [])
  const rulesApi: RulesApi = useMemo(() => createRulesApi(), [])

  const [dialog, setDialog] = useState<AnyDialog | undefined>(undefined)
  const [payload, setPayload] = useState<ListPayload | undefined>(undefined)
  const [mcpPayload, setMcpPayload] = useState<McpListPayload | undefined>(undefined)
  const [topTab, setTopTab] = useState<TopTab>('skills')
  const [revision, setRevision] = useState(0)
  const [settings, setSettings] = useState<Settings | undefined>(undefined)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const tt: Translate = useMemo(() => {
    const dictionary = dictionaryFor(locale)
    return (key, values) => format(key, values, dictionary)
  }, [locale])

  /** Bump the revision, which tells both panels to refetch. */
  const refresh = useCallback((): void => setRevision((current) => current + 1), [])
  const close = useCallback((): void => setDialog(undefined), [])

  /** Finish a dialog: close it, then refetch so the list matches disk. */
  const done = useCallback((): void => {
    setDialog(undefined)
    refresh()
  }, [refresh])

  const openSkillsDialog = useCallback((state: DialogState): void => {
    if (state.kind === 'settings') {
      // One settings dialog is shared by all three tabs, so it is owned by the
      // page rather than one module's dialog branch.
      setSettingsOpen(true)
      return
    }
    setDialog({ module: 'skills', state })
  }, [])
  const openMcpDialog = useCallback((state: McpDialogState): void => {
    setDialog({ module: 'mcp', state })
  }, [])

  // The panel needs one preference (whether to explain a workspace disable), so
  // the page owns the value and the settings dialog reports its saves back here.
  useEffect(() => {
    let alive = true
    api
      .settings()
      .then((next) => {
        if (alive) setSettings(next)
      })
      .catch(() => {
        // Defaults remain in force; the panel still works without the file.
      })
    return () => {
      alive = false
    }
  }, [api])

  /** Apply a patch optimistically; a refused write is re-read from the host. */
  const saveSettings = useCallback(
    (patch: SettingsPatch): void => {
      setSettings((current) => (current === undefined ? current : mergeSettings(current, patch)))
      api
        .saveSettings(patch)
        .then((next) => setSettings(next))
        .catch(() => {
          void api
            .settings()
            .then((next) => setSettings(next))
            .catch(() => undefined)
        })
    },
    [api],
  )

  const workspace = payload?.workspace ?? ''

  /** Answer the restore question for every module; all three share one lifecycle. */
  const answerRestore = useCallback(
    (root: string, restore: boolean): void => {
      void api
        .restore(root, restore)
        .then(() => refresh())
        .catch(() => refresh())
    },
    [api, refresh],
  )

  /**
   * The workspace both panels work in.
   *
   * The MCP panel reports the workspace the host resolved for it, which is how the
   * picker and the two catalogs stay on the same directory even when the skills
   * tab has not loaded yet.
   */
  const settleWorkspace = useCallback((root: string): void => {
    setPayload((current) => (current === undefined || current.workspace === root ? current : { ...current, workspace: root }))
  }, [])

  /**
   * The MCP tab body.
   *
   * Built from the workspace the shared picker reports, so both tabs read the same
   * directory even before the skills catalog has loaded. A render prop rather than
   * a node keeps the picker's state authoritative.
   */
  const mcpContent = (workspaceRoot: string): ReactNode => (
    <McpPanel
      api={mcpApi}
      locale={locale}
      workspace={workspaceRoot}
      onWorkspaceSettled={settleWorkspace}
      revision={revision}
      onOpenDialog={openMcpDialog}
      onPayload={setMcpPayload}
      onRestore={answerRestore}
      onOpenSettings={() => setSettingsOpen(true)}
    />
  )

  /**
   * The agents tab body.
   *
   * Built from the shared picker's workspace so all three tabs always read the
   * same directory, even before the skills catalog has loaded.
   */
  const agentContent = (workspaceRoot: string): ReactNode => (
    <AgentsPane
      api={api}
      tt={tt}
      workspace={workspaceRoot === '' ? undefined : workspaceRoot}
      revision={revision}
      onWorkspaceSettled={settleWorkspace}
      onRestore={answerRestore}
      onOpenSettings={() => setSettingsOpen(true)}
    />
  )

  /**
   * The rules tab body, built from the shared picker's workspace like the other
   * two, so every tab reads the same directory.
   */
  const rulesContent = (workspaceRoot: string): ReactNode => (
    <RulesPane
      api={rulesApi}
      tt={tt}
      workspace={workspaceRoot === '' ? undefined : workspaceRoot}
      revision={revision}
      onWorkspaceSettled={settleWorkspace}
      onRestore={answerRestore}
      onOpenSettings={() => setSettingsOpen(true)}
    />
  )

  /** The names already in use, so the MCP form can refuse a duplicate before the host does. */
  const mcpTaken = (mcpPayload?.groups ?? []).flatMap((group) => group.servers.map((row) => row.name))

  /** Every known row, so "duplicate as template" can find the one it came from. */
  const mcpRows: readonly McpRow[] = (mcpPayload?.groups ?? []).flatMap((group) => group.servers)
  /** The row a duplicate dialog copies; looked up outside JSX so narrowing survives the callback. */
  const duplicateTemplate = (() => {
    if (dialog === undefined || dialog.module !== 'mcp' || dialog.state.kind !== 'duplicate') return undefined
    const name = dialog.state.row.name
    return mcpRows.find((row) => row.name === name)
  })()

  return (
    <div className="dsm-view">
      <style>{CSS}</style>

      <SkillManagerPanel
        api={api}
        locale={locale}
        revision={revision}
        onOpenDialog={openSkillsDialog}
        onPayload={setPayload}
        noticeEnabled={settings === undefined ? true : settings.notices.workspaceDisable}
        onSilenceNotice={() => saveSettings({ notices: { workspaceDisable: false } })}
        onRestore={answerRestore}
        previewLayering={settings?.preview.layering ?? DEFAULT_SETTINGS.preview.layering}
        disabledTabs={[
          ...(settings?.modules.mcp === false ? (['mcp'] as const) : []),
          ...(settings?.modules.agents === false ? (['agents'] as const) : []),
          ...(settings?.modules.skills === false ? (['skills'] as const) : []),
          ...(settings?.modules.rules === false ? (['rules'] as const) : []),
        ]}
        mcpContent={mcpContent}
        agentContent={agentContent}
        rulesContent={rulesContent}
        onTabChange={setTopTab}
      />

      {settingsOpen ? (
        <SettingsDialog
          api={api}
          tt={tt}
          onClose={() => setSettingsOpen(false)}
          onSaved={setSettings}
        />
      ) : null}

      {dialog === undefined ? null : dialog.module === 'skills' ? (
        dialog.state.kind === 'upload' ? (
          <UploadDialog
            api={api}
            tt={tt}
            payload={payload}
            settings={settings}
            onClose={close}
            onInstalled={refresh}
          />
        ) : dialog.state.kind === 'edit' ? (
          <EditDialog api={api} tt={tt} row={dialog.state.row} workspace={workspace} onClose={close} onSaved={done} />
        ) : dialog.state.kind === 'duplicate' ? (
          <CreateDialog
            api={api}
            tt={tt}
            draft={dialog.state.row}
            workspace={workspace}
            onClose={close}
            onCreated={done}
          />
        ) : dialog.state.kind === 'delete' ? (
          <ConfirmDeleteDialog
            api={api}
            tt={tt}
            row={dialog.state.row}
            workspace={workspace}
            onClose={close}
            onDeleted={done}
          />
        ) : null
      ) : dialog.state.kind === 'delete' ? (
        <McpDeleteDialog api={mcpApi} tt={tt} row={dialog.state.row} onClose={close} onDeleted={done} />
      ) : dialog.state.kind === 'edit' ? (
        <McpFormDialog
          api={mcpApi}
          tt={tt}
          row={dialog.state.row}
          template={undefined}
          scope={dialog.state.row.scope}
          workspace={workspace === '' ? undefined : workspace}
          taken={mcpTaken}
          onClose={close}
          onSaved={done}
        />
      ) : dialog.state.kind === 'duplicate' ? (
        <McpFormDialog
          api={mcpApi}
          tt={tt}
          row={undefined}
          template={duplicateTemplate}
          scope={dialog.state.row.scope}
          workspace={workspace === '' ? undefined : workspace}
          taken={mcpTaken}
          onClose={close}
          onSaved={done}
        />
      ) : (
        <McpFormDialog
          api={mcpApi}
          tt={tt}
          row={undefined}
          template={undefined}
          scope={dialog.state.scope}
          workspace={workspace === '' ? undefined : workspace}
          taken={mcpTaken}
          onClose={close}
          onSaved={done}
        />
      )}
    </div>
  )
}
