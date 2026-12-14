/**
 * Scanning one skill root.
 *
 * Discovery is deliberately shallow: the harness only reads
 * `<root>/<name>/SKILL.md` and `<root>/<name>.md`, never a nested tree. Anything
 * malformed is skipped with a warning attached to the result rather than thrown,
 * because one broken file must not hide its siblings.
 *
 * @module dsh-plugin-manager/host/scan/scan-root
 */

import { lstat, readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { DESCRIPTION_MAX } from '../../shared/constants.js'
import type { ScanRow } from '../../shared/types.js'
import { invocationOf, parseFrontmatter } from '../frontmatter/index.js'
import type { RootSpec } from './roots.js'

/** The instruction file name for a bundle directory. */
const SKILL_FILE = 'SKILL.md'

/**
 * How many entries one scan reads at a time.
 *
 * Scanning is IO-bound: every skill costs a handful of awaits with almost no CPU
 * work between them, so a serial loop spends its time waiting. A few hundred
 * skills took nearly a second that way. This bound keeps the fan-out modest
 * enough that a directory with thousands of entries cannot exhaust file handles,
 * while still overlapping most of the waiting.
 */
const SCAN_CONCURRENCY = 24

/** A scan result carries its warnings without changing the row array type. */
export interface ScanResult {
  readonly rows: ScanRow[]
  readonly warnings: string[]
}

/** Collapse whitespace runs so a description renders on one line. */
function oneLine(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim()
}

/** Truncate with an ellipsis when over the limit. */
function truncate(value: string, limit: number): string {
  if (value.length <= limit) return value
  return `${value.slice(0, Math.max(0, limit - 3))}...`
}

/** Read and parse one instruction file into a row, or explain why not. */
async function readInstruction(
  instructionPath: string,
  name: string,
  dir: string | null,
  spec: RootSpec,
  linked: boolean,
): Promise<{ row: ScanRow } | { warning: string }> {
  let text: string
  try {
    text = await readFile(instructionPath, 'utf8')
  } catch (error) {
    return { warning: `Cannot read ${instructionPath}: ${describeError(error)}` }
  }

  const parsed = parseFrontmatter(text)
  const description = oneLine(parsed.data['description'])
  if (description === '') {
    return { warning: `Skipping ${instructionPath}: frontmatter description is missing or empty` }
  }

  const invocation = invocationOf(parsed.data)
  if (!invocation.valid) {
    return {
      warning: `Skipping ${instructionPath}: unreadable disable-model-invocation or user-invocable value`,
    }
  }

  const whenToUseRaw = oneLine(parsed.data['whenToUse'])
  return {
    row: {
      name,
      description: truncate(description, DESCRIPTION_MAX),
      whenToUse: whenToUseRaw === '' ? null : truncate(whenToUseRaw, DESCRIPTION_MAX),
      path: instructionPath,
      dir,
      source: spec.source,
      category: spec.category,
      rank: spec.rank,
      provider: 'filesystem',
      hasFile: true,
      // Taken from the directory entry instead of resolving the path: `readdir`
      // already reports whether the entry is a link, so a per-file `realpath`
      // only cost a syscall per skill to learn what was already known.
      linked,
      modelInvocable: invocation.modelInvocable,
      userInvocable: invocation.userInvocable,
      workspaceRoot: spec.workspaceRoot,
      workspaceName: spec.workspaceRoot === null ? null : path.basename(spec.workspaceRoot),
      shadowedBy: null,
      root: spec.root,
    },
  }
}

/** Read a frontmatter `name` to recover a bundle whose directory is not legal. */
async function frontmatterName(instructionPath: string): Promise<string> {
  try {
    const parsed = parseFrontmatter(await readFile(instructionPath, 'utf8'))
    const value = parsed.data['name']
    return typeof value === 'string' ? value.trim() : ''
  } catch {
    return ''
  }
}

/** Whether a path is a directory, following a symlink when `linked` is set. */
async function isDirectory(absolute: string, linked: boolean): Promise<boolean> {
  try {
    const info = linked ? await stat(absolute) : await lstat(absolute)
    return info.isDirectory()
  } catch {
    return false
  }
}

/**
 * Inspect one directory entry and read the skill it holds, if any.
 *
 * Returns a row, a warning, or nothing (a plain directory that is not a skill).
 * Written as a single-entry unit so the caller can run many in parallel; the
 * ordering guarantees live in {@link scanRoot}.
 *
 * @param spec - the root being scanned.
 * @param entry - one `readdir` entry of that root.
 */
async function scanEntry(
  spec: RootSpec,
  entry: { name: string; isDirectory(): boolean; isFile(): boolean; isSymbolicLink(): boolean },
): Promise<{ row: ScanRow } | { warning: string } | undefined> {
  // Hidden entries can never be a legal kebab-case name, and `.trash` holds
  // deleted bundles we must not resurrect.
  if (entry.name.startsWith('.')) return undefined
  const absolute = path.join(spec.root, entry.name)
  const link = entry.isSymbolicLink()

  try {
    if (entry.isDirectory() || link) {
      if (!(await isDirectory(absolute, true))) return undefined
      const instructionPath = path.join(absolute, SKILL_FILE)

      // Directory name is the identity; fall back to the declared name.
      let name = entry.name
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
        const declared = await frontmatterName(instructionPath)
        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(declared)) {
          return { warning: `Skipping ${instructionPath}: "${entry.name}" is not a valid kebab-case skill name` }
        }
        name = declared
      }
      // A bundle without a readable instruction file is not a skill at all, and
      // saying so would be noise on every scan; readInstruction reports the real
      // problems once a file exists.
      const info = await stat(instructionPath).catch(() => undefined)
      if (info === undefined || !info.isFile()) return undefined
      return await readInstruction(instructionPath, name, absolute, spec, link)
    }

    if (entry.isFile() && /\.md$/i.test(entry.name)) {
      const bare = entry.name.replace(/\.md$/i, '')
      // A flat `<root>/SKILL.md` is not itself a skill.
      if (bare.toLowerCase() === 'skill') return undefined
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(bare)) {
        return { warning: `Skipping ${absolute}: "${bare}" is not a valid kebab-case skill name` }
      }
      return await readInstruction(absolute, bare, null, spec, false)
    }
    return undefined
  } catch (error) {
    return { warning: `Cannot scan ${absolute}: ${describeError(error)}` }
  }
}

/**
 * Scan one root, one level deep.
 *
 * Entries are inspected concurrently up to {@link SCAN_CONCURRENCY}, then the
 * results are collected **in directory order** so the payload is identical to a
 * serial scan: the caller sorts rows later, but warnings must not reorder between
 * runs, and a stable order makes failures reproducible.
 *
 * @param spec - the root to scan.
 * @returns the discovered rows plus any warnings.
 */
export async function scanRoot(spec: RootSpec): Promise<ScanResult> {
  const rows: ScanRow[] = []
  const warnings: string[] = []

  let entries
  try {
    entries = await readdir(spec.root, { withFileTypes: true })
  } catch (error) {
    // A root that does not exist is the ordinary state of a fresh workspace.
    if (!isMissing(error)) warnings.push(`Cannot read skill root ${spec.root}: ${describeError(error)}`)
    return { rows, warnings }
  }

  // One slot per entry, filled as each finishes; slots keep directory order.
  const results: Array<{ row: ScanRow } | { warning: string } | undefined> = new Array(entries.length)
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
    if ('row' in result) rows.push(result.row)
    else warnings.push(result.warning)
  }

  return { rows, warnings }
}

/** True when an error is a plain ENOENT. */
function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT'
}

/** Readable message from an unknown thrown value. */
export function describeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}
