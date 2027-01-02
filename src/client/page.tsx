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
import type { ListPayload, TopTab } from '../shared/types.js'
import { DEFAULT_SETTINGS, mergeSettings, type Settings, type SettingsPatch } from '../shared/settings.js'
import type { Api } from './api.js'
import { AgentsPane } from './components/agents-pane.js'
import { CreateDialog, ConfirmDeleteDialog, EditDialog } from './components/form-dialogs.js'
import { SettingsDialog } from './components/settings-dialog.js'
import { UploadDialog } from './components/upload-dialog.js'
import { RulesPane } from './components/rules-pane.js'
import { dictionaryFor, format, type Translate } from './hooks.js'
import type { McpSyncController } from './mcp-controller.js'
import { McpPanel } from './mcp-panel.js'
import { createRulesApi, type RulesApi } from './rules-api.js'
import { SkillManagerPanel, type DialogState } from './panel.js'
import { CSS } from './styles.js'

/** Props for the page. */
export interface SkillManagerPageProps {
  readonly api: Api
  readonly locale: string
  /** The shared official-Remote controller; absent in shells without the MCP Remote. */
  readonly mcpController?: McpSyncController | undefined
}

/** Render the panel surface and its dialogs. */
export function SkillManagerPage({ api, locale, mcpController }: SkillManagerPageProps): ReactNode {
  const rulesApi: RulesApi = useMemo(() => createRulesApi(), [])

  const [dialog, setDialog] = useState<DialogState | undefined>(undefined)
  const [payload, setPayload] = useState<ListPayload | undefined>(undefined)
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
    setDialog(state)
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

  /** The workspace the skills, agents and rules panels work in. */
  const settleWorkspace = useCallback((root: string): void => {
    setPayload((current) => (current === undefined || current.workspace === root ? current : { ...current, workspace: root }))
  }, [])

  /**
   * The MCP tab body, built from the shared picker's workspace like the other
   * tabs: server rows stay official Connectors rows, while the workspace layer
   * is read and written for the workspace in view.
   */
  const mcpContent = (workspaceRoot: string): ReactNode => (
    <McpPanel controller={mcpController} workspace={workspaceRoot} tt={tt} />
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

      {dialog === undefined ? null : dialog.kind === 'upload' ? (
          <UploadDialog
            api={api}
            tt={tt}
            payload={payload}
            settings={settings}
            onClose={close}
            onInstalled={refresh}
          />
        ) : dialog.kind === 'edit' ? (
          <EditDialog api={api} tt={tt} row={dialog.row} workspace={workspace} onClose={close} onSaved={done} />
        ) : dialog.kind === 'duplicate' ? (
          <CreateDialog
            api={api}
            tt={tt}
            draft={dialog.row}
            workspace={workspace}
            onClose={close}
            onCreated={done}
          />
        ) : dialog.kind === 'delete' ? (
          <ConfirmDeleteDialog
            api={api}
            tt={tt}
            row={dialog.row}
            workspace={workspace}
            onClose={close}
            onDeleted={done}
          />
        ) : null}
    </div>
  )
}
