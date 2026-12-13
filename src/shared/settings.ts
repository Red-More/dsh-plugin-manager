/**
 * Preferences the host and the browser share.
 *
 * These settings are deliberately few and flat: each one is a policy the host
 * must be able to apply while the panel is closed, so they live in
 * `settings.json` next to the override store rather than in `localStorage`.
 *
 * Validation has two modes on purpose:
 * - `sanitizeSettings` (load path) repairs a damaged document field by field and
 *   never fails, because a broken file must not take the panel down;
 * - `parseSettingsPatch` (write path) is strict and reports the first unusable
 *   field, because a client that sends nonsense should be told so.
 *
 * @module dsh-plugin-manager/shared/settings
 */

/** How a workspace is picked when the panel has no remembered one. */
export type WorkspaceRule = 'registry-first' | 'latest-session'

/** Every workspace rule, in display order. */
export const WORKSPACE_RULES: readonly WorkspaceRule[] = ['registry-first', 'latest-session']

/** The workspace-disable explainer preference. */
export interface NoticeSettings {
  /** Whether the "workspace disable also closes /name" notice is shown. */
  readonly workspaceDisable: boolean
}

/**
 * How long a removed workspace's overrides are kept.
 *
 * Permanent retention is deliberately unavailable: a configuration nobody
 * restores would otherwise sit on disk forever.
 */
export interface RetentionSettings {
  readonly enabled: boolean
  /** Days to keep, within `RETENTION_DAYS_MIN`..`RETENTION_DAYS_MAX`. */
  readonly days: number
}

/** Cleanup behaviour the host applies while loading the override document. */
export interface CleanupSettings {
  readonly dedupeOnLoad: boolean
}

/** The stored preferences. */
export interface Settings {
  readonly workspaceRule: WorkspaceRule
  readonly notices: NoticeSettings
  readonly retention: RetentionSettings
  readonly cleanup: CleanupSettings
}

/** A partial update; omitted sections and fields keep their current value. */
export interface SettingsPatch {
  readonly workspaceRule?: WorkspaceRule
  readonly notices?: Partial<NoticeSettings>
  readonly retention?: Partial<RetentionSettings>
  readonly cleanup?: Partial<CleanupSettings>
}

/** Version of the durable `settings.json` document. */
export const SETTINGS_VERSION = 1

/** Retention bounds. A day is the smallest meaningful unit. */
export const RETENTION_DAYS_MIN = 1
export const RETENTION_DAYS_MAX = 365

/** The durations the settings UI offers as one-click choices. */
export const RETENTION_PRESETS: readonly number[] = [7, 30, 60]

/**
 * What a fresh profile gets.
 *
 * The retention default is the shortest allowed window (O2): a removed
 * workspace's configuration is kept for a week, never forever.
 */
export const DEFAULT_SETTINGS: Settings = {
  workspaceRule: 'registry-first',
  notices: { workspaceDisable: true },
  retention: { enabled: true, days: RETENTION_DAYS_MIN },
  cleanup: { dedupeOnLoad: true },
}

/** True when a value names a known workspace rule. */
export function isWorkspaceRule(value: unknown): value is WorkspaceRule {
  return typeof value === 'string' && (WORKSPACE_RULES as readonly string[]).includes(value)
}

/** Read an object-shaped value, or an empty record. */
function recordOf(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

/** A whole number of days inside the allowed window, or undefined. */
function daysOf(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value)) return undefined
  if (value < RETENTION_DAYS_MIN || value > RETENTION_DAYS_MAX) return undefined
  return value
}

/** Field-by-field repair used by the load path. */
export function sanitizeSettings(raw: unknown): Settings {
  const source = recordOf(raw)
  const notices = recordOf(source['notices'])
  const retention = recordOf(source['retention'])
  const cleanup = recordOf(source['cleanup'])
  const days = daysOf(retention['days'])

  return {
    workspaceRule: isWorkspaceRule(source['workspaceRule'])
      ? source['workspaceRule']
      : DEFAULT_SETTINGS.workspaceRule,
    notices: {
      workspaceDisable:
        typeof notices['workspaceDisable'] === 'boolean'
          ? notices['workspaceDisable']
          : DEFAULT_SETTINGS.notices.workspaceDisable,
    },
    retention: {
      enabled:
        typeof retention['enabled'] === 'boolean'
          ? retention['enabled']
          : DEFAULT_SETTINGS.retention.enabled,
      days: days ?? DEFAULT_SETTINGS.retention.days,
    },
    cleanup: {
      dedupeOnLoad:
        typeof cleanup['dedupeOnLoad'] === 'boolean'
          ? cleanup['dedupeOnLoad']
          : DEFAULT_SETTINGS.cleanup.dedupeOnLoad,
    },
  }
}

/** Apply a validated patch on top of a settings value. */
export function mergeSettings(base: Settings, patch: SettingsPatch): Settings {
  return {
    workspaceRule: patch.workspaceRule ?? base.workspaceRule,
    notices: { ...base.notices, ...patch.notices },
    retention: { ...base.retention, ...patch.retention },
    cleanup: { ...base.cleanup, ...patch.cleanup },
  }
}

/** The outcome of parsing a POST body. */
export type SettingsPatchResult =
  | { readonly ok: true; readonly patch: SettingsPatch }
  | { readonly ok: false; readonly error: string }

/**
 * Validate a patch from a client.
 *
 * Unknown keys are ignored so a newer client cannot break an older host; known
 * keys must be usable, and the first offender aborts the whole write.
 *
 * @param raw - the parsed JSON body.
 * @returns the patch, or the reason it was refused.
 */
export function parseSettingsPatch(raw: unknown): SettingsPatchResult {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'expected a settings object' }
  }
  const source = raw as Record<string, unknown>
  const patch: {
    workspaceRule?: WorkspaceRule
    notices?: { workspaceDisable?: boolean }
    retention?: { enabled?: boolean; days?: number }
    cleanup?: { dedupeOnLoad?: boolean }
  } = {}

  if (source['workspaceRule'] !== undefined) {
    if (!isWorkspaceRule(source['workspaceRule'])) {
      return { ok: false, error: `workspaceRule must be one of ${WORKSPACE_RULES.join(', ')}` }
    }
    patch.workspaceRule = source['workspaceRule']
  }

  if (source['notices'] !== undefined) {
    const notices = recordOf(source['notices'])
    if (notices['workspaceDisable'] !== undefined) {
      if (typeof notices['workspaceDisable'] !== 'boolean') {
        return { ok: false, error: 'notices.workspaceDisable must be a boolean' }
      }
      patch.notices = { workspaceDisable: notices['workspaceDisable'] }
    }
  }

  if (source['retention'] !== undefined) {
    const retention = recordOf(source['retention'])
    if (retention['enabled'] !== undefined) {
      if (typeof retention['enabled'] !== 'boolean') {
        return { ok: false, error: 'retention.enabled must be a boolean' }
      }
      patch.retention = { enabled: retention['enabled'] }
    }
    if (retention['days'] !== undefined) {
      const days = daysOf(retention['days'])
      if (days === undefined) {
        return {
          ok: false,
          error: `retention.days must be a whole number between ${RETENTION_DAYS_MIN} and ${RETENTION_DAYS_MAX}`,
        }
      }
      patch.retention = { ...(patch.retention ?? {}), days }
    }
  }

  if (source['cleanup'] !== undefined) {
    const cleanup = recordOf(source['cleanup'])
    if (cleanup['dedupeOnLoad'] !== undefined) {
      if (typeof cleanup['dedupeOnLoad'] !== 'boolean') {
        return { ok: false, error: 'cleanup.dedupeOnLoad must be a boolean' }
      }
      patch.cleanup = { dedupeOnLoad: cleanup['dedupeOnLoad'] }
    }
  }

  return { ok: true, patch }
}
