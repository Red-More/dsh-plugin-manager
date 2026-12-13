/**
 * Turning a remote or local source into a skill bundle in memory.
 *
 * Each source type produces the same thing — a list of files rooted at the skill
 * directory — so the writer that puts them on disk has exactly one shape to
 * handle and the three paths cannot drift apart.
 *
 * @module dsh-plugin-manager/host/install/sources
 */

import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { FOLDER_INSTALL_LIMITS, ZIP_LIMITS } from '../../shared/constants.js'
import { readZip } from '../archive/zip.js'

/** One file destined for the bundle, relative to its root. */
export interface BundleFile {
  readonly relativePath: string
  readonly data: Buffer
}

/** A prepared bundle: its files plus the SKILL.md source. */
export interface PreparedBundle {
  readonly files: readonly BundleFile[]
  /** Archive-relative path the SKILL.md came from, for reporting. */
  readonly source: string
  readonly warnings: readonly string[]
}

const SKILL_FILE = 'SKILL.md'

/**
 * Prepare a bundle from a ZIP archive.
 *
 * The shallowest `SKILL.md` wins: archives are often produced by zipping the
 * containing folder, so the real bundle can sit one level down. Its siblings are
 * carried along; files outside that directory belong to some other skill.
 *
 * @param buffer - the archive bytes.
 * @returns the prepared bundle.
 */
export function prepareFromZip(buffer: Buffer): PreparedBundle {
  const entries = readZip(buffer, ZIP_LIMITS)
  const warnings: string[] = []

  const candidates = entries
    .filter((entry) => path.posix.basename(entry.path) === SKILL_FILE)
    .sort((a, b) => a.path.split('/').length - b.path.split('/').length)
  const chosen = candidates[0]
  if (chosen === undefined) throw new Error('install: the archive contains no SKILL.md')

  if (candidates.length > 1) {
    warnings.push(
      `install: the archive contains ${candidates.length} SKILL.md files; installed the shallowest at ${chosen.path}`,
    )
  }

  const prefix = chosen.path.slice(0, chosen.path.length - SKILL_FILE.length)
  const files = entries
    .filter((entry) => entry.path.startsWith(prefix))
    .map((entry) => ({ relativePath: entry.path.slice(prefix.length), data: entry.data }))
    .filter((file) => file.relativePath !== '')

  return { files, source: chosen.path, warnings }
}

/**
 * Prepare a bundle from a directory on the host.
 *
 * The directory either is a bundle (holds SKILL.md) or holds exactly one child
 * bundle, which covers the common "downloaded a repo folder" case.
 *
 * @param folderPath - an absolute host directory.
 * @returns the prepared bundle.
 */
export async function prepareFromFolder(folderPath: string): Promise<PreparedBundle> {
  const info = await stat(folderPath).catch(() => undefined)
  if (info === undefined || !info.isDirectory()) {
    throw new Error(`install: cannot read folder ${folderPath}`)
  }

  let root = path.resolve(folderPath)
  const direct = path.join(root, SKILL_FILE)
  const hasDirect = await stat(direct).then((s) => s.isFile()).catch(() => false)
  if (!hasDirect) {
    const children = (await readdir(root, { withFileTypes: true })).filter(
      (entry) => entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules',
    )
    const bundles = children.filter(async (entry) => entry.isDirectory())
    const found: string[] = []
    for (const entry of bundles) {
      const candidate = path.join(root, entry.name, SKILL_FILE)
      if (await stat(candidate).then((s) => s.isFile()).catch(() => false)) found.push(entry.name)
    }
    if (found.length === 0) throw new Error(`install: ${folderPath} contains no SKILL.md`)
    if (found.length > 1) {
      throw new Error(`install: ${folderPath} contains ${found.length} skill bundles; point at one of them`)
    }
    root = path.join(root, found[0] as string)
  }

  const files: BundleFile[] = []
  const warnings: string[] = []
  let total = 0

  const walk = async (current: string, prefix: string): Promise<void> => {
    const entries = await readdir(current, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.name.startsWith('.')) continue
      const absolute = path.join(current, entry.name)
      const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`
      if (entry.isDirectory()) {
        await walk(absolute, relative)
        continue
      }
      if (!entry.isFile()) continue
      const info = await stat(absolute)
      total += info.size
      if (files.length + 1 > FOLDER_INSTALL_LIMITS.maxFiles) {
        throw new Error(`install: folder has more than ${FOLDER_INSTALL_LIMITS.maxFiles} files`)
      }
      if (total > FOLDER_INSTALL_LIMITS.maxBytes) {
        throw new Error(`install: folder exceeds the ${FOLDER_INSTALL_LIMITS.maxBytes} byte limit`)
      }
      files.push({ relativePath: relative, data: await readFile(absolute) })
    }
  }

  await walk(root, '')
  if (!files.some((file) => file.relativePath === SKILL_FILE)) {
    throw new Error(`install: ${root} has no SKILL.md at its root`)
  }
  return { files, source: root, warnings }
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
    warnings.push(`install: could not list sibling files (${error instanceof Error ? error.message : String(error)})`)
  }

  return { files, source: `github:${location.owner}/${location.repo}/${location.skillDir}`, warnings }
}
