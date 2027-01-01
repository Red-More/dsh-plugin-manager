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

import {
  AGENT_CATALOG_PROMPT_DEFAULT,
  AGENT_CATALOG_PROMPT_PLACEHOLDER,
  AGENT_DELEGATION_PROMPT_DEFAULT,
  AGENT_PROMPT_MAX_CHARS,
} from './agent-prompts.js'

/** How a workspace is picked when the panel has no remembered one. */
export type WorkspaceRule = 'registry-first' | 'latest-session'

/** Every workspace rule, in display order. */
export const WORKSPACE_RULES: readonly WorkspaceRule[] = ['registry-first', 'latest-session']

/**
 * Which home directory a skill is installed into.
 *
 * The harness discovers skills from two home layouts, `~/.dsh/skills` and
 * `~/.agents/skills` (and their per-workspace twins), so an install has to name
 * which of the two it targets rather than assuming `.dsh`.
 */
export type InstallHome = 'dsh' | 'agents'

/** Every install home, in display order. */
export const INSTALL_HOMES: readonly InstallHome[] = ['dsh', 'agents']

/** How a bundle reaches its destination: written files, or a link to the source. */
export type InstallMode = 'copy' | 'link'

/** Every install mode, in display order. */
export const INSTALL_MODES: readonly InstallMode[] = ['copy', 'link']

/** The defaults one install target starts from. */
export interface InstallDefault {
  /** The home directory the bundle lands in. */
  readonly home: InstallHome
  /** Whether the files are copied or linked. */
  readonly mode: InstallMode
}

/**
 * Per-target install defaults.
 *
 * The two targets are deliberately configured separately: a global install is a
 * copy into `~/.dsh/skills` (it must survive the source folder being moved), and
 * a workspace install is a link into `<workspace>/.agents/skills` (the source is
 * the project's own skill folder, so edits should apply immediately).
 */
export interface InstallSettings {
  readonly global: InstallDefault
  readonly workspace: InstallDefault
}

/** A partial update of one target's defaults. */
export interface InstallDefaultPatch {
  readonly home?: InstallHome
  readonly mode?: InstallMode
}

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

/**
 * How the skill preview occupies the workspace.
 *
 * The preview never covers the shell's global header, so this only decides what
 * it does to the page it opens onto: `squeeze` shares the workspace with the
 * list, `overlay` floats above it and leaves the list at full width behind.
 */
export type PreviewLayering = 'squeeze' | 'overlay'

/** Every preview layering, in display order. */
export const PREVIEW_LAYERINGS: readonly PreviewLayering[] = ['squeeze', 'overlay']

/** The preview preferences. */
export interface PreviewSettings {
  readonly layering: PreviewLayering
}

/**
 * The two model-facing prompts the agents module injects.
 *
 * `catalogPrompt` frames the runtime context injected into the main session;
 * `delegationPrompt` is the first instruction injected into a child when a
 * role is delegated to. Both are editable and resettable from settings; an
 * empty or malformed document falls back to the built-in defaults field by
 * field, so a hand-edited settings file can never break injection.
 */
export interface AgentPromptSettings {
  readonly catalogPrompt: string
  readonly delegationPrompt: string
}

/** The stored preferences. */
export interface Settings {
  readonly workspaceRule: WorkspaceRule
  readonly notices: NoticeSettings
  readonly retention: RetentionSettings
  readonly install: InstallSettings
  readonly preview: PreviewSettings
  /** Per-module enable/disable switches: no plugin uninstall needed. */
  readonly modules: ModuleSettings
  /** Editable model-facing prompts for the agents module. */
  readonly agents: AgentPromptSettings
}

/**
 * The feature modules this plugin can switch off independently.
 *
 * Turning one off only hides that module's routes/UI in this plugin; its stored
 * configuration (MCP definitions, agent cards, skill overrides) is kept, so it
 * can be switched back on without losing work.
 */
export type ModuleId = 'mcp' | 'agents' | 'skills' | 'rules'

/** Every module, in display order. */
export const MODULE_IDS: readonly ModuleId[] = ['mcp', 'agents', 'skills', 'rules']

/** Per-module switches. */
export interface ModuleSettings {
  readonly mcp: boolean
  readonly agents: boolean
  readonly skills: boolean
  readonly rules: boolean
}

/** True when a value names a known module. */
export function isModuleId(value: unknown): value is ModuleId {
  return typeof value === 'string' && (MODULE_IDS as readonly string[]).includes(value)
}

/** A partial update; omitted sections and fields keep their current value. */
export interface SettingsPatch {
  readonly workspaceRule?: WorkspaceRule
  readonly notices?: Partial<NoticeSettings>
  readonly retention?: Partial<RetentionSettings>
  readonly install?: {
    readonly global?: InstallDefaultPatch
    readonly workspace?: InstallDefaultPatch
  }
  readonly preview?: Partial<PreviewSettings>
  readonly modules?: Partial<ModuleSettings>
  readonly agents?: Partial<AgentPromptSettings>
}

/** Version of the durable `settings.json` document. */
export const SETTINGS_VERSION = 4

/** Retention bounds. A day is the smallest meaningful unit. */
export const RETENTION_DAYS_MIN = 1
export const RETENTION_DAYS_MAX = 365

/** The durations the settings UI offers as one-click choices. */
export const RETENTION_PRESETS: readonly number[] = [7, 30, 60]

/** The window a fresh profile gets: the shortest preset (O2). */
export const DEFAULT_RETENTION_DAYS = RETENTION_PRESETS[0] ?? 7

/**
 * What a fresh profile gets.
 *
 * The retention default is the shortest allowed window (O2): a removed
 * workspace's configuration is kept for a week, never forever.
 */
export const DEFAULT_SETTINGS: Settings = {
  workspaceRule: 'registry-first',
  notices: { workspaceDisable: true },
  retention: { enabled: true, days: DEFAULT_RETENTION_DAYS },
  // A global install is a copy into `~/.dsh/skills`; a workspace install is a
  // link into `<workspace>/.agents/skills`.
  install: {
    global: { home: 'dsh', mode: 'copy' },
    workspace: { home: 'agents', mode: 'link' },
  },
  // Squeezing is the default because it keeps the list fully usable beside the
  // preview; an overlay is the deliberate choice for someone who wants the list
  // untouched and reads the preview as a temporary look.
  preview: { layering: 'squeeze' },
  // Every module starts enabled; a user can switch any one off in Settings
  // without uninstalling the whole plugin.
  modules: { mcp: true, agents: true, skills: true, rules: true },
  // The built-in prompts are the documented defaults; changing one in
  // settings never edits a card or the official system prompt.
  agents: {
    catalogPrompt: AGENT_CATALOG_PROMPT_DEFAULT,
    delegationPrompt: AGENT_DELEGATION_PROMPT_DEFAULT,
  },
}

/** True when a value names a known workspace rule. */
export function isWorkspaceRule(value: unknown): value is WorkspaceRule {
  return typeof value === 'string' && (WORKSPACE_RULES as readonly string[]).includes(value)
}

/** True when a value names a known install home. */
export function isInstallHome(value: unknown): value is InstallHome {
  return typeof value === 'string' && (INSTALL_HOMES as readonly string[]).includes(value)
}

/** True when a value names a known install mode. */
export function isInstallMode(value: unknown): value is InstallMode {
  return typeof value === 'string' && (INSTALL_MODES as readonly string[]).includes(value)
}

/** True when a value names a known preview layering. */
export function isPreviewLayering(value: unknown): value is PreviewLayering {
  return typeof value === 'string' && (PREVIEW_LAYERINGS as readonly string[]).includes(value)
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

/** Repair one install target, field by field. */
function installDefaultOf(raw: unknown, fallback: InstallDefault): InstallDefault {
  const source = recordOf(raw)
  return {
    home: isInstallHome(source['home']) ? source['home'] : fallback.home,
    mode: isInstallMode(source['mode']) ? source['mode'] : fallback.mode,
  }
}

/**
 * Repair one prompt template.
 *
 * The load path never throws: a wrong type, an empty draft, an oversized
 * document or a catalog template that lost its list placeholder falls back to
 * the built-in default so injection keeps working.
 */
function promptOf(value: unknown, fallback: string, requiredToken?: string): string {
  if (typeof value !== 'string') return fallback
  if (value.trim() === '' || value.length > AGENT_PROMPT_MAX_CHARS) return fallback
  if (requiredToken !== undefined && !value.includes(requiredToken)) return fallback
  return value
}

/** Field-by-field repair used by the load path. */
export function sanitizeSettings(raw: unknown): Settings {
  const source = recordOf(raw)
  const notices = recordOf(source['notices'])
  const retention = recordOf(source['retention'])
  const install = recordOf(source['install'])
  const preview = recordOf(source['preview'])
  const modules = recordOf(source['modules'])
  const agents = recordOf(source['agents'])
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
    install: {
      global: installDefaultOf(install['global'], DEFAULT_SETTINGS.install.global),
      workspace: installDefaultOf(install['workspace'], DEFAULT_SETTINGS.install.workspace),
    },
    preview: {
      layering: isPreviewLayering(preview['layering'])
        ? preview['layering']
        : DEFAULT_SETTINGS.preview.layering,
    },
    modules: {
      mcp: typeof modules['mcp'] === 'boolean' ? modules['mcp'] : DEFAULT_SETTINGS.modules.mcp,
      agents: typeof modules['agents'] === 'boolean' ? modules['agents'] : DEFAULT_SETTINGS.modules.agents,
      skills: typeof modules['skills'] === 'boolean' ? modules['skills'] : DEFAULT_SETTINGS.modules.skills,
      rules: typeof modules['rules'] === 'boolean' ? modules['rules'] : DEFAULT_SETTINGS.modules.rules,
    },
    agents: {
      catalogPrompt: promptOf(
        agents['catalogPrompt'],
        DEFAULT_SETTINGS.agents.catalogPrompt,
        AGENT_CATALOG_PROMPT_PLACEHOLDER,
      ),
      delegationPrompt: promptOf(agents['delegationPrompt'], DEFAULT_SETTINGS.agents.delegationPrompt),
    },
  }
}

/** Apply a validated patch on top of a settings value. */
export function mergeSettings(base: Settings, patch: SettingsPatch): Settings {
  return {
    workspaceRule: patch.workspaceRule ?? base.workspaceRule,
    notices: { ...base.notices, ...patch.notices },
    retention: { ...base.retention, ...patch.retention },
    install: {
      global: { ...base.install.global, ...patch.install?.global },
      workspace: { ...base.install.workspace, ...patch.install?.workspace },
    },
    preview: { ...base.preview, ...patch.preview },
    modules: { ...base.modules, ...patch.modules },
    agents: { ...base.agents, ...patch.agents },
  }
}

/** The install defaults for one target. */
export function installDefaultFor(settings: Settings, target: 'global' | 'workspace'): InstallDefault {
  return settings.install[target]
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
    install?: {
      global?: InstallDefaultPatch
      workspace?: InstallDefaultPatch
    }
    preview?: { layering?: PreviewLayering }
    modules?: Partial<ModuleSettings>
    agents?: { catalogPrompt?: string; delegationPrompt?: string }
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

  if (source['install'] !== undefined) {
    if (typeof source['install'] !== 'object' || source['install'] === null || Array.isArray(source['install'])) {
      return { ok: false, error: 'install must be an object' }
    }
    const install = recordOf(source['install'])
    const parsed: { global?: InstallDefaultPatch; workspace?: InstallDefaultPatch } = {}
    for (const target of ['global', 'workspace'] as const) {
      if (install[target] === undefined) continue
      const entry = recordOf(install[target])
      const next: { home?: InstallHome; mode?: InstallMode } = {}
      if (entry['home'] !== undefined) {
        if (!isInstallHome(entry['home'])) {
          return { ok: false, error: `install.${target}.home must be one of ${INSTALL_HOMES.join(', ')}` }
        }
        next.home = entry['home']
      }
      if (entry['mode'] !== undefined) {
        if (!isInstallMode(entry['mode'])) {
          return { ok: false, error: `install.${target}.mode must be one of ${INSTALL_MODES.join(', ')}` }
        }
        next.mode = entry['mode']
      }
      if (next.home !== undefined || next.mode !== undefined) parsed[target] = next
    }
    if (parsed.global !== undefined || parsed.workspace !== undefined) patch.install = parsed
  }

  if (source['preview'] !== undefined) {
    const preview = recordOf(source['preview'])
    if (preview['layering'] !== undefined) {
      if (!isPreviewLayering(preview['layering'])) {
        return { ok: false, error: `preview.layering must be one of ${PREVIEW_LAYERINGS.join(', ')}` }
      }
      patch.preview = { layering: preview['layering'] }
    }
  }

  if (source['modules'] !== undefined) {
    const modules = source['modules']
    if (typeof modules !== 'object' || modules === null || Array.isArray(modules)) {
      return { ok: false, error: 'modules must be an object' }
    }
    const parsed: Partial<Record<ModuleId, boolean>> = {}
    for (const id of MODULE_IDS) {
      const value = (modules as Record<string, unknown>)[id]
      if (value === undefined) continue
      if (typeof value !== 'boolean') {
        return { ok: false, error: `modules.${id} must be a boolean` }
      }
      parsed[id] = value
    }
    if (Object.keys(parsed).length > 0) patch.modules = parsed
  }

  if (source['agents'] !== undefined) {
    const agents = source['agents']
    if (typeof agents !== 'object' || agents === null || Array.isArray(agents)) {
      return { ok: false, error: 'agents must be an object' }
    }
    const entry = agents as Record<string, unknown>
    const parsed: { catalogPrompt?: string; delegationPrompt?: string } = {}
    for (const field of ['catalogPrompt', 'delegationPrompt'] as const) {
      if (entry[field] === undefined) continue
      const value = entry[field]
      if (typeof value !== 'string' || value.trim() === '') {
        return { ok: false, error: `agents.${field} must be a non-empty string` }
      }
      if (value.length > AGENT_PROMPT_MAX_CHARS) {
        return { ok: false, error: `agents.${field} must be at most ${AGENT_PROMPT_MAX_CHARS} characters` }
      }
      if (field === 'catalogPrompt' && !value.includes(AGENT_CATALOG_PROMPT_PLACEHOLDER)) {
        return {
          ok: false,
          error: `agents.catalogPrompt must include ${AGENT_CATALOG_PROMPT_PLACEHOLDER}`,
        }
      }
      parsed[field] = value
    }
    if (Object.keys(parsed).length > 0) patch.agents = parsed
  }

  return { ok: true, patch }
}
