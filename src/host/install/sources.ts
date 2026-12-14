/**
 * Turning a remote or local source into skill bundles in memory.
 *
 * A source is no longer assumed to hold exactly one skill: the folder a user
 * picks is often a collection (`skills/<name>/SKILL.md`), and a ZIP made by
 * zipping a workspace has the same shape. So a source is first **scanned** —
 * which finds every `SKILL.md` at any depth and partitions the files between the
 * bundles — and only then **prepared**, one bundle at a time.
 *
 * A folder and an archive share one tree representation, so the scan and the
 * partition cannot drift apart between the two source types.
 *
 * @module dsh-plugin-manager/host/install/sources
 */

import { lstat, readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import {
  DETECT_MAX_DEPTH,
  DETECT_SKIP_DIRS,
  FOLDER_INSTALL_LIMITS,
  ZIP_LIMITS,
  isSkillName,
} from '../../shared/constants.js'
import type { DetectedSkill } from '../../shared/types.js'
import { readZip } from '../archive/zip.js'
import { parseFrontmatter } from '../frontmatter/index.js'

/** One file destined for the bundle, relative to its root. */
export interface BundleFile {
  readonly relativePath: string
  readonly data: Buffer
}

/** A prepared bundle: its files plus the SKILL.md source. */
export interface PreparedBundle {
  readonly files: readonly BundleFile[]
  /** Where the bundle came from, for reporting. */
  readonly source: string
  readonly warnings: readonly string[]
}

/** What one source turned out to contain, before anything is written. */
export interface SourceScan {
  readonly skills: readonly DetectedSkill[]
  readonly warnings: readonly string[]
  /** The root the scan started from, for display. */
  readonly source: string
}

/**
 * A source that can be scanned once and then prepared bundle by bundle.
 *
 * Preparing re-reads only the files belonging to the chosen root, so installing
 * four skills out of one folder walks that folder once, not four times.
 */
export interface SkillSource {
  /** Where the scan starts, for display and error messages. */
  readonly root: string
  /** Every skill this source holds. */
  scan(): Promise<SourceScan>
  /**
   * Read one bundle.
   *
   * @param sourcePath - the `dir` the scan reported for that skill (`''` when the
   *   source root is itself the bundle).
   */
  prepare(sourcePath: string): Promise<PreparedBundle>
}

const SKILL_FILE = 'SKILL.md'

/** Name of the file every bundle is identified by, exported for the routes. */
export { SKILL_FILE }

/** One file of the scanned tree. */
interface TreeFile {
  /** Posix path relative to the scanned root; never `''`. */
  readonly path: string
  readonly size: number
  /** Bytes, when the tree came from an archive that is already in memory. */
  readonly data: Buffer | null
  /** Absolute host path, when the tree came from disk. */
  readonly absolute: string | null
}

/** Whether a directory name must not be descended into. */
function isSkippedDir(name: string): boolean {
  if (name.startsWith('.')) return true
  return DETECT_SKIP_DIRS.includes(name)
}

/** True when `child` sits inside `parent`, or is `parent` itself. */
function within(parent: string, child: string): boolean {
  if (parent === '') return true
  return child === parent || child.startsWith(`${parent}/`)
}

/** Join two posix fragments, tolerating an empty prefix. */
function joinPosix(prefix: string, name: string): string {
  return prefix === '' ? name : `${prefix}/${name}`
}

/** The directory an entry belongs to (`''` at the root). */
function parentOf(filePath: string): string {
  const index = filePath.lastIndexOf('/')
  return index === -1 ? '' : filePath.slice(0, index)
}

/** Normalize arbitrary text into a legal skill name. */
export function toSkillName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Readable message from an unknown thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Read the bytes of one tree entry. */
async function readTreeFile(file: TreeFile): Promise<Buffer> {
  if (file.data !== null) return file.data
  if (file.absolute === null) throw new Error(`install: no readable source for ${file.path}`)
  return readFile(file.absolute)
}

/** Walk a host folder, skipping the trees that never hold a skill. */
async function walkFolder(folderPath: string): Promise<TreeFile[]> {
  const files: TreeFile[] = []
  const visited = new Set<string>()
  let total = 0

  const walk = async (absolute: string, prefix: string, depth: number): Promise<void> => {
    const resolved = path.resolve(absolute).toLowerCase()
    // A symlinked directory can point back at an ancestor; visiting each real
    // path once is what keeps such a cycle from hanging the scan.
    if (visited.has(resolved)) return
    visited.add(resolved)

    const entries = await readdir(absolute, { withFileTypes: true }).catch(() => undefined)
    if (entries === undefined) return

    for (const entry of entries) {
      const childAbsolute = path.join(absolute, entry.name)
      const childPrefix = joinPosix(prefix, entry.name)
      const descend = async (): Promise<void> => {
        if (depth >= DETECT_MAX_DEPTH) return
        if (isSkippedDir(entry.name)) return
        await walk(childAbsolute, childPrefix, depth + 1)
      }

      if (entry.isDirectory()) {
        await descend()
        continue
      }
      if (entry.isSymbolicLink()) {
        // A skill folder is commonly a link, so links are followed; whether the
        // target is a directory decides what to do with it.
        const info = await stat(childAbsolute).catch(() => undefined)
        if (info?.isDirectory() === true) {
          await descend()
          continue
        }
        if (info?.isFile() !== true) continue
      } else if (!entry.isFile()) {
        continue
      }

      const info = await stat(childAbsolute).catch(() => undefined)
      if (info === undefined || !info.isFile()) continue
      total += info.size
      if (files.length >= FOLDER_INSTALL_LIMITS.maxFiles) {
        throw new Error(`install: folder has more than ${FOLDER_INSTALL_LIMITS.maxFiles} files`)
      }
      if (total > FOLDER_INSTALL_LIMITS.maxBytes) {
        throw new Error(`install: folder exceeds the ${FOLDER_INSTALL_LIMITS.maxBytes} byte limit`)
      }
      files.push({ path: childPrefix, size: info.size, data: null, absolute: childAbsolute })
    }
  }

  await walk(path.resolve(folderPath), '', 0)
  return files
}

/** Every directory in the tree that holds a `SKILL.md`, shallowest first. */
function bundleRoots(files: readonly TreeFile[]): string[] {
  const roots = new Set<string>()
  for (const file of files) {
    if (path.posix.basename(file.path) !== SKILL_FILE) continue
    roots.add(parentOf(file.path))
  }
  return [...roots].sort((a, b) => {
    const depth = a.split('/').length - b.split('/').length
    return depth !== 0 ? depth : a.localeCompare(b)
  })
}

/**
 * The files of one root, excluding every file that belongs to a nested bundle.
 *
 * Without the exclusion, installing a collection would drag each child skill's
 * notes into its parent, and the parent would arrive with the children's files.
 */
function filesOfRoot(files: readonly TreeFile[], root: string, roots: readonly string[]): TreeFile[] {
  const nested = roots.filter((entry) => entry !== root && within(root, entry))
  return files.filter((file) => {
    if (!within(root, file.path)) return false
    for (const entry of nested) {
      if (file.path.startsWith(`${entry}/`)) return false
    }
    return true
  })
}

/** Describe one detected bundle for the browser. */
async function describeRoot(
  root: string,
  owned: readonly TreeFile[],
  fallbackName: string,
): Promise<{ skill: DetectedSkill; warnings: string[] }> {
  const warnings: string[] = []
  const folder = root === '' ? fallbackName : path.posix.basename(root)
  const directory = toSkillName(folder)
  const instruction = owned.find((file) => file.path === joinPosix(root, SKILL_FILE))

  let declared: string | null = null
  let description = ''
  if (instruction !== undefined) {
    try {
      const parsed = parseFrontmatter((await readTreeFile(instruction)).toString('utf8'))
      const rawName = parsed.data['name']
      if (typeof rawName === 'string') {
        const normalized = toSkillName(rawName)
        if (normalized !== '' && normalized !== directory) declared = normalized
      }
      const rawDescription = parsed.data['description']
      if (typeof rawDescription === 'string') description = rawDescription.replace(/\s+/g, ' ').trim()
    } catch (error) {
      warnings.push(`install: cannot read ${joinPosix(root, SKILL_FILE)}: ${messageOf(error)}`)
    }
  }

  // The directory decides the name, exactly as the harness does; the declared
  // name is only a fallback for a folder whose own name is not a legal one.
  const name = isSkillName(directory) ? directory : declared ?? toSkillName(fallbackName)
  if (!isSkillName(name)) {
    warnings.push(`install: "${root === '' ? '.' : root}" does not yield a kebab-case skill name`)
  }

  return {
    skill: { name, description, dir: root, files: owned.length, declaredName: declared },
    warnings,
  }
}

/** Build a source out of an already-collected tree. */
function sourceOf(root: string, filesPromise: () => Promise<TreeFile[]>, fallbackName: string): SkillSource {
  return {
    root,

    async scan() {
      const files = await filesPromise()
      const roots = bundleRoots(files)
      if (roots.length === 0) return { skills: [], warnings: [], source: root }

      const skills: DetectedSkill[] = []
      const warnings: string[] = []
      const seen = new Map<string, string>()

      for (const candidate of roots) {
        const described = await describeRoot(candidate, filesOfRoot(files, candidate, roots), fallbackName)
        warnings.push(...described.warnings)
        const where = candidate === '' ? '.' : candidate
        const duplicate = seen.get(described.skill.name)
        if (duplicate !== undefined) {
          warnings.push(
            `install: ${described.skill.name} appears twice (${duplicate} and ${where}); only the first is installed`,
          )
          continue
        }
        seen.set(described.skill.name, where)
        skills.push(described.skill)
      }

      return { skills, warnings, source: root }
    },

    async prepare(sourcePath) {
      const files = await filesPromise()
      const roots = bundleRoots(files)
      const wanted = sourcePath === '.' ? '' : sourcePath
      // The request names a root the scan reported, so an arbitrary or escaping
      // path ("../other") can never be prepared: it is simply not in the list.
      if (wanted !== '' && !roots.includes(wanted)) {
        throw new Error(`install: no skill bundle at ${sourcePath === '' ? '.' : sourcePath} under ${root}`)
      }
      const owned = filesOfRoot(files, wanted, roots)
      if (!owned.some((file) => file.path === joinPosix(wanted, SKILL_FILE))) {
        throw new Error(`install: ${sourcePath === '' ? '.' : sourcePath} has no SKILL.md`)
      }
      const prepared = await Promise.all(
        owned.map(async (file) => ({
          relativePath: wanted === '' ? file.path : file.path.slice(wanted.length + 1),
          data: await readTreeFile(file),
        })),
      )
      return {
        files: prepared,
        source: wanted === '' ? root : path.posix.join(root, wanted),
        warnings: [],
      }
    },
  }
}

/**
 * Open a host folder as a skill source.
 *
 * @param folderPath - an absolute host directory.
 * @param hintName - the name a bundle at the folder root falls back to.
 * @returns the source, which scans on demand.
 */
export async function openFolderSource(folderPath: string, hintName?: string): Promise<SkillSource> {
  const info = await stat(folderPath).catch(() => undefined)
  if (info === undefined || !info.isDirectory()) {
    throw new Error(`install: cannot read folder ${folderPath}`)
  }
  const root = path.resolve(folderPath)
  // Walked once per install call: the tree is a snapshot, so a file that changes
  // between the scan and the write cannot make the two disagree about its name.
  let cached: Promise<TreeFile[]> | undefined
  const files = (): Promise<TreeFile[]> => {
    cached ??= walkFolder(root)
    return cached
  }
  return sourceOf(root, files, hintName ?? path.basename(root))
}

/**
 * Open an archive as a skill source.
 *
 * @param buffer - the archive bytes.
 * @param hintName - the name a bundle at the archive root falls back to.
 * @returns the source; the archive is expanded on first use.
 */
export function openZipSource(buffer: Buffer, hintName?: string): SkillSource {
  let cached: Promise<TreeFile[]> | undefined
  const files = (): Promise<TreeFile[]> => {
    cached ??= Promise.resolve(
      readZip(buffer, ZIP_LIMITS).map((entry) => ({
        path: entry.path,
        size: entry.data.length,
        data: entry.data,
        absolute: null,
      })),
    )
    return cached
  }
  return sourceOf(hintName ?? 'archive', files, hintName ?? 'skill')
}

/**
 * Scan a host folder for every skill it holds.
 *
 * @param folderPath - an absolute host directory.
 * @param hintName - the fallback name for a bundle at the folder root.
 * @returns the detected skills, or throws when there is none.
 */
export async function detectInFolder(folderPath: string, hintName?: string): Promise<SourceScan> {
  const source = await openFolderSource(folderPath, hintName)
  const scan = await source.scan()
  if (scan.skills.length === 0) throw new Error(`install: ${folderPath} contains no SKILL.md`)
  return scan
}

/**
 * Scan an archive for every skill it holds.
 *
 * @param buffer - the archive bytes.
 * @param hintName - the fallback name for a bundle at the archive root.
 * @returns the detected skills, or throws when there is none.
 */
export async function detectInZip(buffer: Buffer, hintName?: string): Promise<SourceScan> {
  const scan = await openZipSource(buffer, hintName).scan()
  if (scan.skills.length === 0) throw new Error('install: the archive contains no SKILL.md')
  return scan
}

/**
 * Prepare a bundle from a host folder.
 *
 * Kept as a one-shot helper for callers that know exactly which bundle they
 * want; installing several skills from one folder uses {@link openFolderSource}.
 *
 * @param folderPath - an absolute host directory.
 * @param sourcePath - the bundle root inside it (`''` for the folder itself).
 * @returns the prepared bundle.
 */
export async function prepareFromFolder(folderPath: string, sourcePath = ''): Promise<PreparedBundle> {
  const source = await openFolderSource(folderPath)
  return source.prepare(sourcePath)
}

/**
 * Prepare a bundle from a ZIP archive.
 *
 * @param buffer - the archive bytes.
 * @param sourcePath - the archive-relative bundle root (`''` for the root).
 * @returns the prepared bundle.
 */
export async function prepareFromZip(buffer: Buffer, sourcePath = ''): Promise<PreparedBundle> {
  return openZipSource(buffer).prepare(sourcePath)
}

/** A parsed GitHub location. */
export interface GithubLocation {
  readonly owner: string
  readonly repo: string
  readonly ref: string
  readonly skillDir: string
}

/**
 * Parse a GitHub URL into owner/repo/ref/directory.
 *
 * Accepts `blob` and `tree` URLs pointing at a SKILL.md or its directory, and
 * raw.githubusercontent.com URLs.
 *
 * @param url - the pasted URL.
 * @returns the location, or throws when the URL is not a usable GitHub link.
 */
export function parseGithubUrl(url: string): GithubLocation {
  let parsed: URL
  try {
    parsed = new URL(url.trim())
  } catch {
    throw new Error('install: that is not a valid URL')
  }

  const host = parsed.hostname.toLowerCase()
  const segments = parsed.pathname.split('/').filter((segment) => segment !== '')

  if (host === 'raw.githubusercontent.com') {
    const [owner, repo, ref, ...rest] = segments
    if (owner === undefined || repo === undefined || ref === undefined || rest.length === 0) {
      throw new Error('install: raw URL must look like raw.githubusercontent.com/owner/repo/ref/path')
    }
    const filePath = rest.join('/')
    return { owner, repo, ref, skillDir: path.posix.dirname(filePath) }
  }

  if (host !== 'github.com' && host !== 'www.github.com') {
    throw new Error(`install: unsupported host "${host}": only github.com and raw.githubusercontent.com are accepted`)
  }

  const [owner, repo, kind, ref, ...rest] = segments
  if (owner === undefined || repo === undefined) throw new Error('install: URL must name an owner and a repository')
  if (kind !== 'blob' && kind !== 'tree') {
    throw new Error('install: URL must be a blob or tree link to SKILL.md')
  }
  if (ref === undefined || rest.length === 0) throw new Error('install: URL must name a branch and a path')

  const filePath = rest.join('/')
  const skillDir = filePath.toLowerCase().endsWith('/skill.md')
    ? path.posix.dirname(filePath)
    : filePath
  return { owner, repo: repo.replace(/\.git$/i, ''), ref, skillDir }
}

/** Standard headers for GitHub calls. */
const GITHUB_HEADERS = { 'user-agent': 'dsh-plugin-manager', accept: 'application/vnd.github+json' } as const

/**
 * Scan a GitHub URL for the skill it points at.
 *
 * One URL names one bundle, so detection reports exactly that one skill. Going
 * through the same rule as the local sources (a fetched bundle is a bundle) is
 * what lets the dialog show a GitHub install in the same list as a folder one,
 * instead of growing a separate form for it.
 *
 * @param url - the pasted GitHub URL.
 * @returns the detected skill, or throws when the URL or the fetch is unusable.
 */
export async function detectInGithub(url: string): Promise<SourceScan> {
  if (url.trim() === '') throw new Error('install: no URL was provided')
  const location = parseGithubUrl(url)
  const bundle = await prepareFromGithub(url)
  const parsed = parseFrontmatter(bundle.files[0]?.data.toString('utf8') ?? '')
  const rawName = parsed.data['name']
  const candidate = typeof rawName === 'string' ? toSkillName(rawName) : ''
  // The repository directory is a better suggestion than a declared name that is
  // missing, so it is the fallback; `parseGithubUrl` already decoded the path.
  const folder = path.posix.basename(location.skillDir)
  const name = isSkillName(candidate) ? candidate : toSkillName(folder)
  const rawDescription = parsed.data['description']
  const description = typeof rawDescription === 'string' ? rawDescription.replace(/\s+/g, ' ').trim() : ''

  return {
    source: `github:${location.owner}/${location.repo}/${location.skillDir}`,
    warnings: bundle.warnings,
    skills: [
      {
        name,
        description,
        dir: '',
        files: bundle.files.length,
        declaredName: candidate !== '' && candidate !== name ? candidate : null,
      },
    ],
  }
}

/**
 * Prepare a bundle from GitHub.
 *
 * SKILL.md is fetched from the raw host; sibling files come from the contents
 * API. A failed sibling listing is a warning, not an error: a single-file skill
 * is perfectly valid.
 *
 * @param url - the pasted GitHub URL.
 * @returns the prepared bundle.
 */
export async function prepareFromGithub(url: string): Promise<PreparedBundle> {
  const location = parseGithubUrl(url)
  const warnings: string[] = []
  const rawBase = `https://raw.githubusercontent.com/${location.owner}/${location.repo}/${location.ref}`

  const skillResponse = await fetch(`${rawBase}/${location.skillDir}/SKILL.md`, { headers: GITHUB_HEADERS })
  if (!skillResponse.ok) {
    throw new Error(`install: cannot fetch SKILL.md (HTTP ${skillResponse.status})`)
  }
  const skillText = Buffer.from(await skillResponse.text(), 'utf8')

  const files: BundleFile[] = [{ relativePath: SKILL_FILE, data: skillText }]

  try {
    const listingUrl = `https://api.github.com/repos/${location.owner}/${location.repo}/contents/${location.skillDir}?ref=${encodeURIComponent(location.ref)}`
    const listingResponse = await fetch(listingUrl, { headers: GITHUB_HEADERS })
    if (!listingResponse.ok) {
      warnings.push(`install: could not list sibling files (HTTP ${listingResponse.status}); installed SKILL.md only`)
    } else {
      const listing = (await listingResponse.json()) as unknown
      if (Array.isArray(listing)) {
        for (const entry of listing as Array<Record<string, unknown>>) {
          if (entry['type'] !== 'file') continue
          const name = entry['name']
          if (typeof name !== 'string' || name === SKILL_FILE) continue
          const downloadUrl = entry['download_url']
          if (typeof downloadUrl !== 'string') continue
          const fileResponse = await fetch(downloadUrl, { headers: { 'user-agent': GITHUB_HEADERS['user-agent'] } })
          if (!fileResponse.ok) {
            warnings.push(`install: skipped ${name} (HTTP ${fileResponse.status})`)
            continue
          }
          files.push({ relativePath: name, data: Buffer.from(await fileResponse.arrayBuffer()) })
        }
      }
    }
  } catch (error) {
    warnings.push(`install: could not list sibling files (${messageOf(error)})`)
  }

  return { files, source: `github:${location.owner}/${location.repo}/${location.skillDir}`, warnings }
}
