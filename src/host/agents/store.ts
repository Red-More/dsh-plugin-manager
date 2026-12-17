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
import { mkdir, readFile, rename } from 'node:fs/promises'
import path from 'node:path'
import { AGENT_BODY_MAX, AGENT_FILE, isAgentName } from '../../shared/agent-constants.js'
import type { AgentCard, AgentCategory } from '../../shared/agent-types.js'
import { parseFrontmatter, serializeFrontmatter } from '../frontmatter/index.js'
import { writeDocumentAtomic } from '../store/atomic.js'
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
  /**
   * The path of the card being edited, when this is an edit.
   *
   * Carrying it matters for the bundle spelling (`<name>/AGENT.md`): without it
   * the writer would always create a flat `<name>.md` beside the bundle, which
   * shadows the original and leaves two files for one role. The value must
   * match a card the catalog already scanned, so a client can never redirect a
   * write outside the configured roots.
   */
  readonly existingPath?: string | undefined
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
  readonly catalog: AgentCatalog
  /** Resolve the root a write targets. */
  readonly rootFor: (scope: AgentCategory, workspaceRoot: string | null) => string | null
}

/** The classes of failure the store reports to its callers. */
export type AgentStoreErrorCode = 'invalid' | 'not-found' | 'conflict' | 'read-only' | 'io'

/**
 * A store failure carrying a machine-readable class.
 *
 * Routes map the code to an HTTP status instead of guessing from a message:
 * a missing card is a 404, an external source is forbidden, a draft the user
 * must fix is a 400, and a failed write stays a 500.
 */
export class AgentStoreError extends Error {
  readonly code: AgentStoreErrorCode

  constructor(code: AgentStoreErrorCode, message: string) {
    super(message)
    this.name = 'AgentStoreError'
    this.code = code
  }
}

/**
 * Run one filesystem step, turning a raw I/O failure into an `io` error.
 *
 * The original message is kept (a user needs to know which path or permission
 * failed) but the class says it is the server's problem, not bad user input.
 */
async function io<T>(action: string, step: () => Promise<T>): Promise<T> {
  try {
    return await step()
  } catch (error) {
    if (error instanceof AgentStoreError) throw error
    throw new AgentStoreError('io', `${action}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** The store's interface. */
export interface AgentStore {
  save(scope: AgentCategory, workspaceRoot: string | null, draft: AgentDraft): Promise<AgentWriteResult>
  remove(workspaceRoot: string | null, name: string): Promise<AgentDeleteResult>
  copy(workspaceRoot: string | null, name: string, scope: AgentCategory): Promise<AgentCopyResult>
  /**
   * Flip the card's own global switch, the same layer the skill and MCP split
   * buttons write. Only the card's frontmatter `disabled` key changes; unmanaged
   * fields survive.
   */
  setGlobal(workspaceRoot: string | null, name: string, enabled: boolean): Promise<{ name: string; path: string; enabled: boolean }>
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
 * The frontmatter keys the editor owns.
 *
 * Everything else in a card (`tools`, `disallowedTools`, `mcpServers`,
 * `disabled`, and any field a future reader adds) must survive an edit unless
 * the draft changes it explicitly. The editor only shows these five, so a
 * round-trip through it must not silently drop the rest.
 */
const MANAGED_FRONTMATTER_KEYS = ['name', 'description', 'whenToUse', 'model', 'team', 'members'] as const

/**
 * Build the frontmatter for a save.
 *
 * When editing, the existing document is the base so fields the editor does not
 * manage are preserved; managed fields are replaced wholesale (including a
 * cleared optional field). A new card starts from the draft alone.
 *
 * @param draft - the requested card.
 * @param existing - parsed frontmatter of the file being edited, if any.
 * @returns the frontmatter data to serialize.
 */
export function saveFrontmatter(
  draft: AgentDraft,
  existing?: Record<string, unknown>,
): Record<string, unknown> {
  const data: Record<string, unknown> = { ...(existing ?? {}) }
  for (const key of MANAGED_FRONTMATTER_KEYS) delete data[key]
  return { ...data, ...draftFrontmatter(draft) }
}

/**
 * Validate a draft before anything touches disk.
 *
 * @param draft - the requested card.
 * @throws when a required field is missing or a value cannot be represented.
 */
export function assertDraft(draft: AgentDraft): void {
  if (!isAgentName(draft.name)) throw new AgentStoreError('invalid', '子智能体名字必须是 kebab-case（小写字母、数字、连字符）')
  if (draft.description.trim() === '') {
    throw new AgentStoreError('invalid', '描述不能为空——它是主模型选择角色时唯一能看到的文字')
  }
  if (draft.body.trim() === '') throw new AgentStoreError('invalid', '提示词正文不能为空')
  if (Buffer.byteLength(draft.body, 'utf8') > AGENT_BODY_MAX) {
    throw new AgentStoreError('invalid', `提示词正文超过 ${AGENT_BODY_MAX} 字节上限`)
  }
  const route = parseModelRoute(draft.model)
  if (route.warning !== null) throw new AgentStoreError('invalid', route.warning)
}

/** Locate one card in the catalog. */
function requireCard(cards: readonly AgentCard[], name: string): AgentCard {
  const card = cards.find((candidate) => candidate.name === name && candidate.shadowedBy === null)
  if (card === undefined) throw new AgentStoreError('not-found', `未找到子智能体 "${name}"`)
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

  /** Drop the cached view affected by a write to `category`. */
  const invalidateFor = (category: AgentCategory, workspaceRoot: string | null): void => {
    // A global card is visible from every workspace, so its change must clear
    // every cached view; a workspace card affects only its own.
    if (category === 'workspace') deps.catalog.invalidate(workspaceRoot)
    else deps.catalog.invalidate()
  }

  return {
    async save(scope, workspaceRoot, draft) {
      assertDraft(draft)
      let root: string
      let target: string
      let category: AgentCategory = scope
      let existingDir: string | null = null
      let existingData: Record<string, unknown> | undefined

      if (draft.existingPath !== undefined && draft.existingPath !== '') {
        // Editing writes back over the file the user is looking at, so a
        // bundle card stays a bundle card and a `.agents/agents` card is not
        // silently replaced by a new `.dsh/agents` copy.
        const wanted = path.resolve(draft.existingPath)
        const existing = (await deps.catalog.cardsFor(workspaceRoot))
          .find((candidate) => path.resolve(candidate.path) === wanted)
        if (existing === undefined) {
          throw new AgentStoreError('not-found', `未找到要编辑的子智能体 "${draft.name}"`)
        }
        if (existing.name !== draft.name) {
          throw new AgentStoreError('invalid', '不能通过编辑修改子智能体名字；请新建一个再删除旧的')
        }
        if (!existing.bodyWritable) {
          throw new AgentStoreError(
            'read-only',
            `"${existing.name}" 来自外部目录（${existing.source}），这里不能编辑；请改用「复制到我的目录」`,
          )
        }
        if (existing.shadowedBy !== null) {
          throw new AgentStoreError('conflict', `"${existing.name}" 已被同名卡片覆盖，请编辑胜出的那一张`)
        }
        target = existing.path
        root = existing.dir === null ? path.dirname(existing.path) : path.dirname(existing.dir)
        category = existing.category
        existingDir = existing.dir
        // Keep fields the editor does not show (`tools`, `disabled`, unknown
        // keys) by diffing against what the file already declared.
        existingData = parseFrontmatter(await io('read the agent card', () => readFile(existing.path, 'utf8'))).data
      } else {
        const resolved = deps.rootFor(scope, workspaceRoot)
        if (resolved === null) {
          throw new AgentStoreError(
            'invalid',
            scope === 'workspace' ? '没有可用工作区，无法保存到工作区' : '没有配置 DSH 主目录，无法保存到全局',
          )
        }
        root = resolved
        target = targetOf(root, draft.name)
        // A new card must not silently shadow a bundle of the same name in the
        // same root: that would leave two files for one role and hide the one
        // the user did not mean to replace.
        const bundle = path.join(root, draft.name, AGENT_FILE)
        if (existsSync(target) || existsSync(bundle)) {
          throw new AgentStoreError(
            'conflict',
            `"${draft.name}" 已存在于目标目录；请改为编辑已有卡片，或先删除再新建`,
          )
        }
      }

      await io('create the agent directory', () => mkdir(existingDir ?? root, { recursive: true }))

      const text = serializeFrontmatter({
        data: saveFrontmatter(draft, existingData),
        body: `\n${draft.body.trim()}\n`,
        hasFrontmatter: true,
      })
      await io('write the agent card', () => writeDocumentAtomic(target, text))
      invalidateFor(category, workspaceRoot)
      return { name: draft.name, path: target, root }
    },

    async remove(workspaceRoot, name) {
      const cards = await deps.catalog.cardsFor(workspaceRoot)
      const card = requireCard(cards, name)

      if (!card.bodyWritable) {
        throw new AgentStoreError(
          'read-only',
          `"${card.name}" 来自外部目录（${card.source}），这里不能删除；请改用「复制到我的目录」`,
        )
      }

      const target = card.dir ?? card.path
      // A bundle directory holds exactly one card file; a flat card is that file.
      const source = card.dir === null ? card.path : target

      // Deleting moves the card into a sibling `.trash` folder, never destroys it.
      const trash = path.join(path.dirname(source), '.trash')
      await io('create the trash directory', () => mkdir(trash, { recursive: true }))
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      // A flat card keeps its `.md` suffix in .trash so the file is still
      // recognisable as a card; a bundle directory keeps its directory name.
      const base = card.dir === null ? `${card.name}.md` : path.basename(source)
      const moved = path.join(trash, `${base}-${stamp}`)
      await io('move the agent card to trash', () => rename(source, moved))

      invalidateFor(card.category, workspaceRoot)
      return { name: card.name, trashed: moved, unlinked: false }
    },

    async copy(workspaceRoot, name, scope) {
      const cards = await deps.catalog.cardsFor(workspaceRoot)
      const card = requireCard(cards, name)

      const root = deps.rootFor(scope, workspaceRoot)
      if (root === null) {
        throw new AgentStoreError(
          'invalid',
          scope === 'workspace' ? '没有可用工作区，无法复制到工作区' : '没有配置 DSH 主目录，无法复制到全局',
        )
      }

      const raw = await io('read the agent card', () => readFile(card.path, 'utf8'))
      const parsed = parseFrontmatter(raw)

      await io('create the destination directory', () => mkdir(root, { recursive: true }))
      const target = targetOf(root, card.name)
      if (existsSync(target) || existsSync(path.join(root, card.name, AGENT_FILE))) {
        throw new AgentStoreError(
          'conflict',
          `"${card.name}" already exists in the destination; delete it or rename first`,
        )
      }

      const data: Record<string, unknown> = { ...parsed.data, name: card.name }
      const text = serializeFrontmatter({ data, body: parsed.body, hasFrontmatter: true })
      await io('write the copied agent card', () => writeDocumentAtomic(target, text))
      // Either side may be global, in which case every workspace sees a change.
      if (scope === 'global' || card.category === 'global') deps.catalog.invalidate()
      else deps.catalog.invalidate(workspaceRoot)
      return { name: card.name, path: target }
    },

    async setGlobal(workspaceRoot, name, enabled) {
      const cards = await deps.catalog.cardsFor(workspaceRoot)
      const card = requireCard(cards, name)
      if (!card.bodyWritable) {
        throw new AgentStoreError(
          'read-only',
          `"${card.name}" 来自外部目录（${card.source}），这里不能编辑；请改用「复制到我的目录」`,
        )
      }
      const raw = await io('read the agent card', () => readFile(card.path, 'utf8'))
      const parsed = parseFrontmatter(raw)
      const data: Record<string, unknown> = { ...parsed.data }
      if (enabled) delete data['disabled']
      else data['disabled'] = true
      const text = serializeFrontmatter({ data, body: parsed.body, hasFrontmatter: true })
      await io('write the agent card', () => writeDocumentAtomic(card.path, text))
      invalidateFor(card.category, workspaceRoot)
      return { name: card.name, path: card.path, enabled }
    },
  }
}

/** Re-export so the route layer can type the root policy once. */
export type { AgentRootInput }
export { writableRootFor, AGENT_FILE }
