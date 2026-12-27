/**
 * Rule discovery.
 *
 * Three questions are answered here and nowhere else: which directories are in
 * scope, which files in them are rules, and in which order the model sees them.
 *
 * Scope has two halves that exist for different reasons:
 *
 * - the **chain** — the session's own directory and its ancestors up to the git
 *   root — is in scope from the first step, because a rule someone put above
 *   the working directory was meant for everything below it;
 * - **touched** directories are anywhere else in the repository, and enter
 *   scope only once a file under them is mentioned or read, written or edited.
 *   A monorepo's module rules must not leak into an unrelated module's session
 *   just because both live in the same repository.
 *
 * Order is broadest first (global, then the git root, then each level down to
 * the session directory), so "more specific rules take precedence" is a
 * property of the text rather than a sentence the model has to interpret.
 *
 * @module dsh-plugin-manager/host/rules/discover
 */

import { lstat, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import {
  RULES_DIR_NAME,
  RULES_MAX_NESTING,
  RULES_PROJECT_DIR,
  RULES_SINGLE_FILES,
  RULES_TRASH_DIR,
} from '../../shared/rules-constants.js'
import type { RuleActivation, RuleOrigin } from '../../shared/rules-types.js'

/** One rule file that exists on disk, before it is read. */
export interface RuleFileRef {
  /** Absolute path of the rule file. */
  readonly path: string
  /** The directory whose rules this file belongs to. */
  readonly scopeDir: string
  readonly origin: RuleOrigin
  readonly activation: RuleActivation
  /** The path the model and the panel see. */
  readonly displayPath: string
  /** The file itself is a symlink. */
  readonly linked: boolean
}

/** Readable message from an unknown thrown value. */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Whether an error is a plain ENOENT. */
function isMissing(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const code = (error as { code?: unknown }).code
  // A touched path can be a file, and listing `file/.dsh/rules` fails with
  // ENOTDIR rather than ENOENT; both mean "no rules here".
  return code === 'ENOENT' || code === 'ENOTDIR'
}

/** Whether a path exists, whatever kind of entry it is. */
async function exists(target: string): Promise<boolean> {
  try {
    await lstat(target)
    return true
  } catch {
    return false
  }
}

/** Whether a path is a directory, following a symlink. */
async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isDirectory()
  } catch {
    return false
  }
}

/** Whether a path is a regular file, following a symlink. */
async function isFile(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isFile()
  } catch {
    return false
  }
}

/** A path with POSIX separators, which is what the model reads. */
function posix(value: string): string {
  return value.split(path.sep).join('/')
}

/**
 * The path a rule is shown under.
 *
 * Project rules are named relative to the git root so the model can relate them
 * to the paths it works with; a global rule is abbreviated against the home
 * directory, and anything outside both stays absolute.
 */
export function displayPathOf(filePath: string, projectRoot: string | null): string {
  if (projectRoot !== null) {
    const relative = path.relative(projectRoot, filePath)
    if (relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)) return posix(relative)
  }
  const home = homedir()
  const fromHome = path.relative(home, filePath)
  if (fromHome !== '' && !fromHome.startsWith('..') && !path.isAbsolute(fromHome)) return `~/${posix(fromHome)}`
  return posix(filePath)
}

/**
 * Find the git root above a directory.
 *
 * @param cwd - the directory to search from.
 * @returns the repository root, or null when the directory is not in one.
 */
export async function findGitRoot(cwd: string): Promise<string | null> {
  let cursor = path.resolve(cwd)
  for (;;) {
    if (await exists(path.join(cursor, '.git'))) return cursor
    const parent = path.dirname(cursor)
    if (parent === cursor) return null
    cursor = parent
  }
}

/**
 * The directories between a repository root and a directory, root first.
 *
 * @param projectRoot - the repository root, or null when there is none.
 * @param cwd - the directory the session works in.
 * @returns the chain, broadest first; just `cwd` outside a repository.
 */
export function chainOf(projectRoot: string | null, cwd: string): string[] {
  const target = path.resolve(cwd)
  if (projectRoot === null) return [target]
  const root = path.resolve(projectRoot)
  const relative = path.relative(root, target)
  // A directory outside the repository has no chain to walk: its own rules and
  // nothing above them are what the user pointed the session at.
  if (relative.startsWith('..') || path.isAbsolute(relative)) return [target]

  const chain = [root]
  let cursor = root
  for (const segment of relative.split(path.sep)) {
    if (segment === '' || segment === '.') continue
    cursor = path.join(cursor, segment)
    chain.push(cursor)
  }
  return chain
}

/**
 * The directories between a repository root and a touched file, nearest first.
 *
 * A touched file brings in the rules of its own directory and of every
 * directory above it up to the root: a module's rules are usually declared at
 * the module root, not next to each file.
 *
 * @param projectRoot - the repository root, or null when there is none.
 * @param filePath - the mentioned or read file.
 * @returns the directories, nearest first; empty when the file is outside the repository.
 */
export function ancestorsOfTouched(projectRoot: string | null, filePath: string): string[] {
  if (projectRoot === null) return []
  const root = path.resolve(projectRoot)
  const start = path.dirname(path.resolve(filePath))
  const relative = path.relative(root, start)
  if (relative.startsWith('..') || path.isAbsolute(relative)) return []

  const dirs: string[] = []
  let cursor = start
  for (;;) {
    dirs.push(cursor)
    if (cursor === root) break
    const parent = path.dirname(cursor)
    if (parent === cursor) break
    cursor = parent
  }
  return dirs
}

/**
 * Read every markdown file under a rules directory.
 *
 * Hidden entries and the trash directory are skipped: a deleted rule must not
 * come back, and a dotfile inside a rules directory is never a rule.
 *
 * @param rulesDir - the directory to read.
 * @param level - how many folders below the rules directory have been entered;
 *   the rules directory itself is level zero.
 * @returns absolute file paths, in a stable order.
 */
async function readRulesDir(rulesDir: string, level: number): Promise<string[]> {
  let entries
  try {
    entries = await readdir(rulesDir, { withFileTypes: true })
  } catch (error) {
    // A missing rules directory is the ordinary state of most directories.
    if (!isMissing(error)) throw error
    return []
  }

  const files: string[] = []
  const directories: string[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === RULES_TRASH_DIR) continue
    const full = path.join(rulesDir, entry.name)
    if (entry.isDirectory()) directories.push(full)
    else if (entry.isSymbolicLink()) {
      if (await isDirectory(full)) directories.push(full)
      else if (/\.md$/i.test(entry.name) && (await isFile(full))) files.push(full)
    } else if (entry.isFile() && /\.md$/i.test(entry.name)) files.push(full)
  }

  files.sort((a, b) => a.localeCompare(b))
  directories.sort((a, b) => a.localeCompare(b))
  for (const directory of directories) {
    // A file three folders below the rules directory is the deepest one that
    // counts, so a fourth folder holds no rules.
    if (level >= RULES_MAX_NESTING) continue
    files.push(...(await readRulesDir(directory, level + 1)))
  }
  return files
}

/** Build one reference, resolving whether the file itself is a link. */
async function refOf(
  filePath: string,
  scopeDir: string,
  origin: RuleOrigin,
  activation: RuleActivation,
  projectRoot: string | null,
): Promise<RuleFileRef> {
  let linked = false
  try {
    linked = (await lstat(filePath)).isSymbolicLink()
  } catch {
    // A file that vanished between listing and inspection is simply not a rule.
  }
  return {
    path: filePath,
    scopeDir,
    origin,
    activation,
    displayPath: displayPathOf(filePath, projectRoot),
    linked,
  }
}

/**
 * Collect the rules one project directory declares.
 *
 * @param directory - the directory whose `.dsh/rules` and single files to read.
 * @param activation - how this directory entered scope.
 * @param projectRoot - the repository root, for display paths.
 * @returns the rule files, directory rules before single files.
 */
export async function projectRulesIn(
  directory: string,
  activation: RuleActivation,
  projectRoot: string | null,
): Promise<RuleFileRef[]> {
  const refs: RuleFileRef[] = []
  const rulesDir = path.join(directory, RULES_PROJECT_DIR, RULES_DIR_NAME)
  for (const filePath of await readRulesDir(rulesDir, 0)) {
    refs.push(await refOf(filePath, directory, 'project', activation, projectRoot))
  }
  for (const name of RULES_SINGLE_FILES) {
    const filePath = path.join(directory, name)
    if (!(await isFile(filePath))) continue
    refs.push(await refOf(filePath, directory, 'project', activation, projectRoot))
  }
  return refs
}

/**
 * Collect the global rules.
 *
 * @param globalDir - the configured global rules directory.
 * @returns the rule files, in a stable order.
 */
export async function globalRulesIn(globalDir: string): Promise<RuleFileRef[]> {
  const refs: RuleFileRef[] = []
  for (const filePath of await readRulesDir(globalDir, 0)) {
    refs.push(await refOf(filePath, globalDir, 'global', 'chain', null))
  }
  return refs
}

/**
 * Collect every rule in scope for one session directory.
 *
 * @param options.globalDir - the global rules directory.
 * @param options.cwd - the session's directory.
 * @param options.touchedPaths - files and directories a prompt mentioned or a
 *   tool read, written or edited; each brings in its own directory and every
 *   directory above it up to the repository root.
 * @returns the rule files in load order, plus the repository root that was used.
 */
export async function discoverRules(options: {
  globalDir: string
  cwd: string
  touchedPaths?: readonly string[]
}): Promise<{ refs: RuleFileRef[]; projectRoot: string | null; warnings: string[] }> {
  const warnings: string[] = []
  const refs: RuleFileRef[] = []

  try {
    refs.push(...(await globalRulesIn(options.globalDir)))
  } catch (error) {
    warnings.push(`Cannot read the global rules directory ${options.globalDir}: ${describeError(error)}`)
  }

  const projectRoot = await findGitRoot(options.cwd)
  const chain = chainOf(projectRoot, options.cwd)
  const inChain = new Set(chain.map((dir) => path.resolve(dir)))

  for (const directory of chain) {
    try {
      refs.push(...(await projectRulesIn(directory, 'chain', projectRoot)))
    } catch (error) {
      warnings.push(`Cannot read the rules of ${directory}: ${describeError(error)}`)
    }
  }

  // A touched directory that is also on the chain was already loaded. What is
  // left is appended after the chain, shallowest first, so a broader rule still
  // precedes a narrower one inside the frame.
  const touchedCandidates = new Set<string>()
  for (const touchedPath of options.touchedPaths ?? []) {
    const absolute = path.resolve(touchedPath)
    // Whether the touched path is a file or a directory is not re-derived here:
    // both readings are offered and the one that does not exist yields nothing.
    touchedCandidates.add(absolute)
    touchedCandidates.add(path.dirname(absolute))
    for (const dir of ancestorsOfTouched(projectRoot, absolute)) touchedCandidates.add(dir)
  }
  const touched = [...touchedCandidates]
    .filter((dir) => !inChain.has(dir))
    .sort((a, b) => {
      const depth = a.split(path.sep).length - b.split(path.sep).length
      return depth === 0 ? a.localeCompare(b) : depth
    })
  for (const directory of touched) {
    try {
      refs.push(...(await projectRulesIn(directory, 'touched', projectRoot)))
    } catch (error) {
      warnings.push(`Cannot read the rules of ${directory}: ${describeError(error)}`)
    }
  }

  return { refs, projectRoot, warnings }
}
