/**
 * The model-facing rule frame.
 *
 * Every rule reaches the model through one `<system-reminder>` frame in a
 * user-role message. Nothing here touches the system prompt: the frame is the
 * whole contract, so a rule can never become part of the system message.
 *
 * The frame is budgeted. Broadest sections are dropped first and the most
 * specific one is truncated last, because "more specific rules take precedence"
 * has to survive the budget too: a frame that keeps the repository's root rules
 * while dropping the directory's own would invert the precedence it announces.
 *
 * @module dsh-plugin-manager/host/rules/render
 */

import { RULES_DESCRIPTION_MAX, RULES_TOOL_NAME } from '../../shared/rules-constants.js'

const OPEN = '<system-reminder>'
const CLOSE = '</system-reminder>'

/** The sentence every frame opens with; the model reads precedence from it. */
export const RULES_INTRO = 'The following rules may be relevant to your work. '
  + 'More specific rules take precedence over broader ones. '
  + 'They do not override system, developer, or direct user instructions.'

/** One rule whose full text enters this frame. */
export interface RuleFrameEntry {
  readonly name: string
  readonly displayPath: string
  /** True when an earlier version of this rule is already in the session. */
  readonly changed: boolean
  readonly body: string
}

/** One rule that is only announced; the model loads it on demand. */
export interface RuleFrameListed {
  readonly name: string
  readonly description: string
}

/** Everything one frame carries. */
export interface RuleFrameInput {
  /** Full-text rules, broadest first. */
  readonly entries: readonly RuleFrameEntry[]
  /** Announced rules, in load order. */
  readonly listed: readonly RuleFrameListed[]
  /** Display paths of rules that no longer exist. */
  readonly removed: readonly string[]
  readonly budgetBytes: number
}

/** What one frame ended up carrying. */
export interface RuleFrameResult {
  /** The complete frame, or an empty string when nothing fits or is disabled. */
  readonly text: string
  /** Names whose text did not fit at all. */
  readonly omitted: readonly string[]
  readonly truncated: readonly { readonly name: string; readonly originalBytes: number; readonly includedBytes: number }[]
}

/** UTF-8 length, which is what the budget counts. */
function byteLength(value: string): number {
  return Buffer.byteLength(value, 'utf8')
}

/** Cut a string to a byte budget without splitting a code point. */
export function truncateUtf8(value: string, maxBytes: number): string {
  const bytes = Buffer.from(value, 'utf8')
  if (bytes.length <= maxBytes) return value
  let end = Math.max(0, Math.trunc(maxBytes))
  while (end > 0 && (bytes.readUInt8(end) & 0xc0) === 0x80) end -= 1
  return bytes.subarray(0, end).toString('utf8')
}

/** A rule body is caller text and must not be able to close the frame. */
function escapeBody(body: string): string {
  return body.replaceAll(CLOSE, '<\\/system-reminder>')
}

/** Shorten one description for the announcement list. */
function clipDescription(description: string): string {
  const text = description.replace(/\s+/g, ' ').trim()
  return text.length <= RULES_DESCRIPTION_MAX ? text : `${text.slice(0, RULES_DESCRIPTION_MAX - 1)}…`
}

/** One full-text section. */
function sectionText(entry: RuleFrameEntry): string {
  const head = `Rules from: ${entry.displayPath}`
  if (!entry.changed) return `${head}\n\n${entry.body}`
  return `${head}\n\nThis file changed after it was loaded. `
    + 'Use the following content instead of the previously loaded rules from this file.\n\n'
    + entry.body
}

/** The announcement block for rules the model may load on demand. */
function catalogText(listed: readonly RuleFrameListed[]): string {
  if (listed.length === 0) return ''
  const lines = listed.map((item) => `- \`${item.name}\` — ${clipDescription(item.description)}`)
  return [
    `Available rules, not loaded yet. When one of these matches the task, load its full text with the \`${RULES_TOOL_NAME}\` tool:`,
    ...lines,
  ].join('\n')
}

/** The block that retires rules whose files are gone. */
function removedText(paths: readonly string[]): string {
  if (paths.length === 0) return ''
  return paths
    .map((displayPath) => `Rules removed: ${displayPath}\n\nThe rules from this file no longer apply.`)
    .join('\n\n')
}

/** The budget marker, which names what the frame had to leave out. */
function markerText(
  budgetBytes: number,
  omitted: readonly RuleFrameEntry[],
  truncated: readonly { readonly entry: RuleFrameEntry; readonly originalBytes: number; readonly includedBytes: number }[],
): string {
  if (omitted.length === 0 && truncated.length === 0) return ''
  const parts: string[] = []
  if (omitted.length > 0) parts.push(`omitted ${omitted.map((entry) => entry.displayPath).join(', ')}`)
  if (truncated.length > 0) {
    parts.push(`truncated ${truncated
      .map((item) => `${item.entry.displayPath} from ${item.originalBytes} to ${item.includedBytes} bytes`)
      .join(', ')}`)
  }
  return `Rule budget ${budgetBytes} bytes: ${parts.join('; ')}`
}

/** Assemble one frame from the parts that survived. */
function assemble(parts: {
  entries: readonly RuleFrameEntry[]
  listed: readonly RuleFrameListed[]
  removed: readonly string[]
  omitted: readonly RuleFrameEntry[]
  truncated: readonly { readonly entry: RuleFrameEntry; readonly originalBytes: number; readonly includedBytes: number }[]
  budgetBytes: number
}): string {
  const blocks = [
    markerText(parts.budgetBytes, parts.omitted, parts.truncated),
    RULES_INTRO,
    ...parts.entries.map(sectionText),
    catalogText(parts.listed),
    removedText(parts.removed),
  ].filter((block) => block !== '')
  return [OPEN, escapeBody(blocks.join('\n\n')), CLOSE].join('\n')
}

/** A disabled budget injects nothing, exactly like a disabled module. */
function budgetDisabled(budgetBytes: number): boolean {
  return budgetBytes <= 0 || !Number.isFinite(budgetBytes)
}

/**
 * Render one frame within its budget.
 *
 * @param input - the rules to carry, in load order.
 * @returns the frame and what it had to leave out.
 */
export function renderRuleFrame(input: RuleFrameInput): RuleFrameResult {
  if (budgetDisabled(input.budgetBytes)) return { text: '', omitted: [], truncated: [] }

  const entries = [...input.entries]
  const omitted: RuleFrameEntry[] = []
  let truncated: { entry: RuleFrameEntry; originalBytes: number; includedBytes: number }[] = []

  for (;;) {
    const text = assemble({
      entries,
      listed: input.listed,
      removed: input.removed,
      omitted,
      truncated,
      budgetBytes: input.budgetBytes,
    })
    if (byteLength(text) <= input.budgetBytes) {
      return {
        text,
        omitted: omitted.map((entry) => entry.name),
        truncated: truncated.map((item) => ({
          name: item.entry.name,
          originalBytes: item.originalBytes,
          includedBytes: item.includedBytes,
        })),
      }
    }

    // More than one section left: the broadest one goes, because the frame
    // promises that the more specific rule wins.
    if (entries.length > 1) {
      omitted.push(entries.shift() as RuleFrameEntry)
      continue
    }

    const only = entries[0]
    if (only !== undefined) {
      const originalBytes = byteLength(only.body)
      let low = 0
      let high = originalBytes
      let best = ''
      // The marker names the byte counts, so each candidate is measured as a
      // complete frame rather than as a body length.
      while (low <= high) {
        const mid = Math.floor((low + high) / 2)
        const candidate = truncateUtf8(only.body, mid)
        const probe = assemble({
          entries: [{ ...only, body: candidate }],
          listed: input.listed,
          removed: input.removed,
          omitted,
          truncated: [{ entry: only, originalBytes, includedBytes: byteLength(candidate) }],
          budgetBytes: input.budgetBytes,
        })
        if (byteLength(probe) <= input.budgetBytes) {
          best = candidate
          low = mid + 1
        } else {
          high = mid - 1
        }
      }
      if (best !== '') {
        entries[0] = { ...only, body: best }
        truncated = [{ entry: only, originalBytes, includedBytes: byteLength(best) }]
        continue
      }
      omitted.push(entries.shift() as RuleFrameEntry)
      continue
    }

    // Nothing but the announcements and markers is left and they still do not
    // fit: cut the frame itself rather than send an oversized one.
    return {
      text: truncateUtf8(text, input.budgetBytes),
      omitted: omitted.map((entry) => entry.name),
      truncated: truncated.map((item) => ({
        name: item.entry.name,
        originalBytes: item.originalBytes,
        includedBytes: item.includedBytes,
      })),
    }
  }
}

/**
 * Render the frame one loaded rule produces for the loader tool's result.
 *
 * @param entry - the rule that was loaded.
 * @returns the frame text.
 */
export function renderLoadedRule(entry: RuleFrameEntry): string {
  return [OPEN, escapeBody([RULES_INTRO, sectionText(entry)].join('\n\n')), CLOSE].join('\n')
}
