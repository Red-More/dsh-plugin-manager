/**
 * The settings dialog.
 *
 * It renders from a settings value, so the presentational form can be tested
 * without a network call; the dialog around it owns loading, optimistic
 * saving and the error banner.
 *
 * The form is built from sections. Today there is one (the starting workspace);
 * later phases append the notice, retention and cleanup sections to the same
 * list, which keeps this file free of layout churn.
 *
 * @module dsh-plugin-manager/client/components/settings-dialog
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  RETENTION_DAYS_MAX,
  RETENTION_DAYS_MIN,
  RETENTION_PRESETS,
  WORKSPACE_RULES,
  mergeSettings,
  type Settings,
  type SettingsPatch,
  type WorkspaceRule,
} from '../../shared/settings.js'
import type { Api } from '../api.js'
import type { MessageKey } from '../i18n.js'
import type { Translate } from '../hooks.js'
import { Dialog } from './dialog.js'
import { CleanupPanel } from './cleanup-panel.js'

/** The copy for one workspace rule. */
const RULE_COPY: Readonly<Record<WorkspaceRule, { readonly label: MessageKey; readonly hint: MessageKey }>> = {
  'registry-first': { label: 'settings.rule.registryFirst', hint: 'settings.rule.registryFirstHint' },
  'latest-session': { label: 'settings.rule.latestSession', hint: 'settings.rule.latestSessionHint' },
}

/** Props for {@link SettingsForm}. */
export interface SettingsFormProps {
  readonly settings: Settings
  readonly busy: boolean
  readonly error: string | undefined
  readonly tt: Translate
  readonly onChange: (patch: SettingsPatch) => void
  /** The cleanup section, rendered before the storage hint. */
  readonly cleanup?: ReactNode
}

/** Props for the retention-days field. */
interface RetentionDaysProps {
  readonly days: number
  readonly busy: boolean
  readonly tt: Translate
  readonly onChange: (days: number) => void
}

/**
 * A number field that commits on blur or Enter.
 *
 * Typing must not save on every keystroke: `1` is a valid window while `12` is
 * being typed, and a half-typed value should never reach the host. An invalid
 * entry snaps back to the stored value instead of being rejected by the route.
 */
function RetentionDays({ days, busy, tt, onChange }: RetentionDaysProps): ReactNode {
  const [draft, setDraft] = useState(() => String(days))
  useEffect(() => setDraft(String(days)), [days])

  const commit = (): void => {
    const parsed = Number.parseInt(draft, 10)
    if (!Number.isInteger(parsed) || parsed < RETENTION_DAYS_MIN || parsed > RETENTION_DAYS_MAX) {
      setDraft(String(days))
      return
    }
    if (parsed !== days) onChange(parsed)
  }

  return (
    <input
      className="dsm-input dsm-days"
      type="number"
      min={RETENTION_DAYS_MIN}
      max={RETENTION_DAYS_MAX}
      value={draft}
      disabled={busy}
      aria-label={tt('settings.retention.days')}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
    />
  )
}

/**
 * Render the settings fields, without any transport.
 *
 * @param props - the current value and the patch callback.
 */
export function SettingsForm(props: SettingsFormProps): ReactNode {
  const { settings, busy, error, tt } = props
  const copy = RULE_COPY[settings.workspaceRule]

  return (
    <>
      {error === undefined ? null : (
        <div className="dsm-banner" data-tone="error">
          {error}
        </div>
      )}

      <section className="dsm-settingsSection">
        <h4 className="dsm-settingsTitle">{tt('settings.workspaceRule')}</h4>
        <p className="dsm-hint">{tt('settings.workspaceRuleHint')}</p>
        <div className="dsm-tabs" role="group" aria-label={tt('settings.workspaceRule')}>
          {WORKSPACE_RULES.map((rule) => (
            <button
              key={rule}
              type="button"
              className="dsm-tabBtn"
              data-active={settings.workspaceRule === rule ? 'true' : undefined}
              aria-pressed={settings.workspaceRule === rule}
              disabled={busy}
              onClick={() => props.onChange({ workspaceRule: rule })}
            >
              {tt(RULE_COPY[rule].label)}
            </button>
          ))}
        </div>
        <p className="dsm-hint">{tt(copy.hint)}</p>
      </section>

      <section className="dsm-settingsSection">
        <h4 className="dsm-settingsTitle">{tt('settings.notices')}</h4>
        <ul className="dsm-noteList">
          <li>{tt('notice.disable.global')}</li>
          <li>{tt('notice.disable.workspace')}</li>
        </ul>
        <p className="dsm-hint">{tt('notice.disable.hint')}</p>
        <div className="dsm-tabs" role="group" aria-label={tt('settings.notices')}>
          <button
            type="button"
            className="dsm-tabBtn"
            data-active={settings.notices.workspaceDisable ? 'true' : undefined}
            aria-pressed={settings.notices.workspaceDisable}
            disabled={busy}
            onClick={() => props.onChange({ notices: { workspaceDisable: true } })}
          >
            {tt('settings.notices.on')}
          </button>
          <button
            type="button"
            className="dsm-tabBtn"
            data-active={settings.notices.workspaceDisable ? undefined : 'true'}
            aria-pressed={!settings.notices.workspaceDisable}
            disabled={busy}
            onClick={() => props.onChange({ notices: { workspaceDisable: false } })}
          >
            {tt('settings.notices.off')}
          </button>
        </div>
        <p className="dsm-hint">{tt('settings.notices.hint')}</p>
      </section>

      <section className="dsm-settingsSection">
        <h4 className="dsm-settingsTitle">{tt('settings.retention')}</h4>
        <p className="dsm-hint">{tt('settings.retentionHint')}</p>
        <div className="dsm-tabs" role="group" aria-label={tt('settings.retention')}>
          <button
            type="button"
            className="dsm-tabBtn"
            data-active={settings.retention.enabled ? 'true' : undefined}
            aria-pressed={settings.retention.enabled}
            disabled={busy}
            onClick={() => props.onChange({ retention: { enabled: true } })}
          >
            {tt('settings.retention.keep')}
          </button>
          <button
            type="button"
            className="dsm-tabBtn"
            data-active={settings.retention.enabled ? undefined : 'true'}
            aria-pressed={!settings.retention.enabled}
            disabled={busy}
            onClick={() => props.onChange({ retention: { enabled: false } })}
          >
            {tt('settings.retention.drop')}
          </button>
        </div>
        {settings.retention.enabled ? (
          <div className="dsm-field">
            <span className="dsm-label">{tt('settings.retention.days')}</span>
            <div className="dsm-chipGroup">
              {RETENTION_PRESETS.map((days) => (
                <button
                  key={days}
                  type="button"
                  className="dsm-chip"
                  data-active={settings.retention.days === days ? 'true' : undefined}
                  disabled={busy}
                  onClick={() => props.onChange({ retention: { enabled: true, days } })}
                >
                  {tt('settings.retention.preset', { days })}
                </button>
              ))}
              <RetentionDays
                days={settings.retention.days}
                busy={busy}
                tt={tt}
                onChange={(days) => props.onChange({ retention: { enabled: true, days } })}
              />
              <span className="dsm-hint">{tt('settings.retention.custom')}</span>
            </div>
          </div>
        ) : (
          <p className="dsm-hint">{tt('settings.retention.dropHint')}</p>
        )}
        <p className="dsm-hint">{tt('settings.retention.forever')}</p>
      </section>

      {props.cleanup}

      <section className="dsm-settingsSection">
        <h4 className="dsm-settingsTitle">{tt('settings.timing')}</h4>
        <p className="dsm-hint">{tt('settings.timing.live')}</p>
        <p className="dsm-hint">{tt('settings.timing.file')}</p>
      </section>

      <p className="dsm-hint">{tt('settings.storageHint')}</p>
    </>
  )
}

/** Props for {@link SettingsDialog}. */
export interface SettingsDialogProps {
  readonly api: Api
  readonly tt: Translate
  readonly onClose: () => void
  /** Reports the stored value, so the page can mirror it for other components. */
  readonly onSaved?: (settings: Settings) => void
}

/**
 * Load, edit and save preferences.
 *
 * A change is applied optimistically so the control reacts immediately, then
 * replaced by the host's answer; a refused write rolls the value back and shows
 * the reason.
 *
 * @param props - the API client, the translator and the close handler.
 */
export function SettingsDialog({ api, tt, onClose, onSaved }: SettingsDialogProps): ReactNode {
  const [settings, setSettings] = useState<Settings | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const generation = useRef(0)

  useEffect(() => {
    const mine = generation.current + 1
    generation.current = mine
    api
      .settings()
      .then((next) => {
        if (generation.current !== mine) return
        setSettings(next)
        onSaved?.(next)
      })
      .catch((caught: unknown) => {
        if (generation.current !== mine) return
        setError(tt('settings.loadFailed', { error: caught instanceof Error ? caught.message : String(caught) }))
      })
    return () => {
      generation.current += 1
    }
  }, [api, tt, onSaved])

  const change = useCallback(
    (patch: SettingsPatch): void => {
      if (settings === undefined) return
      const previous = settings
      setSettings(mergeSettings(settings, patch))
      setBusy(true)
      setError(undefined)
      api
        .saveSettings(patch)
        .then((saved) => {
          setSettings(saved)
          onSaved?.(saved)
        })
        .catch((caught: unknown) => {
          setSettings(previous)
          setError(tt('settings.saveFailed', { error: caught instanceof Error ? caught.message : String(caught) }))
        })
        .finally(() => setBusy(false))
    },
    [api, settings, tt, onSaved],
  )

  const footer = (
    <button type="button" className="dsm-btn" onClick={onClose}>
      {tt('common.close')}
    </button>
  )

  return (
    <Dialog title={tt('settings.title')} onClose={onClose} footer={footer}>
      {settings === undefined ? (
        error === undefined ? (
          <p className="dsm-hint">{tt('browse.loading')}</p>
        ) : (
          <div className="dsm-banner" data-tone="error">
            {error}
          </div>
        )
      ) : (
        <SettingsForm
          settings={settings}
          busy={busy}
          error={error}
          tt={tt}
          onChange={change}
          cleanup={<CleanupPanel api={api} tt={tt} />}
        />
      )}
    </Dialog>
  )
}
