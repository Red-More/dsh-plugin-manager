/**
 * Turning one agent document into a card.
 *
 * The card format is frontmatter plus a prompt body, the same shape skills use,
 * so this module is mostly normalization: the existing frontmatter parser
 * understands scalars and one level of nested `key: value` blocks only, and
 * several agent fields are naturally lists.
 *
 * Two rules matter more than the rest:
 *
 * - a card's body never enters {@link AgentCard}, so no list response and no
 *   model-facing catalog can carry it by accident;
 * - a recommended model is a `provider/model` pair or nothing. Writing one
 *   without the other is reported and dropped rather than resolved against
 *   whichever provider the parent agent happened to be using.
 *
 * @module dsh-plugin-manager/host/agents/parse-card
 */

import path from 'node:path'
import { AGENT_FILE, isAgentName } from '../../shared/agent-constants.js'
import type { AgentCard, AgentModelRoute, AgentSource } from '../../shared/agent-types.js'
import { isNestedBlock, parseFrontmatter } from '../frontmatter/index.js'
import { parseBoolean } from '../frontmatter/serialize.js'

/** What a caller must already know about the file being parsed. */
export interface CardOrigin {
  readonly source: AgentSource
  readonly category: AgentCard['category']
  readonly rank: number
  readonly workspaceRoot: string | null
  /** The card file can be rewritten. */
  readonly writable: boolean
}

/** One parsed document: the card plus advisory warnings, or a rejection reason. */
export type ParsedDocument =
  | { readonly card: AgentCard; readonly warnings: readonly string[] }
  | { readonly skipped: string }

/** Collapse whitespace runs so a description renders on one line. */
function oneLine(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim()
}

/**
 * Normalize a frontmatter list field.
 *
 * The supported spelling is one comma-separated line (`tools: Read, Grep`).
 * A nested block is accepted as a courtesy because the parser turns
 * `key:` followed by indented `child: value` lines into one, and reporting that
 * as empty would silently lose the user's list.
 *
 * @param value - the parsed frontmatter value.
 * @returns the names, trimmed and without empties.
 */
export function stringList(value: unknown): readonly string[] {
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item !== '')
  }
  if (typeof value === 'number' || typeof value === 'boolean') return [String(value)]
  if (isNestedBlock(value)) {
    return (value._block as ReadonlyArray<readonly [string, string]>)
      .map(([key]) => key.trim())
      .filter((key) => key !== '')
  }
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter((item) => item !== '')
  }
  return []
}

/**
 * Whether a field the parser resolved to nothing was written as a YAML sequence.
 *
 * This is the one silent data loss the parser can cause here: `mcpServers:`
 * followed by `- codegraph` lines yields `''`, because a sequence line carries
 * no colon to collect. Detecting it lets discovery say so instead of pretending
 * the field was omitted.
 *
 * @param text - the whole document.
 * @param field - the key to look for.
 * @returns true when the field is followed by a dash line before the next key.
 */
export function sequenceLooksLost(text: string, field: string): boolean {
  const lines = text.split(/\r?\n/)
  // Only the frontmatter block can declare a field; a body that happens to
  // contain `mcpServers:` followed by a dash line is prompt prose, not a lost
  // YAML sequence.
  const firstFence = lines.findIndex((line) => line.trim() === '---')
  if (firstFence === -1) return false
  // Frontmatter must open the document; a dash line in a body is never a header.
  if (firstFence !== 0) return false
  const closingFence = lines.findIndex((line, index) => index > firstFence && line.trim() === '---')
  const block = lines.slice(firstFence + 1, closingFence === -1 ? undefined : closingFence)
  const keyPattern = new RegExp(`^${field}\\s*:\\s*$`)
  for (let index = 0; index < block.length; index += 1) {
    if (!keyPattern.test(block[index] as string)) continue
    for (let cursor = index + 1; cursor < block.length; cursor += 1) {
      const next = block[cursor] as string
      if (next.trim() === '' || next.trim().startsWith('#')) continue
      return /^\s*-\s/.test(next)
    }
    return false
  }
  return false
}

/** A parsed route plus the reason a written route had to be dropped. */
export interface ParsedModelRoute {
  readonly route: AgentModelRoute | null
  readonly warning: string | null
}

/**
 * Parse a `provider/model` route.
 *
 * @param raw - the frontmatter value.
 * @returns the route, or a reason the field must be dropped.
 */
export function parseModelRoute(raw: unknown): ParsedModelRoute {
  const text = oneLine(raw)
  if (text === '') return { route: null, warning: null }

  const slash = text.indexOf('/')
  if (slash === -1) {
    return {
      route: null,
      warning: `model "${text}" names no provider; write it as provider/model or omit it to follow the delegating agent`,
    }
  }

  const provider = text.slice(0, slash).trim()
  const model = text.slice(slash + 1).trim()
  if (provider === '' || model === '') {
    return { route: null, warning: `model "${text}" is missing half of its provider/model pair, so it was ignored` }
  }
  return { route: { provider, model }, warning: null }
}

/** Render a route back to its frontmatter spelling. */
export function formatModelRoute(route: AgentModelRoute | null): string {
  return route === null ? '' : `${route.provider}/${route.model}`
}

/** Whether a file name is the bundle instruction file. */
function isBundleFile(absolutePath: string): boolean {
  return path.basename(absolutePath).toLowerCase() === AGENT_FILE.toLowerCase()
}

/** Derive a card name from the path: `<name>.md` or `<name>/AGENT.md`. */
function deriveName(absolutePath: string): string {
  if (isBundleFile(absolutePath)) return path.basename(path.dirname(absolutePath))
  return path.basename(absolutePath).replace(/\.md$/i, '')
}

/** The bundle directory of a card, or null for a flat file. */
function deriveDir(absolutePath: string): string | null {
  return isBundleFile(absolutePath) ? path.dirname(absolutePath) : null
}

/**
 * Parse one agent document.
 *
 * @param absolutePath - the file the text came from.
 * @param text - the whole document.
 * @param origin - what the scanner already knows about this file.
 * @returns the card with advisory warnings, or a reason it was skipped.
 */
export function parseAgentDocument(absolutePath: string, text: string, origin: CardOrigin): ParsedDocument {
  const parsed = parseFrontmatter(text)

  const declaredName = oneLine(parsed.data['name'])
  if (declaredName !== '' && !isAgentName(declaredName)) {
    return { skipped: `Skipping ${absolutePath}: "${declaredName}" is not a valid kebab-case agent name` }
  }
  const name = declaredName === '' ? deriveName(absolutePath) : declaredName
  if (!isAgentName(name)) {
    return { skipped: `Skipping ${absolutePath}: cannot derive a kebab-case agent name from its path` }
  }

  const description = oneLine(parsed.data['description'])
  if (description === '') {
    return { skipped: `Skipping ${absolutePath}: frontmatter description is missing or empty` }
  }

  // The body is what makes a card a role rather than a routing label; an empty
  // body would delegate a task to nothing.
  const body = parsed.body.trim()
  if (body === '') return { skipped: `Skipping ${absolutePath}: the prompt body is empty` }

  const warnings: string[] = []
  const model = parseModelRoute(parsed.data['model'])
  if (model.warning !== null) warnings.push(`${absolutePath}: ${model.warning}`)

  const team = parseBoolean(parsed.data['team']) === true
  const disabled = parseBoolean(parsed.data['disabled']) === true
  const whenToUse = oneLine(parsed.data['whenToUse'])

  /** Read one list field, reporting the unsupported sequence spelling. */
  const listOf = (field: string): readonly string[] => {
    const value = stringList(parsed.data[field])
    if (value.length === 0 && sequenceLooksLost(text, field)) {
      warnings.push(
        `${absolutePath}: "${field}" was written as a YAML list, which is not supported; write one comma-separated line`,
      )
    }
    return value
  }

  const card: AgentCard = {
    name,
    // The card carries the full text: the panel shows it and edits it, so a
    // truncated copy here would be written back on save. Only the model-facing
    // catalog truncates (`renderCatalog`), which is where the ceiling belongs.
    description,
    whenToUse: whenToUse === '' ? null : whenToUse,
    model: model.route,
    tools: listOf('tools'),
    disallowedTools: listOf('disallowedTools'),
    mcpServers: listOf('mcpServers'),
    members: team ? listOf('members') : [],
    team,
    disabled,
    // The workspace layer (`override`, `effectiveEnabled`, `paused`) is filled
    // by the catalog, which knows the workspace in view and the override store.
    globalEnabled: !disabled,
    override: 'default',
    effectiveEnabled: !disabled,
    path: absolutePath,
    dir: deriveDir(absolutePath),
    source: origin.source,
    category: origin.category,
    rank: origin.rank,
    workspaceRoot: origin.workspaceRoot,
    shadowedBy: null,
    bodyWritable: origin.writable,
    // Counted from the parsed body rather than the file, so the panel's estimate
    // describes what would actually be injected into a child.
    bodyBytes: Buffer.byteLength(body, 'utf8'),
  }

  return { card, warnings }
}
