/**
 * Scanning one agent root.
 *
 * Discovery is shallow on purpose: the scanner reads `<root>/<name>.md` and
 * `<root>/<name>/AGENT.md` and never descends further, the same rule the skill
 * scanner follows. A directory tree here would turn a mistyped root into a
 * full-disk crawl for no benefit.
 *
 * One broken card must not hide its siblings, so every failure is reported as a
 * warning attached to the result rather than thrown.
 *
 * @module dsh-plugin-manager/host/agents/scan
 */

import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { AGENT_FILE, isAgentName } from '../../shared/agent-constants.js'
import type { AgentCard } from '../../shared/agent-types.js'
import { parseAgentDocument } from './parse-card.js'
import type { AgentRootSpec } from './roots.js'

/**
 * How many entries one scan reads at a time.
 *
 * Scanning is IO-bound with almost no CPU between awaits, so a serial loop would
 * spend nearly all of its time waiting. This bound keeps a directory with
 * thousands of entries from exhausting file handles while still overlapping the
 * waiting.
 */
const SCAN_CONCURRENCY = 24

/** One root's scan result. */
export interface AgentScanResult {
  readonly cards: AgentCard[]
  readonly warnings: string[]
}

/** Readable message from an unknown thrown value. */
function describeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

/** True when an error is a plain ENOENT. */
function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT'
}

/** Whether an absolute path is a directory, following a symlink. */
async function isDirectory(absolute: string): Promise<boolean> {
  try {
    return (await stat(absolute)).isDirectory()
  } catch {
    return false
  }
}

/** Parse one document read from disk. */
async function readCard(absolute: string, spec: AgentRootSpec): Promise<AgentScanResult> {
  let text: string
  try {
    text = await readFile(absolute, 'utf8')
  } catch (error) {
    return { cards: [], warnings: [`Cannot read ${absolute}: ${describeError(error)}`] }
  }

  const parsed = parseAgentDocument(absolute, text, {
    source: spec.source,
    category: spec.category,
    rank: spec.rank,
    workspaceRoot: spec.workspaceRoot,
    writable: spec.writable,
  })
  if ('skipped' in parsed) return { cards: [], warnings: [parsed.skipped] }
  return { cards: [parsed.card], warnings: [...parsed.warnings] }
}

/** Inspect one directory entry and read the card it holds, if any. */
async function scanEntry(
  spec: AgentRootSpec,
  entry: { name: string; isDirectory(): boolean; isFile(): boolean; isSymbolicLink(): boolean },
): Promise<AgentScanResult | undefined> {
  // Hidden entries can never be a legal kebab-case name, and `.trash` holds the
  // cards a user deleted, which must not come back as live agents.
  if (entry.name.startsWith('.')) return undefined
  const absolute = path.join(spec.root, entry.name)

  try {
    if (entry.isDirectory() || entry.isSymbolicLink()) {
      if (!(await isDirectory(absolute))) return undefined
      const cardPath = path.join(absolute, AGENT_FILE)
      const info = await stat(cardPath).catch(() => undefined)
      // A directory without an instruction file is not a card at all; saying so
      // on every scan would be pure noise.
      if (info === undefined || !info.isFile()) return undefined
      return await readCard(cardPath, spec)
    }

    if (entry.isFile() && /\.md$/i.test(entry.name)) {
      // A flat `<root>/AGENT.md` is a misplaced bundle file, not a card.
      if (entry.name.toLowerCase() === AGENT_FILE.toLowerCase()) return undefined
      const bare = entry.name.replace(/\.md$/i, '')
      if (!isAgentName(bare)) {
        return { cards: [], warnings: [`Skipping ${absolute}: "${bare}" is not a valid kebab-case agent name`] }
      }
      return await readCard(absolute, spec)
    }
    return undefined
  } catch (error) {
    return { cards: [], warnings: [`Cannot scan ${absolute}: ${describeError(error)}`] }
  }
}

/**
 * Scan one root, one level deep.
 *
 * Entries are inspected concurrently up to {@link SCAN_CONCURRENCY} but collected
 * **in directory order**, so warnings stay reproducible between runs.
 *
 * @param spec - the root to scan.
 * @returns the discovered cards plus any warnings.
 */
export async function scanAgentRoot(spec: AgentRootSpec): Promise<AgentScanResult> {
  const cards: AgentCard[] = []
  const warnings: string[] = []

  let entries
  try {
    entries = await readdir(spec.root, { withFileTypes: true })
  } catch (error) {
    // A root that does not exist is the ordinary state of a fresh workspace.
    if (!isMissing(error)) warnings.push(`Cannot read agent root ${spec.root}: ${describeError(error)}`)
    return { cards, warnings }
  }

  const results: Array<AgentScanResult | undefined> = new Array(entries.length)
  let cursor = 0

  /** Worker: claim the next entry until none are left. */
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor
      cursor += 1
      if (index >= entries.length) return
      const entry = entries[index]
      if (entry === undefined) continue
      results[index] = await scanEntry(spec, entry)
    }
  }

  const workers = Math.min(SCAN_CONCURRENCY, entries.length)
  await Promise.all(Array.from({ length: workers }, () => worker()))

  for (const result of results) {
    if (result === undefined) continue
    cards.push(...result.cards)
    warnings.push(...result.warnings)
  }

  return { cards, warnings }
}
