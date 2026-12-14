/**
 * The page shell: styles plus whichever modal the panel asked for.
 *
 * The panel owns its data and asks for a dialog by identity; this file only
 * decides what is currently on top, keeping the catalog state machine out of the
 * modal plumbing.
 *
 * @module dsh-plugin-manager/client/page
 */

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { ListPayload } from '../shared/types.js'
import { DEFAULT_SETTINGS, mergeSettings, type Settings, type SettingsPatch } from '../shared/settings.js'
import type { Api } from './api.js'
import { CreateDialog, ConfirmDeleteDialog, EditDialog } from './components/form-dialogs.js'
import { SettingsDialog } from './components/settings-dialog.js'
import { UploadDialog } from './components/upload-dialog.js'
import { dictionaryFor, format, type Translate } from './hooks.js'
import { SkillManagerPanel, type DialogState } from './panel.js'
import { CSS } from './styles.js'

/** Props for the page. */
export interface SkillManagerPageProps {
  readonly api: Api
  readonly locale: string
}

/** Render the panel surface and its dialogs. */
export function SkillManagerPage({ api, locale }: SkillManagerPageProps): ReactNode {
  const [dialog, setDialog] = useState<DialogState | undefined>(undefined)
  const [payload, setPayload] = useState<ListPayload | undefined>(undefined)
  const [revision, setRevision] = useState(0)
  const [settings, setSettings] = useState<Settings | undefined>(undefined)

  const tt: Translate = useMemo(() => {
    const dictionary = dictionaryFor(locale)
    return (key, values) => format(key, values, dictionary)
  }, [locale])

  /** Bump the revision, which tells the panel to refetch. */
  const refresh = useCallback((): void => setRevision((current) => current + 1), [])
  const close = useCallback((): void => setDialog(undefined), [])

  /** Finish a dialog: close it, then refetch so the list matches disk. */
  const done = useCallback((): void => {
    setDialog(undefined)
    refresh()
  }, [refresh])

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

  const workspace = payload?.workspace

  return (
    <div className="dsm-view">
      <style>{CSS}</style>

      <SkillManagerPanel
        api={api}
        locale={locale}
        revision={revision}
        onOpenDialog={setDialog}
        onPayload={setPayload}
        noticeEnabled={settings === undefined ? true : settings.notices.workspaceDisable}
        onSilenceNotice={() => saveSettings({ notices: { workspaceDisable: false } })}
        previewLayering={settings?.preview.layering ?? DEFAULT_SETTINGS.preview.layering}
        onRestore={(root, restore) => {
          void api
            .restore(root, restore)
            .then(() => refresh())
            .catch(() => refresh())
        }}
      />

      {dialog === undefined ? null : dialog.kind === 'settings' ? (
        <SettingsDialog api={api} tt={tt} onClose={close} onSaved={setSettings} />
      ) : dialog.kind === 'upload' ? (
        <UploadDialog api={api} tt={tt} payload={payload} settings={settings} onClose={close} onInstalled={refresh} />
      ) : dialog.kind === 'edit' ? (
        <EditDialog api={api} tt={tt} row={dialog.row} workspace={workspace} onClose={close} onSaved={done} />
      ) : dialog.kind === 'duplicate' ? (
        <CreateDialog api={api} tt={tt} draft={dialog.row} workspace={workspace} onClose={close} onCreated={done} />
      ) : (
        <ConfirmDeleteDialog
          api={api}
          tt={tt}
          row={dialog.row}
          workspace={workspace}
          onClose={close}
          onDeleted={done}
        />
      )}
    </div>
  )
}
