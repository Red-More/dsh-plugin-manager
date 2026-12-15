/**
 * Writing, deleting and copying agent cards.
 *
 * All card files are plain markdown with frontmatter, so the writer reuses the
 * skill module's frontmatter serializer instead of inventing a second format.
 *
 * Three policies are inherited from how skills are written here:
 *
 * - **deleting moves, never destroys**: a removed card lands in a sibling
 *   `.trash` directory, because a role someone spent time writing is not ours to
 *   delete outright;
 * - **external homes are never rewritten**: a card read from `.claude/agents`
 *   can be copied into the user's own directory, but writing back would edit
 *   another tool's configuration;
 * - **names are identities**: the file stem is the card name, so a rename is a
 *   delete plus a create rather than a field edit.
 *
 * @module dsh-plugin-manager/host/agents/store
 */

import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { AGENT_BODY_MAX, AGENT_FILE, isAgentName } from '../../shared/agent-constants.js'
import type { AgentCard, AgentCategory } from '../../shared/agent-types.js'
import { serializeFrontmatter } from '../frontmatter/index.js'
import type { AgentCatalog } from './catalog.js'
import { formatModelRoute, parseModelRoute } from './parse-card.js'
import { writableRootFor, type AgentRootInput } from './roots.js'

/** One card to write. */
export interface AgentDraft {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string | undefined
  /** `provider/model`, or empty to follow the delegating agent. */
  readonly model?: string | undefined
  readonly team?: boolean | undefined
  /** Comma-separated member names, for a team card. */
  readonly members?: string | undefined
  readonly body: string
}

/** What a write produced. */
export interface AgentWriteResult {
  readonly name: string
  readonly path: string
  readonly root: string
}

/** What a delete produced. */
export interface AgentDeleteResult {
  readonly name: string
  /** Where the card was moved, or what link was removed. */
  readonly trashed: string
  /** True when the card was a link and only the link was removed. */
  readonly unlinked: boolean
}

/** What a copy produced. */
export interface AgentCopyResult {
  readonly name: string
  readonly path: string
}

/** What the store needs. */
export interface AgentStoreDeps {
  readonly dshHome: string
  readonly catalog: AgentCatalog
  /** Resolve the root a write targets. */
  readonly rootFor: (scope: AgentCategory, workspaceRoot: string | null) => string | null
  readonly warn: (message: unknown) => void
}

/** The store's interface. */
export interface AgentStore {
  save(scope: AgentCategory, workspaceRoot: string | null, draft: AgentDraft): Promise<AgentWriteResult>
  remove(workspaceRoot: string | null, name: string, scope?: AgentCategory): Promise<AgentDeleteResult>
  copy(workspaceRoot: string | null, name: string, scope: AgentCategory): Promise<AgentCopyResult>
}

/**
 * Build the frontmatter map for a draft.
 *
 * Only fields the user actually filled in are written, so the resulting file
 * stays readable and an absent key keeps its documented default.
 *
 * @param draft - the requested card.
 * @returns the frontmatter data to serialize.
 */
export function draftFrontmatter(draft: AgentDraft): Record<string, unknown> {
  const data: Record<string, unknown> = {
    name: draft.name,
    description: draft.description,
  }
  const whenToUse = draft.whenToUse?.trim() ?? ''
  if (whenToUse !== '') data['whenToUse'] = whenToUse

  const model = formatModelRoute(parseModelRoute(draft.model).route)
  if (model !== '') data['model'] = model

  if (draft.team === true) {
    data['team'] = true
    const members = (draft.members ?? '')
      .split(',')
      .map((member) => member.trim())
      .filter((member) => member !== '')
    if (members.length > 0) data['members'] = members.join(', ')
  }
  return data
}

/**
 * Validate a draft before anything touches disk.
 *
 * @param draft - the requested card.
 * @throws when a required field is missing or a value cannot be represented.
 */
export function assertDraft(draft: AgentDraft): void {
  if (!isAgentName(draft.name)) throw new Error('子智能体名字必须是 kebab-case（小写字母、数字、连字符）')
  if (draft.description.trim() === '') throw new Error('描述不能为空——它是主模型选择角色时唯一能看到的文字')
  if (draft.body.trim() === '') throw new Error('提示词正文不能为空')
  if (Buffer.byteLength(draft.body, 'utf8') > AGENT_BODY_MAX) {
    throw new Error(`提示词正文超过 ${AGENT_BODY_MAX} 字节上限`)
  }
  const route = parseModelRoute(draft.model)
  if (route.warning !== null) throw new Error(route.warning)
}

/** Locate one card in the catalog. */
function requireCard(cards: readonly AgentCard[], name: string): AgentCard {
  const card = cards.find((candidate) => candidate.name === name && candidate.shadowedBy === null)
  if (card === undefined) throw new Error(`未找到子智能体 "${name}"`)
  return card
}

/**
 * Create the write side of the agent module.
 *
 * @param deps - homes, catalog and the root policy.
 * @returns the store.
 */
export function createAgentStore(deps: AgentStoreDeps): AgentStore {
  /** The file path a new card occupies, and whether it may be replaced. */
  const targetOf = (root: string, name: string): string => path.join(root, `${name}.md`)

  return {
    async save(scope, workspaceRoot, draft) {
      assertDraft(draft)
      const root = deps.rootFor(scope, workspaceRoot)
      if (root === null) {
        throw new Error(scope === 'workspace' ? '没有可用工作区，无法保存到工作区' : '没有配置 DSH 主目录，无法保存到全局')
      }

      await mkdir(root, { recursive: true })
      const target = targetOf(root, draft.name)

      // Editing means "write exactly this", so an existing file at the same name
      // is replaced. Anything else would make renaming a card impossible.
      const text = serializeFrontmatter({
        data: draftFrontmatter(draft),
        body: `\n${draft.body.trim()}\n`,
        hasFrontmatter: true,
      })
      await writeFile(target, text, 'utf8')
      deps.catalog.invalidate()
      return { name: draft.name, path: target, root }
    },

    async remove(workspaceRoot, name, scope) {
      const cards = await deps.catalog.cardsFor(workspaceRoot)
      const card = requireCard(cards, name)

      if (!card.bodyWritable) {
        throw new Error(`"${card.name}" 来自外部目录（${card.source}），这里不能删除；请改用「复制到我的目录」`)
      }

      const target = card.dir ?? card.path
      // A bundle directory holds exactly one card file; a flat card is that file.
      const source = card.dir === null ? card.path : target

      // Deleting moves the card into a sibling `.trash` folder, never destroys it.
      const trash = path.join(path.dirname(source), '.trash')
      await mkdir(trash, { recursive: true })
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const base = card.dir === null ? card.name : path.basename(source)
      const moved = path.join(trash, `${base}-${stamp}`)
      await rename(source, moved)

      // A parent bundle directory left empty after the move is noise.
      if (card.dir !== null) {
        await rm(card.dir, { recursive: false, force: true }).catch(() => undefined)
      }
      deps.catalog.invalidate()
      return { name: card.name, trashed: moved, unlinked: false }
    },

    async copy(workspaceRoot, name, scope) {
      const cards = await deps.catalog.cardsFor(workspaceRoot)
      const card = requireCard(cards, name)

      const root = deps.rootFor(scope, workspaceRoot)
      if (root === null) {
        throw new Error(scope === 'workspace' ? '没有可用工作区，无法复制到工作区' : '没有配置 DSH 主目录，无法复制到全局')
      }

      const raw = await readFile(card.path, 'utf8')
      const { parseFrontmatter } = await import('../frontmatter/index.js')
      const parsed = parseFrontmatter(raw)

      await mkdir(root, { recursive: true })
      const target = targetOf(root, card.name)
      if (existsSync(target)) throw new Error(`"${card.name}" already exists in the destination; delete it or rename first`)

      const data: Record<string, unknown> = { ...parsed.data, name: card.name }
      const text = serializeFrontmatter({ data, body: parsed.body, hasFrontmatter: true })
      await writeFile(target, text, 'utf8')
      deps.catalog.invalidate()
      return { name: card.name, path: target }
    },
  }
}

/** Re-export so the route layer can type the root policy once. */
export type { AgentRootInput }
export { writableRootFor, AGENT_FILE }
