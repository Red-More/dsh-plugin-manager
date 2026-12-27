/**
 * Types shared by the Host half, the browser half and the tests for the rules
 * module.
 *
 * A rule row carries its mode and routing metadata only. The body crosses the
 * route boundary in exactly one place — the read route that serves the rule
 * being previewed or edited.
 *
 * @module dsh-plugin-manager/shared/rules-types
 */

/**
 * How a rule reaches the model.
 *
 * - `always`: injected in full, every step it is in scope for.
 * - `smart`: its name and description are listed; the model loads the body with
 *   the on-demand tool when the description says it is relevant.
 * - `manual`: never injected on its own; a mention (`@rule:<name>`) or the
 *   loader tool brings it in.
 */
export type RuleMode = 'always' | 'smart' | 'manual'

/** Every mode, in display order. */
export const RULE_MODES: readonly RuleMode[] = ['always', 'smart', 'manual']

/** True when a value names a known mode. */
export function isRuleMode(value: unknown): value is RuleMode {
  return typeof value === 'string' && (RULE_MODES as readonly string[]).includes(value)
}

/** Where a rule was discovered. */
export type RuleOrigin = 'global' | 'project'

/**
 * When a folder rule enters scope.
 *
 * - `chain`: its directory is the session's own directory or one of its
 *   ancestors up to the git root, so the rule is in scope from the start.
 * - `touched`: its directory is somewhere else in the repository and only
 *   enters scope once a file under it is mentioned or read, written or edited.
 */
export type RuleActivation = 'chain' | 'touched'

/** One discovered rule's metadata, without its body. */
export interface RuleRow {
  /** Frontmatter `name`, or the file stem. The mention and loader key. */
  readonly name: string
  /**
   * A second rule file claims this name. Both rows are listed; the first one in
   * load order is the one a mention resolves to.
   */
  readonly duplicate: boolean
  /**
   * Another file of the same name takes priority over this one.
   *
   * The row stays listed so the user can see both files, but only the winner is
   * injected or addressable by `@rule:<name>`.
   */
  readonly shadowedBy: string | null
  readonly mode: RuleMode
  /**
   * The rule could not be applied (today: an unreadable `alwaysApply`).
   *
   * Such a rule is never injected, but it remains in the management list with
   * its problem so an imported file can be fixed in the editor.
   */
  readonly invalid: boolean
  /** Why the rule was dropped from injection, or null when it is usable. */
  readonly problem: string | null
  /** Relevance hint; always present for `smart`, empty otherwise. */
  readonly description: string
  readonly origin: RuleOrigin
  readonly activation: RuleActivation
  /** The directory whose `.dsh/rules` (or single file) the rule came from. */
  readonly scopeDir: string
  /** The git root the directory chain stopped at, or null outside a repository. */
  readonly projectRoot: string | null
  /** Absolute path of the rule file. */
  readonly path: string
  /** Path shown to the model and the panel, relative to the git root when there is one. */
  readonly displayPath: string
  /** Body size in UTF-8 bytes. */
  readonly bytes: number
  /** The file lives in one of this plugin's own roots and may be rewritten. */
  readonly writable: boolean
  /** The file was found through a symlink. */
  readonly linked: boolean
  /** The global enable layer: the rule file is not `disabled: true`. */
  readonly globalEnabled: boolean
  /** The workspace override recorded for the workspace in view. */
  readonly override: import('./types.js').OverrideValue
  /** What the model gets in this workspace after both enablement layers. */
  readonly effectiveEnabled: boolean
  /** The workspace's configuration is paused awaiting a restore answer. */
  readonly paused?: boolean
}

/** One rule plus its body, for preview and editing only. */
export interface RuleDetail extends RuleRow {
  readonly body: string
  /** The raw frontmatter block (fences excluded), for the advanced editor. */
  readonly frontmatter: string
}

/** `GET /rules` response. */
export interface RulesPayload {
  readonly workspace: string
  readonly rules: readonly RuleRow[]
  readonly warnings: readonly string[]
  /** The global directory rules were read from. */
  readonly globalDir: string
  /** The git root the directory chain stopped at, or null. */
  readonly projectRoot: string | null
  /** Total body bytes of the rules in scope, against the injection budget. */
  readonly totalBytes: number
  readonly budgetBytes: number
  /** Whether the rules module can inject in this composition. */
  readonly injectionReady: boolean
  /** Why injection is unavailable, shown verbatim. */
  readonly injectionNotes: readonly string[]
  /**
   * Whether the on-demand loader tool is registered.
   *
   * Separate from {@link injectionReady} because always-applied rules reach the
   * model without the tool: a missing tool must not make the panel claim that
   * nothing is injected.
   */
  readonly loaderReady: boolean
  /** Why the loader tool is unavailable, shown verbatim. */
  readonly loaderNotes: readonly string[]
  /** The same pending restore question the other tabs show for this workspace. */
  readonly restorable?: import('./types.js').RestorableInfo | null
}

/** `POST /rule-save` request body, as the panel sends it. */
export interface RuleSaveBody {
  readonly workspace?: string
  readonly name?: string
  /** Where a new rule is written; ignored when `path` names an existing rule. */
  readonly scope?: 'global' | 'project'
  /** The project directory layer a new project rule is written into; defaults to the workspace root. */
  readonly scopeDir?: string
  /** Absent for a new rule. */
  readonly path?: string
  readonly mode?: RuleMode
  readonly description?: string
  readonly body?: string
  /**
   * A manually edited frontmatter block (fences excluded), when the user chose
   * to edit the fields directly instead of the mode buttons.
   */
  readonly frontmatter?: string
}

/** `POST /rule-save` response. */
export interface RuleSaveResult {
  readonly name: string
  readonly path: string
  readonly displayPath: string
}

/** `POST /rule-delete` response. */
export interface RuleDeleteResult {
  readonly name: string
  readonly trashed: string
}

/**
 * One rule's contribution to the model-facing frame.
 *
 * `body` is present exactly for the rules whose text is injected; a listed rule
 * carries only its name and description.
 */
export interface RuleFrameSection {
  readonly name: string
  readonly displayPath: string
  readonly description: string
  readonly body: string | null
}
