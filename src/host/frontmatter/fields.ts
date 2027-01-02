/**
 * Flatten a parsed YAML front-matter map into display-ready key/value pairs.
 *
 * The file's own key order is preserved and no key is filtered: a field the
 * harness does not model is passed through verbatim, so the preview can show
 * the whole header rather than a curated subset. Nested blocks become one
 * `child: value` line each, which keeps them readable as text.
 *
 * @module dsh-plugin-manager/host/frontmatter/fields
 */

import type { FrontmatterField } from '../../shared/types.js'
import { isNestedBlock } from './parse.js'

/** Render one parsed YAML value as the text the preview shows. */
export function frontmatterValueText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value)
  if (isNestedBlock(value)) {
    return value._block.map(([key, child]) => `${key}: ${child}`).join('\n')
  }
  if (Array.isArray(value)) return value.map((entry) => frontmatterValueText(entry)).join('\n')
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value) ?? ''
    } catch {
      return String(value)
    }
  }
  return String(value)
}

/**
 * Turn parsed front-matter data into an ordered key/value list.
 *
 * @param data - the parsed front-matter map.
 * @returns one field per declared key; an absent key contributes no row.
 */
export function frontmatterFields(data: Readonly<Record<string, unknown>>): readonly FrontmatterField[] {
  return Object.entries(data).map(([key, value]) => ({
    key,
    value: frontmatterValueText(value),
  }))
}
