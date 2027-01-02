/**
 * The settings dialog.
 *
 * It renders from a settings value, so the presentational form can be tested
 * without a network call; the dialog around it owns loading, optimistic
 * saving and the error banner.
 *
 * The form is built from sections. Today there is one (the starting workspace);
 * later phases append the notice, retention, install and cleanup sections to the
 * same list, which keeps this file free of layout churn.
 *
 * @module dsh-plugin-manager/client/components/settings-dialog
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  INSTALL_HOMES,
  INSTALL_MODES,
  PREVIEW_LAYERINGS,
  RETENTION_DAYS_MAX,
  RETENTION_DAYS_MIN,
  RETENTION_PRESETS,
  WORKSPACE_RULES,
  installDefaultFor,
  mergeSettings,
  type InstallDefault,
  type InstallDefaultPatch,
  type InstallHome,
  type InstallMode,
  type ModuleId,
  type PreviewLayering,
  type Settings,
  type SettingsPatch,
  type WorkspaceRule,
} from '../../shared/settings.js'
import {
  AGENT_CATALOG_PROMPT_DEFAULT,
  AGENT_CATALOG_PROMPT_PLACEHOLDER,
  AGENT_DELEGATION_PROMPT_DEFAULT,
  AGENT_PROMPT_MAX_CHARS,
} from '../../shared/agent-prompts.js'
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

/** Which install target a set of defaults belongs to. */
type InstallTarget = 'global' | 'workspace'

/** Every install target, in display order. */
const INSTALL_TARGETS: readonly InstallTarget[] = ['global', 'workspace']

/** The heading copy for one install target. */
const INSTALL_TARGET_COPY: Readonly<Record<InstallTarget, MessageKey>> = {
  global: 'settings.install.global',
  workspace: 'settings.install.workspace',
}

/** The button copy for one home directory. */
const INSTALL_HOME_COPY: Readonly<Record<InstallHome, MessageKey>> = {
  dsh: 'settings.install.dsh',
  agents: 'settings.install.agents',
}

/**
 * The button copy and the explainer for one install mode.
 *
 * The hint lives in the same table as the label on purpose: a mode cannot be
 * added without also carrying the sentence that says what it does to the files.
 */
const INSTALL_MODE_COPY: Readonly<Record<InstallMode, { readonly label: MessageKey; readonly hint: MessageKey }>> = {
  copy: { label: 'settings.install.copy', hint: 'settings.install.copyHint' },
  link: { label: 'settings.install.link', hint: 'settings.install.linkHint' },
}

/**
 * The button copy and the explainer for one preview layering.
 *
 * Paired for the same reason as the install modes: a layering cannot be added
 * without the sentence that says what it does to the list behind it.
 */
const PREVIEW_LAYERING_COPY: Readonly<Record<PreviewLayering, { readonly label: MessageKey; readonly hint: MessageKey }>> = {
  squeeze: { label: 'detail.layering.squeeze', hint: 'detail.layering.squeezeHint' },
  overlay: { label: 'detail.layering.overlay', hint: 'detail.layering.overlayHint' },
}

/**
 * A one-target install patch.
 *
 * The branches are spelled out instead of using a computed key so the object
 * stays a literal `global` / `workspace` pair: a computed key widens to an index
 * signature and would quietly stop being checked against `SettingsPatch`.
 */
function installPatch(target: InstallTarget, next: InstallDefaultPatch): SettingsPatch {
  return target === 'global' ? { install: { global: next } } : { install: { workspace: next } }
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
  /** Open the full module-management page (optional). */
  readonly onManageModules?: (() => void) | undefined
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

/** Props for {@link InstallDefaultFields}. */
interface InstallDefaultFieldsProps {
  readonly target: InstallTarget
  readonly current: InstallDefault
  readonly busy: boolean
  readonly tt: Translate
  readonly onChange: (patch: SettingsPatch) => void
}

/**
 * The default home and the default mode of one install target.
 *
 * Both targets are drawn by the same function because they differ only in which
 * slot they write to. Rendering them identically and adjacently is what makes
 * the difference between a global and a workspace default legible, while the
 * per-target aria-labels keep the two visually equal control groups apart for a
 * screen reader.
 */
function InstallDefaultFields({ target, current, busy, tt, onChange }: InstallDefaultFieldsProps): ReactNode {
  const title = tt(INSTALL_TARGET_COPY[target])

  return (
    <div className="dsm-field">
      <span className="dsm-label">{title}</span>
      <div className="dsm-field">
        <span className="dsm-label">{tt('settings.install.home')}</span>
        <div className="dsm-tabs" role="group" aria-label={`${title} · ${tt('settings.install.home')}`}>
          {INSTALL_HOMES.map((home) => (
            <button
              key={home}
              type="button"
              className="dsm-tabBtn"
              data-active={current.home === home ? 'true' : undefined}
              aria-pressed={current.home === home}
              disabled={busy}
              onClick={() => onChange(installPatch(target, { home }))}
            >
              {tt(INSTALL_HOME_COPY[home])}
            </button>
          ))}
        </div>
      </div>
      <div className="dsm-field">
        <span className="dsm-label">{tt('settings.install.mode')}</span>
        <div className="dsm-tabs" role="group" aria-label={`${title} · ${tt('settings.install.mode')}`}>
          {INSTALL_MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              className="dsm-tabBtn"
              data-active={current.mode === mode ? 'true' : undefined}
              aria-pressed={current.mode === mode}
              disabled={busy}
              onClick={() => onChange(installPatch(target, { mode }))}
            >
              {tt(INSTALL_MODE_COPY[mode].label)}
            </button>
          ))}
        </div>
      </div>
      <p className="dsm-hint">{tt(INSTALL_MODE_COPY[current.mode].hint)}</p>
    </div>
  )
}

/** Props for {@link PromptField}. */
interface PromptFieldProps {
  readonly label: string
  readonly hint: string
  readonly value: string
  readonly defaultValue: string
  readonly busy: boolean
  readonly tt: Translate
  readonly validate: (draft: string) => string | undefined
  readonly onChange: (value: string) => void
}

/**
 * One editable prompt template with a restore-default action.
 *
 * The draft is local so typing does not issue a write per keystroke; it
 * commits on blur after passing the same rules the settings route enforces,
 * and an invalid draft stays in the box with an inline reason instead of
 * being silently discarded. The parent's optimistic save replaces the stored
 * value, and the effect below then re-syncs the draft — including after a
 * restore-default write.
 */
function PromptField(props: PromptFieldProps): ReactNode {
  const { label, hint, value, defaultValue, busy, tt, validate, onChange } = props
  const [draft, setDraft] = useState(value)
  const [localError, setLocalError] = useState<string | undefined>(undefined)

  useEffect(() => {
    setDraft(value)
    setLocalError(undefined)
  }, [value])

  const commit = (): void => {
    if (draft === value) {
      setLocalError(undefined)
      return
    }
    const reason = validate(draft)
    if (reason !== undefined) {
      setLocalError(reason)
      return
    }
    setLocalError(undefined)
    onChange(draft)
  }

  return (
    <div className="dsm-field">
      <div className="dsm-promptHead">
        <span className="dsm-label">{label}</span>
        <span className="dsm-spacer" />
        <button
          type="button"
          className="dsm-btn dsm-btnSm"
          title={tt('settings.agents.resetHint')}
          disabled={busy || value === defaultValue}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onChange(defaultValue)}
        >
          {tt('settings.agents.reset')}
        </button>
      </div>
      <textarea
        className="dsm-textarea dsm-promptArea"
        rows={6}
        aria-label={label}
        value={draft}
        disabled={busy}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
      />
      <span className="dsm-hint">{hint}</span>
      {localError === undefined ? null : (
        <span className="dsm-hintError" role="alert">{localError}</span>
      )}
    </div>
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
  const moduleTitle = (id: ModuleId): MessageKey =>
    id === 'mcp'
      ? 'modules.mcp'
      : id === 'agents'
        ? 'modules.agents'
        : id === 'rules'
          ? 'modules.rules'
          : 'modules.skills'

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
        <h4 className="dsm-settingsTitle">{tt('modules.section')}</h4>
        <p className="dsm-hint">{tt('modules.hint')}</p>
        {(['mcp', 'agents', 'skills', 'rules'] as const).map((id) => {
          const on = settings.modules?.[id] !== false
          return (
            <div key={id} className="dsm-moduleRow">
              <span className="dsm-label">{tt(moduleTitle(id))}</span>
              <span className="dsm-spacer" />
              <button
                type="button"
                className="dsm-tabBtn"
                data-active={on ? 'true' : undefined}
                aria-pressed={on}
                disabled={busy}
                onClick={() => props.onChange({ modules: { [id]: true } })}
              >
                {tt('modules.enabled')}
              </button>
              <button
                type="button"
                className="dsm-tabBtn"
                data-active={on ? undefined : 'true'}
                aria-pressed={!on}
                disabled={busy}
                onClick={() => props.onChange({ modules: { [id]: false } })}
              >
                {tt('modules.disabled')}
              </button>
            </div>
          )
        })}
        {props.onManageModules === undefined ? null : (
          <button type="button" className="dsm-btn dsm-btnSm" onClick={props.onManageModules}>
            {tt('modules.manage')}
          </button>
        )}
      </section>

      <section className="dsm-settingsSection" data-agent-settings="true">
        <h4 className="dsm-settingsTitle">{tt('settings.agents')}</h4>
        <p className="dsm-hint">{tt('settings.agents.hint')}</p>
        <div className="dsm-field">
          <span className="dsm-label">{tt('settings.agents.behavior')}</span>
          <ul className="dsm-noteList">
            <li>{tt('agents.intro')}</li>
            <li>{tt('agents.disclaimer.tools')}</li>
            <li>{tt('agents.disclaimer.notSystem')}</li>
            <li>{tt('agents.disclaimer.mcp')}</li>
          </ul>
        </div>
        <PromptField
          label={tt('settings.agents.catalogPrompt')}
          hint={tt('settings.agents.catalogPromptHint')}
          value={settings.agents.catalogPrompt}
          defaultValue={AGENT_CATALOG_PROMPT_DEFAULT}
          busy={busy}
          tt={tt}
          validate={(draft) => {
            if (draft.trim() === '') return tt('settings.agents.invalidEmpty')
            if (draft.length > AGENT_PROMPT_MAX_CHARS) {
              return tt('settings.agents.invalidTooLong', { max: AGENT_PROMPT_MAX_CHARS })
            }
            if (!draft.includes(AGENT_CATALOG_PROMPT_PLACEHOLDER)) {
              return tt('settings.agents.invalidPlaceholder')
            }
            return undefined
          }}
          onChange={(value) => props.onChange({ agents: { catalogPrompt: value } })}
        />
        <PromptField
          label={tt('settings.agents.delegationPrompt')}
          hint={tt('settings.agents.delegationPromptHint')}
          value={settings.agents.delegationPrompt}
          defaultValue={AGENT_DELEGATION_PROMPT_DEFAULT}
          busy={busy}
          tt={tt}
          validate={(draft) => {
            if (draft.trim() === '') return tt('settings.agents.invalidEmpty')
            if (draft.length > AGENT_PROMPT_MAX_CHARS) {
              return tt('settings.agents.invalidTooLong', { max: AGENT_PROMPT_MAX_CHARS })
            }
            return undefined
          }}
          onChange={(value) => props.onChange({ agents: { delegationPrompt: value } })}
        />
      </section>

      <section className="dsm-settingsSection">
        <h4 className="dsm-settingsTitle">{tt('settings.install')}</h4>
        <p className="dsm-hint">{tt('settings.installHint')}</p>
        {INSTALL_TARGETS.map((target) => (
          <InstallDefaultFields
            key={target}
            target={target}
            current={installDefaultFor(settings, target)}
            busy={busy}
            tt={tt}
            onChange={props.onChange}
          />
        ))}
      </section>

      <section className="dsm-settingsSection">
        <h4 className="dsm-settingsTitle">{tt('settings.preview')}</h4>
        <p className="dsm-hint">{tt('settings.previewHint')}</p>
        <div className="dsm-tabs" role="group" aria-label={tt('settings.preview')}>
          {PREVIEW_LAYERINGS.map((layering) => (
            <button
              key={layering}
              type="button"
              className="dsm-tabBtn"
              data-active={settings.preview.layering === layering ? 'true' : undefined}
              aria-pressed={settings.preview.layering === layering}
              disabled={busy}
              onClick={() => props.onChange({ preview: { layering } })}
            >
              {tt(PREVIEW_LAYERING_COPY[layering].label)}
            </button>
          ))}
        </div>
        <p className="dsm-hint">{tt(PREVIEW_LAYERING_COPY[settings.preview.layering].hint)}</p>
      </section>

      <section className="dsm-settingsSection">
        <h4 className="dsm-settingsTitle">{tt('settings.timing')}</h4>
        <p className="dsm-hint">{tt('settings.timing.live')}</p>
        <p className="dsm-hint">{tt('settings.timing.file')}</p>
      </section>

        {/* The MCP layer needs its own explanation: the official row owns the
            definition, while this plugin keeps a logical global switch and can
            keep a server mounted for the workspaces that enable it. Saying that
            once, where the two layers are already explained, is better than
            repeating it on every row. */}
      <section className="dsm-settingsSection">
        <h4 className="dsm-settingsTitle">{tt('mcp.timing.title')}</h4>
        <p className="dsm-hint">{tt('mcp.timing.live')}</p>
        <p className="dsm-hint">{tt('mcp.timing.scope')}</p>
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
