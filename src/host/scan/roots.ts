/**
 * Skill root resolution.
 *
 * The harness discovers skills from a fixed set of directories, and which
 * directory a skill came from decides both its precedence and the UI bucket.
 * This module owns that table so the scanner and the UI cannot disagree.
 *
 * @module dsh-plugin-manager/host/scan/roots
 */

import path from 'node:path'
import { SOURCE_CATEGORY, SOURCE_RANK, type SkillCategory, type SkillSource } from '../../shared/types.js'

/** One scannable root. */
export interface RootSpec {
  readonly source: SkillSource
  readonly category: SkillCategory
  readonly rank: number
  readonly root: string
  readonly workspaceRoot: string | null
}

/** Inputs for resolving the root list. */
export interface RootInput {
  readonly dshHome: string | null
  readonly agentsHome: string | null
  readonly customSkillDirs: readonly string[]
  /** Harness-owned skill roots (preset skills, bundled root), scanned as builtin. */
  readonly builtinSkillDirs?: readonly string[] | undefined
  /** The workspace being viewed; its own skill folders rank first. */
  readonly workspaceRoot: string | null
}

/** Build one spec, deriving category and rank from the source table. */
function makeSpec(source: SkillSource, root: string, workspaceRoot: string | null): RootSpec {
  return {
    source,
    category: SOURCE_CATEGORY[source],
    rank: SOURCE_RANK[source],
    root: path.resolve(root),
    workspaceRoot,
  }
}

/**
 * Resolve the ordered root list for one workspace.
 *
 * Ordering is by rank, which is also the precedence order for duplicate names.
 * Identical `(source, root)` pairs collapse so a directory configured twice is
 * scanned once.
 *
 * @param input - the configured homes and the workspace in view.
 * @returns the roots to scan, lowest rank first.
 */
export function resolveRoots(input: RootInput): RootSpec[] {
  const specs: RootSpec[] = []
  const seen = new Set<string>()

  const push = (spec: RootSpec): void => {
    const key = `${spec.source}\u0000${spec.root}`
    if (seen.has(key)) return
    seen.add(key)
    specs.push(spec)
  }

  // A root the harness owns (a preset's skills directory) is builtin even when
  // the same path was also configured as a custom directory: collect the
  // builtin set first so the custom loop cannot give it a second, lower bucket.
  const builtinRoots: string[] = []
  const builtinSeen = new Set<string>()
  for (const dir of input.builtinSkillDirs ?? []) {
    if (typeof dir !== 'string' || dir.trim() === '') continue
    const resolved = path.resolve(dir.trim())
    if (builtinSeen.has(resolved)) continue
    builtinSeen.add(resolved)
    builtinRoots.push(resolved)
  }

  if (input.workspaceRoot !== null && input.workspaceRoot !== '') {
    push(makeSpec('workspace-dsh', path.join(input.workspaceRoot, '.dsh', 'skills'), input.workspaceRoot))
    push(makeSpec('workspace-agents', path.join(input.workspaceRoot, '.agents', 'skills'), input.workspaceRoot))
  }
  for (const dir of input.customSkillDirs) {
    if (typeof dir !== 'string' || dir.trim() === '') continue
    if (builtinSeen.has(path.resolve(dir.trim()))) continue
    push(makeSpec('custom', dir.trim(), null))
  }
  if (input.dshHome !== null && input.dshHome !== '') {
    push(makeSpec('global-dsh', path.join(input.dshHome, 'skills'), null))
  }
  if (input.agentsHome !== null && input.agentsHome !== '') {
    push(makeSpec('global-agents', path.join(input.agentsHome, 'skills'), null))
  }
  for (const dir of builtinRoots) {
    push(makeSpec('builtin', dir, null))
  }

  specs.sort((a, b) => a.rank - b.rank || a.root.localeCompare(b.root))
  return specs
}

/**
 * Find the project root for a workspace: the nearest ancestor that contains a
 * `.git` entry, falling back to the workspace itself.
 *
 * @param workspaceRoot - the directory in view.
 * @returns the project root, or the input when no marker is found.
 */
export async function resolveProjectRoot(workspaceRoot: string): Promise<string> {
  if (typeof workspaceRoot !== 'string' || workspaceRoot === '') return ''
  const { stat } = await import('node:fs/promises')
  const start = path.resolve(workspaceRoot)

  const exists = async (candidate: string): Promise<boolean> => {
    try {
      await stat(candidate)
      return true
    } catch {
      return false
    }
  }

  let cursor = start
  for (let depth = 0; depth < 64; depth += 1) {
    if (await exists(path.join(cursor, '.git'))) return cursor
    const parent = path.dirname(cursor)
    if (parent === cursor) break
    cursor = parent
  }
  return start
}
