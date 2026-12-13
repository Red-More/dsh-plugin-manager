/**
 * Frontmatter serialization and the surgical enablement edit.
 *
 * Rewriting a whole document risks losing comments, key order and formatting, so
 * the enablement switch is edited in place: only the one line that carries
 * `disable-model-invocation` changes. A full serialize is used only when a caller
 * builds a document from scratch (create) or changes structured fields (update).
 *
 * @module dsh-plugin-manager/host/frontmatter/serialize
 */

import type { BooleanReading, FrontmatterDocument } from '../../shared/types.js'
import { isNestedBlock, type NestedBlock } from './parse.js'

/** The frontmatter key the harness reads for model invocation. */
export const MODEL_INVOCATION_KEY = 'disable-model-invocation'

/** The frontmatter key the harness reads for user invocation. */
export const USER_INVOCATION_KEY = 'user-invocable'

/**
 * Coerce the harness boolean grammar.
 *
 * Accepts real booleans and the case-insensitive spellings the harness accepts
 * (`true/false`, `yes/no`, `on/off`, `1/0`). Anything else is `undefined` so the
 * caller can drop the skill instead of guessing.
 *
 * @param value - a raw frontmatter value.
 * @returns the boolean, or undefined when it is not one.
 */
export function parseBoolean(value: unknown): BooleanReading {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value === 1 ? true : value === 0 ? false : undefined
  if (typeof value !== 'string') return undefined
  const text = value.trim().toLowerCase()
  if (text === 'true' || text === 'yes' || text === 'on' || text === '1') return true
  if (text === 'false' || text === 'no' || text === 'off' || text === '0') return false
  return undefined
}

/**
 * Read the invocation switches from parsed frontmatter.
 *
 * Omitted keys default to permitted, which is the harness rule.
 *
 * @param data - parsed frontmatter fields.
 * @returns the policy plus `valid: false` when a switch carried an unusable value.
 */
export function invocationOf(data: Record<string, unknown>): {
  modelInvocable: boolean
  userInvocable: boolean
  valid: boolean
} {
  const modelRaw = parseBoolean(data[MODEL_INVOCATION_KEY])
  const userRaw = parseBoolean(data[USER_INVOCATION_KEY])
  // `valid` only fails when the key exists but its value is unreadable.
  const modelKeyPresent = data[MODEL_INVOCATION_KEY] !== undefined && data[MODEL_INVOCATION_KEY] !== ''
  const userKeyPresent = data[USER_INVOCATION_KEY] !== undefined && data[USER_INVOCATION_KEY] !== ''
  const valid = !(modelKeyPresent && modelRaw === undefined) && !(userKeyPresent && userRaw === undefined)
  return {
    // `disable-model-invocation: true` means NOT model-invocable.
    modelInvocable: modelRaw === undefined ? true : modelRaw !== true,
    userInvocable: userRaw === undefined ? true : userRaw,
    valid,
  }
}

/** Render one scalar for YAML, quoting only when required. */
function renderScalar(value: string): string {
  if (value === '') return '""'
  const needsQuote = /^[\s]|[\s]$|[:#]|^[-?]|^["'{}[\],&*!|>%@`]/.test(value)
  if (!needsQuote) return value
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

/** Render a nested block back to indented lines. */
function renderBlock(block: NestedBlock): string[] {
  return (block._block as ReadonlyArray<readonly [string, string]>).map(
    ([key, value]) => `  ${key}: ${renderScalar(value)}`,
  )
}

/**
 * Serialize a frontmatter document back to file text.
 *
 * @param doc - the document to write.
 * @returns the complete SKILL.md text.
 */
export function serializeFrontmatter(doc: FrontmatterDocument): string {
  const entries = Object.entries(doc.data)
  if (!doc.hasFrontmatter && entries.length === 0) return doc.body

  const lines: string[] = ['---']
  for (const [key, value] of entries) {
    if (isNestedBlock(value)) {
      lines.push(`${key}:`)
      lines.push(...renderBlock(value))
      continue
    }
    if (typeof value === 'boolean') { lines.push(`${key}: ${value ? 'true' : 'false'}`); continue }
    if (typeof value === 'number') { lines.push(`${key}: ${value}`); continue }
    lines.push(`${key}: ${renderScalar(String(value ?? ''))}`)
  }
  lines.push('---', '')
  return `${lines.join('\n')}${doc.body}`
}

/**
 * Return `text` with the model-invocation switch set, changing nothing else.
 *
 * This is deliberately a line edit rather than a parse/serialize round trip: a
 * skill file may carry comments, exotic keys and hand-tuned spacing, and a user
 * flipping one switch must not disturb any of it. When the key is absent it is
 * inserted after the last top-level key inside the block.
 *
 * @param text - the whole SKILL.md source.
 * @param enabled - true to permit model invocation.
 * @returns the edited source; unchanged when there is no frontmatter to edit.
 */
export function withModelInvocation(text: string, enabled: boolean): string {
  const source = typeof text === 'string' ? text : ''
  const desired = enabled ? 'false' : 'true'
  const eol = source.includes('\r\n') ? '\r\n' : '\n'
  const lines = source.split(/\r?\n/)

  if (lines[0] === undefined || lines[0].trim() !== '---') {
    // No block to edit: prepend one so the intent is recorded explicitly.
    return ['---', `${MODEL_INVOCATION_KEY}: ${desired}`, '---', ''].join(eol) + source
  }

  let close = -1
  for (let i = 1; i < lines.length; i += 1) {
    if ((lines[i] as string).trim() === '---') { close = i; break }
  }
  if (close === -1) return source

  const keyPattern = new RegExp(`^(\\s*)${MODEL_INVOCATION_KEY}\\s*:`)
  let lastTopLevel = 0
  let replaced = false
  for (let i = 1; i < close; i += 1) {
    const line = lines[i] as string
    if (/^\S/.test(line) && line.trim() !== '') lastTopLevel = i
    const match = keyPattern.exec(line)
    if (match === null) continue
    lines[i] = `${match[1]}${MODEL_INVOCATION_KEY}: ${desired}`
    replaced = true
    break
  }

  if (!replaced) {
    lines.splice(lastTopLevel + 1, 0, `${MODEL_INVOCATION_KEY}: ${desired}`)
  }
  return lines.join(eol)
}
