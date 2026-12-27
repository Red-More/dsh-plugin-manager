/**
 * Reading one rule file into a rule entry.
 *
 * The mode is derived the way the rule model a user already knows works:
 * a global rule always applies and its frontmatter is ignored, while a folder
 * rule declares how it applies through `alwaysApply` and `description`.
 *
 * @module dsh-plugin-manager/host/rules/parse
 */

import { createHash } from 'node:crypto'
import path from 'node:path'
import {
  RULE_ALWAYS_APPLY_KEY,
  RULE_DESCRIPTION_KEY,
  RULE_DISABLED_KEY,
  RULE_NAME_KEY,
  isRuleName,
} from '../../shared/rules-constants.js'
import type { RuleMode, RuleOrigin } from '../../shared/rules-types.js'
import { parseFrontmatter, parseBoolean } from '../frontmatter/index.js'

/** One rule file, parsed. */
export interface ParsedRule {
  /** Frontmatter `name` when it is a legal identity, else a slug of the file name. */
  readonly name: string
  readonly mode: RuleMode
  /** Empty unless the file declares one; a `smart` rule always has one. */
  readonly description: string
  /** The markdown body, frontmatter excluded. */
  readonly body: string
  /** Body size in UTF-8 bytes. */
  readonly bytes: number
  /** Identity of everything the model can see about this rule. */
  readonly digest: string
  /** The rule is listed but cannot be applied (an unreadable `alwaysApply`). */
  readonly invalid: boolean
  /** Why the rule is invalid, or null. */
  readonly problem: string | null
  /** The global enable layer: the rule file is not `disabled: true`. */
  readonly disabled: boolean
  /** The raw frontmatter block (fences excluded), so the editor can edit it directly. */
  readonly frontmatter: string
  /** The frontmatter fields, so an edit can preserve what this module does not manage. */
  readonly data: Record<string, unknown>
  readonly hasFrontmatter: boolean
  readonly warnings: readonly string[]
}

/**
 * Derive a legal kebab-case identity from a file name.
 *
 * A rule file is often named for humans (`RULES.md`, `API design.md`), and a
 * mention has to be typable. The slug is deterministic, so the same file keeps
 * the same identity across restarts.
 *
 * @param filePath - the rule file.
 * @returns a kebab-case name; `rule` when nothing usable remains.
 */
export function slugOfFile(filePath: string): string {
  const stem = path.basename(filePath, path.extname(filePath))
  const slug = stem
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug === '' ? 'rule' : slug
}

/**
 * Decide how one rule applies.
 *
 * An absent `alwaysApply` means "always": a plain markdown file in a rules
 * directory is a rule that applies. An `alwaysApply` that is present but not a
 * boolean is **not** guessed at: the rule is dropped (mode null) and the
 * caller reports it, because there is no honest way to know what the author
 * meant and both guesses can put the wrong text in the model's context.
 *
 * @param data - parsed frontmatter.
 * @param origin - where the rule was found.
 * @returns the mode (null when the rule must be dropped) and the problem text.
 */
export function modeOf(
  data: Record<string, unknown>,
  origin: RuleOrigin,
): { mode: RuleMode | null; warning: string | null } {
  if (origin === 'global') return { mode: 'always', warning: null }

  const raw = data[RULE_ALWAYS_APPLY_KEY]
  // An empty scalar (`alwaysApply:`) is the same as omitting the key: there is
  // no value to misread. A non-empty value that is not a boolean is invalid.
  const present = raw !== undefined && raw !== ''
  const always = parseBoolean(data[RULE_ALWAYS_APPLY_KEY])
  if (present && always === undefined) {
    return {
      mode: null,
      warning: `\`${RULE_ALWAYS_APPLY_KEY}\` must be true or false; the rule is ignored until it is fixed`,
    }
  }

  if (always !== false) return { mode: 'always', warning: null }
  const description = typeof data[RULE_DESCRIPTION_KEY] === 'string'
    ? (data[RULE_DESCRIPTION_KEY] as string).trim()
    : ''
  return { mode: description === '' ? 'manual' : 'smart', warning: null }
}

/** Identity of everything the model can see about one rule. */
function digestOf(name: string, mode: RuleMode, description: string, body: string): string {
  return createHash('sha1').update(`${name}\n${mode}\n${description}\n${body}`).digest('hex')
}

/**
 * Parse one rule document.
 *
 * @param filePath - the file, used only to derive a fallback identity.
 * @param text - the complete file text.
 * @param origin - where the rule was found.
 * @returns the parsed rule; never throws, because one broken file must not hide its siblings.
 */
export function parseRuleDocument(filePath: string, text: string, origin: RuleOrigin): ParsedRule {
  const parsed = parseFrontmatter(text)
  const warnings: string[] = []

  const rawName = parsed.data[RULE_NAME_KEY]
  const declared = typeof rawName === 'string' ? rawName.trim() : ''
  let name = slugOfFile(filePath)
  if (declared !== '') {
    if (isRuleName(declared)) name = declared
    else warnings.push(`\`${RULE_NAME_KEY}\` must be kebab-case; using "${name}" from the file name`)
  }

  const decided = modeOf(parsed.data, origin)
  if (decided.warning !== null) warnings.push(decided.warning)
  const invalid = decided.mode === null
  // An unreadable `alwaysApply` leaves the mode unknown; the row keeps a
  // placeholder so the list stays typeable, and `invalid` says it is not applied.
  const mode: RuleMode = decided.mode ?? 'always'

  const description = typeof parsed.data[RULE_DESCRIPTION_KEY] === 'string'
    ? (parsed.data[RULE_DESCRIPTION_KEY] as string).trim()
    : ''

  // The frontmatter parser keeps the blank line that follows the closing
  // fence, and a frame that opens with an empty line is noise in the model's
  // context and in the panel's editor.
  const body = parsed.body.trim()
  return {
    name,
    mode,
    description,
    body,
    bytes: Buffer.byteLength(body, 'utf8'),
    digest: digestOf(name, mode, description, body),
    invalid,
    problem: decided.warning,
    disabled: parseBoolean(parsed.data[RULE_DISABLED_KEY]) === true,
    frontmatter: rawFrontmatterOf(text),
    data: parsed.data,
    hasFrontmatter: parsed.hasFrontmatter,
    warnings,
  }
}

/**
 * The text between the two frontmatter fences, fences excluded.
 *
 * @param text - the complete file text.
 * @returns the block, or an empty string when the file has no frontmatter.
 */
export function rawFrontmatterOf(text: string): string {
  const lines = String(text ?? '').replace(/^\uFEFF/, '').split(/\r?\n/)
  if (lines[0] === undefined || lines[0].trim() !== '---') return ''
  for (let index = 1; index < lines.length; index += 1) {
    if ((lines[index] as string).trim() === '---') return lines.slice(1, index).join('\n')
  }
  return ''
}
