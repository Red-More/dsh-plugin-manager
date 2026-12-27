/**
 * Rules both halves must agree on for the rules module.
 *
 * Kept apart from the skill, MCP and agent constants for the same reason those
 * are: a rule file is none of the three, and its grammar and limits need one
 * home the Host and the browser cannot disagree about.
 *
 * The semantics deliberately follow the rule model a user already knows from
 * TRAE: global rules always apply, folder rules declare how they apply, and a
 * mention wins over every declared mode.
 *
 * @module dsh-plugin-manager/shared/rules-constants
 */

/** Directory that holds a folder's rules, under `<dir>/.dsh/rules`. */
export const RULES_PROJECT_DIR = '.dsh'

/** The rules directory name inside {@link RULES_PROJECT_DIR} and the global home. */
export const RULES_DIR_NAME = 'rules'

/**
 * Single-file compatibility names, checked in every directory of the chain.
 *
 * They exist so a project that already keeps one `RULES.md` (or a dotfile) gets
 * the same behaviour without moving the file into `.dsh/rules`.
 */
export const RULES_SINGLE_FILES: readonly string[] = ['RULES.md', '.dshrules']

/**
 * How deep `.dsh/rules` is read.
 *
 * Three nested levels cover the real layouts (a flat list, or rules grouped by
 * area) without turning a mistyped directory into a disk crawl. A file at the
 * fourth level is not a rule.
 */
export const RULES_MAX_NESTING = 3

/** Default ceiling on the rule text injected in one frame, in UTF-8 bytes. */
export const RULES_BUDGET_BYTES = 32 * 1024

/** One rule file larger than this is refused rather than read into memory. */
export const RULES_FILE_MAX_BYTES = 256 * 1024

/** Maximum body bytes a rule editor may submit. */
export const RULES_BODY_MAX = 64 * 1024

/** Longest description the model-facing catalog prints for one smart rule. */
export const RULES_DESCRIPTION_MAX = 200

/** The name the on-demand rule loader registers under. */
export const RULES_TOOL_NAME = 'rules_load'

/**
 * A rule identity: frontmatter `name`, or the file stem when it declares none.
 *
 * Deliberately the same kebab-case grammar skills and agent cards use, so a
 * mention (`@rule:<name>`) and the loader tool address rules the way every other
 * name in this plugin is addressed.
 */
export const RULE_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** True when `value` is a legal rule name. */
export function isRuleName(value: unknown): value is string {
  return typeof value === 'string' && RULE_NAME_RE.test(value)
}

/** Frontmatter key that decides whether a folder rule always applies. */
export const RULE_ALWAYS_APPLY_KEY = 'alwaysApply'

/** Frontmatter key holding the relevance hint of a smart rule. */
export const RULE_DESCRIPTION_KEY = 'description'

/** Frontmatter key holding the rule identity; the file stem is the fallback. */
export const RULE_NAME_KEY = 'name'

/**
 * Frontmatter key for the global enable switch.
 *
 * Mirrors an agent card's `disabled`: the rule file is still discovered and
 * listed, but when this is true it never enters the model's context. The
 * workspace layer uses the shared override store under `rule:<name>`.
 */
export const RULE_DISABLED_KEY = 'disabled'

/** The prefix a workspace override uses for one rule. */
export const RULE_OVERRIDE_PREFIX = 'rule:'

/** The override record name for one rule. */
export function ruleOverrideKey(name: string): string {
  return `${RULE_OVERRIDE_PREFIX}${name}`
}

/**
 * The mention prefix that forces a rule into one step.
 *
 * It is plain prompt text on purpose: the browser half inserts it as a
 * reference chip whose model form is the same literal, so the Host can read it
 * back out of the user's message without any private channel.
 */
export const RULE_MENTION_PREFIX = '@rule:'

/**
 * Find every rule mention in one text.
 *
 * @param text - any prompt text.
 * @returns the mentioned names, in order of appearance, without duplicates.
 */
export function ruleMentionsIn(text: string): string[] {
  const found: string[] = []
  const seen = new Set<string>()
  const pattern = /(?:^|[^\w@])@rule:([a-z0-9]+(?:-[a-z0-9]+)*)/g
  for (const match of text.matchAll(pattern)) {
    const name = match[1]
    if (name === undefined || seen.has(name)) continue
    seen.add(name)
    found.push(name)
  }
  return found
}

/** The mention text for one rule name. */
export function ruleMention(name: string): string {
  return `${RULE_MENTION_PREFIX}${name}`
}

/** The durable producer name rule context messages carry. */
export const RULES_SOURCE_KIND = 'dsh-plugin-manager/rules'

/** Directory holding trashed rule files, beside the file that was removed. */
export const RULES_TRASH_DIR = '.trash'
