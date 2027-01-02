/**
 * Types shared by the Host half, the browser half and the tests.
 *
 * This module is the single source of truth for the wire contract: any change
 * to a skill row, a catalog payload or a route body starts here, so the two
 * halves cannot drift apart silently.
 *
 * @module dsh-plugin-manager/shared/types
 */

/** Where a skill came from. Ordered by precedence in `SOURCE_RANK`. */
export type SkillSource =
  | 'workspace-dsh'
  | 'workspace-agents'
  | 'custom'
  | 'global-dsh'
  | 'global-agents'
  | 'builtin'
  | 'extension'

/** The four filter buckets the UI offers. */
export type SkillCategory = 'workspace' | 'global' | 'builtin' | 'extension'

/** Kebab-case skill identifier. */
export type SkillName = string

/** Precedence: a lower rank wins a duplicate name. */
export const SOURCE_RANK: Readonly<Record<SkillSource, number>> = {
  'workspace-dsh': 100,
  'workspace-agents': 200,
  'custom': 300,
  'global-dsh': 400,
  'global-agents': 500,
  builtin: 600,
  extension: 250,
}

/** Which bucket each source belongs to. */
export const SOURCE_CATEGORY: Readonly<Record<SkillSource, SkillCategory>> = {
  'workspace-dsh': 'workspace',
  'workspace-agents': 'workspace',
  custom: 'global',
  'global-dsh': 'global',
  'global-agents': 'global',
  builtin: 'builtin',
  extension: 'extension',
}

/**
 * True when a value names a known skill source.
 *
 * The override document stores the source of a row so a rebuild can put the row
 * back in its own group; an older document simply has no value.
 *
 * @param value - the raw value.
 * @returns whether it is a source name.
 */
export function isSkillSource(value: unknown): value is SkillSource {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(SOURCE_RANK, value)
}

/** A per-workspace enablement override. `default` means "no override". */
export type OverrideValue = 'default' | 'enabled' | 'disabled'

/** The two independent invocation switches the harness understands. */
export interface InvocationPolicy {
  readonly modelInvocable: boolean
  readonly userInvocable: boolean
}

/** One discovered skill, before enablement is layered on. */
export interface ScanRow {
  readonly name: SkillName
  readonly description: string
  readonly whenToUse: string | null
  /** Absolute path to the instruction file, or null for provider-backed skills. */
  readonly path: string | null
  /** Absolute bundle directory, or null for a flat file / provider-backed skill. */
  readonly dir: string | null
  readonly source: SkillSource
  readonly category: SkillCategory
  readonly rank: number
  /** The provider that owns the body. */
  readonly provider: string
  readonly hasFile: boolean
  /** The instruction path resolves through a symlink. */
  readonly linked: boolean
  readonly modelInvocable: boolean
  readonly userInvocable: boolean
  readonly workspaceRoot: string | null
  readonly workspaceName: string | null
  /** Source label of the row that wins this name, or null when this row wins. */
  readonly shadowedBy: string | null
  /** The root directory this row was scanned from, when it came from disk. */
  readonly root: string | null
}

/** Why a control is unavailable, as a translation key. */
export type DisabledReason = 'providerBacked' | 'noFile' | null

/** A scan row plus the two enablement layers, as the browser consumes it. */
export interface SkillRow extends ScanRow {
  /** The global layer: what the skill's own frontmatter says. */
  readonly globalModelInvocable: boolean
  readonly globalUserInvocable: boolean
  /** The workspace layer for the workspace being viewed. */
  readonly override: OverrideValue
  /** What the model actually gets in this workspace. */
  readonly effectiveEnabled: boolean
  /** The skill is user-only: excluded from the model catalog but loadable via `/name`. */
  readonly userOnly: boolean
  /** The instruction file can be rewritten (global toggle). */
  readonly fileWritable: boolean
  /** A workspace override can take effect (enabling needs a readable body). */
  readonly overrideWritable: boolean
  readonly reason: DisabledReason
  /**
   * The row exists only as a leftover workspace record: the skill it named has
   * no servable file any more. The only useful action is clearing the record.
   */
  readonly orphaned: boolean
}

/** One workspace the harness knows about. */
export interface WorkspaceEntry {
  readonly root: string
  readonly name: string
  readonly active: boolean
  /** The registered directory no longer exists on disk. */
  readonly missing: boolean
}

/** One source group in the catalog. */
export interface SkillGroup {
  readonly source: SkillSource
  readonly category: SkillCategory
  readonly rank: number
  readonly root: string | null
  readonly label: { readonly zh: string; readonly en: string }
  readonly skills: readonly SkillRow[]
}

/** Catalog counters shown in the header. */
export interface CatalogStats {
  readonly total: number
  readonly enabled: number
  readonly disabled: number
}

/** `GET /list` response. */
export interface ListPayload {
  /** False when some provider failed discovery in this observation. */
  readonly complete: boolean
  readonly workspace: string
  readonly workspaces: readonly WorkspaceEntry[]
  readonly stats: CatalogStats
  readonly groups: readonly SkillGroup[]
  readonly warnings: readonly string[]
  /**
   * The workspace's retired configuration, waiting for a restore decision.
   *
   * Present only when the workspace is registered again while its overrides are
   * still inside the retention window; the overrides are paused until the user
   * answers, so `groups` deliberately shows them as if no override existed.
   */
  readonly restorable: RestorableInfo | null
}

/** One retired workspace configuration that can still be brought back. */
export interface RestorableInfo {
  /** The workspace root the configuration belongs to. */
  readonly root: string
  /** Display title, when one was remembered. */
  readonly title: string | null
  /** When the workspace was removed and the retention window started. */
  readonly retiredAt: number
  /** When the configuration will be deleted. */
  readonly expiresAt: number
  /** Whole days left, rounded up; zero on the last day. */
  readonly remainingDays: number
  /** Whether this registration has already asked the user. */
  readonly prompted: boolean
}

/** The cleanup categories the settings dialog offers. */
export type CleanupKind = 'missing-roots' | 'stale-skills'

/** One root whose directory is gone, with how much configuration it holds. */
export interface MissingRoot {
  readonly root: string
  readonly records: number
}

/** One override whose skill file is gone. */
export interface StaleSkill {
  readonly root: string
  readonly name: string
  readonly path: string
}

/** One configuration inside its retention window. */
export interface RetiredRoot {
  readonly root: string
  readonly title: string | null
  /** Whole days left before it is deleted; zero on the last day. */
  readonly remainingDays: number
  /** How many skill overrides this configuration still holds. */
  readonly records: number
  /** The skill names it holds, so the list is readable without opening the file. */
  readonly names: readonly string[]
}

/** `GET /cleanup` response. */
export interface CleanupReport {
  readonly missingRoots: readonly MissingRoot[]
  readonly staleSkills: readonly StaleSkill[]
  readonly retired: readonly RetiredRoot[]
  /** Duplicate entries the last load collapsed, for transparency. */
  readonly collapsed: number
}

/** `POST /cleanup` response. */
export interface CleanupResult {
  readonly removed: number
}

/** One YAML front-matter key/value pair, in file order. */
export interface FrontmatterField {
  readonly key: string
  /** The value as text; a nested block keeps one `key: value` line per child. */
  readonly value: string
}

/** `GET /read` response. */
export interface ReadPayload {
  readonly name: SkillName
  readonly path: string
  readonly description: string
  readonly whenToUse: string | null
  readonly content: string
  /** Every key the file's YAML header declares, unknown keys included. */
  readonly frontmatter: readonly FrontmatterField[]
  readonly fileWritable: boolean
  readonly overrideWritable: boolean
}

/** `GET /browse` response. */
export interface BrowsePayload {
  readonly path: string
  readonly crumbs: readonly { readonly name: string; readonly path: string }[]
  readonly entries: readonly { readonly name: string; readonly path: string }[]
  readonly hasSkill: boolean
}

/** `POST /install` result. */
export interface InstallResult {
  readonly installed: readonly { readonly name: string; readonly path: string }[]
  readonly skipped: readonly { readonly name: string; readonly reason: string }[]
  readonly warnings: readonly string[]
}

/** One skill a source folder or archive turned out to contain. */
export interface DetectedSkill {
  /** The kebab-case name the install would use (suggested unless renamed). */
  readonly name: string
  /** The `description` its SKILL.md declares, one line, empty when missing. */
  readonly description: string
  /** The source directory the bundle is rooted at (host absolute path). */
  readonly dir: string
  /** How many files would be installed for it. */
  readonly files: number
  /** A `name:` that disagrees with the directory name, when it does. */
  readonly declaredName: string | null
}

/**
 * `POST /detect` request.
 *
 * All three sources are detected the same way, so the dialog can render one
 * list no matter how the bundle was obtained. A folder and an archive are read
 * locally; a GitHub URL costs a network round-trip, which is why the dialog
 * waits for a plausible URL before asking.
 */
export type DetectBody =
  | { readonly sourceType: 'folder'; readonly folderPath: string }
  | { readonly sourceType: 'zip'; readonly zipBase64: string }
  | { readonly sourceType: 'github'; readonly githubUrl: string }

/** `POST /detect` response: what a source contains, before anything is written. */
export interface DetectPayload {
  readonly skills: readonly DetectedSkill[]
  readonly warnings: readonly string[]
  /** The source root the scan started from, for display. */
  readonly source: string
}

/** Which of the top entries the page shows. */
export type TopTab = 'extensions' | 'mcp' | 'skills' | 'agents' | 'rules'

/** The scope filter chips. */
export type ScopeFilter = 'all' | SkillCategory

/** The status filter. */
export type StatusFilter = 'all' | 'enabled' | 'disabled'

/** One parsed SKILL.md frontmatter document. */
export interface FrontmatterDocument {
  readonly data: Record<string, unknown>
  readonly body: string
  readonly hasFrontmatter: boolean
}

/** Normalized boolean reading: `undefined` means the value was not a boolean. */
export type BooleanReading = boolean | undefined

/**
 * What is remembered about a skill when an override hides it.
 *
 * A workspace `disabled` override can hide a provider-backed skill from the
 * registry snapshot entirely, which would leave no row to click and therefore no
 * way to undo it. These fields are optional so an older document still loads and
 * an unannotated record still works; they exist purely so the panel can rebuild
 * the row it turned off.
 */
export interface OverrideMemory {
  readonly description?: string | undefined
  readonly whenToUse?: string | null | undefined
  readonly provider?: string | undefined
  readonly path?: string | null | undefined
  /** The source the row came from, so a rebuilt row keeps its own group. */
  readonly source?: SkillSource | undefined
}

/** A durable per-workspace override record. */
export interface OverrideRecord extends OverrideMemory {
  readonly workspaceRoot: string
  readonly name: SkillName
  readonly value: Exclude<OverrideValue, 'default'>
}
