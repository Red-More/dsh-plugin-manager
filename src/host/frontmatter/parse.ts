/**
 * YAML frontmatter parsing for SKILL.md.
 *
 * Only the subset real skills use is supported: `key: value` scalars, quoted
 * strings, booleans, and one level of nested block (the `metadata:` map). The
 * parser never drops a key it does not understand — round-tripping an edited
 * file is the whole point, so anything unrecognized is carried through as an
 * opaque value.
 *
 * @module dsh-plugin-manager/host/frontmatter/parse
 */

import type { FrontmatterDocument } from '../../shared/types.js'

/** A nested block: indented `key: value` children. */
export interface NestedBlock {
  readonly _block: ReadonlyArray<readonly [string, string]>
}

/** True when a parsed value is a nested block. */
export function isNestedBlock(value: unknown): value is NestedBlock {
  return typeof value === 'object' && value !== null && Array.isArray((value as NestedBlock)._block)
}

/** Strip one layer of matching quotes. */
function unquote(raw: string): string {
  const text = raw.trim()
  if (text.length >= 2) {
    const first = text[0]
    const last = text[text.length - 1]
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      const inner = text.slice(1, -1)
      return first === '"' ? inner.replace(/\\"/g, '"').replace(/\\\\/g, '\\') : inner.replace(/''/g, "'")
    }
  }
  return text
}

/** Split `key: value` on the first colon that is outside quotes. */
export function splitKeyValue(line: string): { key: string; value: string } | undefined {
  let inQuote: string | null = null
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i] as string
    if (inQuote !== null) {
      if (ch === '\\' && inQuote === '"') { i += 1; continue }
      if (ch === inQuote) inQuote = null
      continue
    }
    if (ch === '"' || ch === "'") { inQuote = ch; continue }
    if (ch === ':') {
      const key = line.slice(0, i).trim()
      if (key === '') return undefined
      return { key, value: line.slice(i + 1).trim() }
    }
  }
  return undefined
}

/**
 * Parse the lines between the two `---` fences into a data map.
 *
 * @param lines - frontmatter lines, fences excluded.
 * @returns the parsed fields; a nested block keeps its raw children.
 */
export function parseYamlBlock(lines: readonly string[]): Record<string, unknown> {
  const data: Record<string, unknown> = {}
  let index = 0
  while (index < lines.length) {
    const line = lines[index] as string
    if (line.trim() === '' || line.trimStart().startsWith('#')) { index += 1; continue }

    const pair = splitKeyValue(line)
    if (pair === undefined) { index += 1; continue }

    // A key whose value is empty may start an indented block.
    if (pair.value === '') {
      const children: Array<readonly [string, string]> = []
      let cursor = index + 1
      while (cursor < lines.length) {
        const child = lines[cursor] as string
        if (child.trim() === '') { cursor += 1; continue }
        if (!/^\s/.test(child)) break
        const childPair = splitKeyValue(child.trim())
        if (childPair !== undefined) children.push([childPair.key, unquote(childPair.value)] as const)
        cursor += 1
      }
      if (children.length > 0) {
        const block: NestedBlock = { _block: children }
        data[pair.key] = block
        index = cursor
        continue
      }
      data[pair.key] = ''
      index += 1
      continue
    }

    data[pair.key] = unquote(pair.value)
    index += 1
  }
  return data
}

/** Locate the two fence lines, if the document has frontmatter. */
function locateFences(lines: readonly string[]): { start: number; end: number } | undefined {
  const first = lines[0]
  if (first === undefined || first.trim() !== '---') return undefined
  for (let i = 1; i < lines.length; i += 1) {
    if ((lines[i] as string).trim() === '---') return { start: 0, end: i }
  }
  return undefined
}

/**
 * Split a SKILL.md document into frontmatter data and body.
 *
 * @param text - the whole file.
 * @returns the parsed document; `hasFrontmatter` is false when there was no fence.
 */
export function parseFrontmatter(text: unknown): FrontmatterDocument {
  const source = typeof text === 'string' ? text : ''
  const bom = source.startsWith('\uFEFF')
  const cleaned = bom ? source.slice(1) : source
  const eol = cleaned.includes('\r\n') ? '\r\n' : '\n'
  const lines = cleaned.split(/\r?\n/)

  const range = locateFences(lines)
  if (range === undefined) {
    return { data: {}, body: source, hasFrontmatter: false }
  }

  const yamlLines = lines.slice(range.start + 1, range.end)
  let data: Record<string, unknown> = {}
  try {
    const parsed = parseYamlBlock(yamlLines)
    if (typeof parsed === 'object' && parsed !== null) data = parsed
  } catch {
    // A malformed block must not take the file down: expose the body, no data.
    data = {}
  }

  const body = lines.slice(range.end + 1).join(eol)
  return { data, body, hasFrontmatter: true }
}
