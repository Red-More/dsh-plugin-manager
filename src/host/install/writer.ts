/**
 * Writing a prepared bundle to disk.
 *
 * Installing is additive: an existing skill directory is never replaced, because
 * silently overwriting a user's hand-edited skill is the one outcome that must
 * not happen. The written SKILL.md is normalized so the harness accepts it —
 * the directory name is the identity, so a disagreeing `name:` is corrected.
 *
 * @module dsh-plugin-manager/host/install/writer
 */

import { mkdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { InstallResult } from '../../shared/types.js'
import { isSkillName } from '../../shared/constants.js'
import { parseFrontmatter, serializeFrontmatter } from '../frontmatter/index.js'
import type { PreparedBundle } from './sources.js'

/** Where a bundle should land. */
export type InstallTarget = 'global' | 'workspace'

/** Input for one install. */
export interface InstallRequest {
  readonly target: InstallTarget
  readonly workspaceRoot: string | null
  readonly name: string
  readonly bundle: PreparedBundle
  readonly dshHome: string
}

/**
 * The skills directory for an install target.
 *
 * @param request - the install request.
 * @returns the absolute directory that will hold the bundle.
 */
export function destinationRoot(request: Pick<InstallRequest, 'target' | 'workspaceRoot' | 'dshHome'>): string {
  if (request.target === 'global') return path.join(request.dshHome, 'skills')
  if (request.workspaceRoot === null) throw new Error('install: a workspace install needs a workspace')
  return path.join(request.workspaceRoot, '.dsh', 'skills')
}

/**
 * Normalize the bundle's SKILL.md: force the directory name as `name` and make
 * sure a description survives, so the harness does not silently drop the result.
 *
 * @param files - the prepared bundle files.
 * @param name - the destination skill name.
 * @returns the rewritten file list.
 */
function normalizeSkillFile(files: PreparedBundle['files'], name: string): { files: PreparedBundle['files']; note: string | null } {
  const index = files.findIndex((file) => file.relativePath === 'SKILL.md')
  if (index === -1) throw new Error('install: bundle has no SKILL.md')

  const original = (files[index] as { data: Buffer }).data.toString('utf8')
  const parsed = parseFrontmatter(original)
  const declared = typeof parsed.data['name'] === 'string' ? parsed.data['name'].trim() : ''
  const description = typeof parsed.data['description'] === 'string' ? parsed.data['description'].trim() : ''

  let note: string | null = null
  if (declared !== name) note = `install: rewrote frontmatter name "${declared}" to "${name}"`

  const data: Record<string, unknown> = { ...parsed.data, name }
  if (description === '') data['description'] = `Skill ${name}`

  const rewritten = serializeFrontmatter({ data, body: parsed.body, hasFrontmatter: true })
  const next = [...files]
  next[index] = { relativePath: 'SKILL.md', data: Buffer.from(rewritten, 'utf8') }
  return { files: next, note }
}

/**
 * Write one prepared bundle into a target root.
 *
 * @param request - what to install and where.
 * @returns what was installed or skipped, plus any warnings.
 */
export async function writeBundle(request: InstallRequest): Promise<InstallResult> {
  if (!isSkillName(request.name)) {
    throw new Error('install: name must be kebab-case')
  }

  const root = destinationRoot(request)
  const destination = path.join(root, request.name)
  const existing = await stat(destination).catch(() => undefined)
  if (existing !== undefined) {
    return { installed: [], skipped: [{ name: request.name, reason: 'exists' }], warnings: [] }
  }

  const { files, note } = normalizeSkillFile(request.bundle.files, request.name)
  const warnings = [...request.bundle.warnings]
  if (note !== null) warnings.push(note)

  await mkdir(destination, { recursive: true })
  for (const file of files) {
    // Defend against a crafted archive path that survived validation.
    const target = path.resolve(destination, file.relativePath)
    if (!target.startsWith(path.resolve(destination) + path.sep) && target !== path.resolve(destination)) {
      throw new Error(`install: refusing to write outside the bundle: ${file.relativePath}`)
    }
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, file.data)
  }

  return {
    installed: [{ name: request.name, path: path.join(destination, 'SKILL.md') }],
    skipped: [],
    warnings,
  }
}
