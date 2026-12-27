/**
 * Writing and removing rule files.
 *
 * The same three policies the agent module follows apply here, for the same
 * reasons:
 *
 * - **deleting moves, never destroys**: a removed rule lands in a sibling
 *   `.trash` directory, because a rule someone wrote is not this plugin's to
 *   destroy;
 * - **an edit writes back over the file the user is looking at**, so a rule in a
 *   nested folder or a single-file spelling stays where it is;
 * - **only this module's own directories are written**: a new rule goes into the
 *   global rules directory or the workspace's `.dsh/rules`, and a path a caller
 *   names must be a rule the catalog actually discovered.
 *
 * @module dsh-plugin-manager/host/rules/store
 */

import { existsSync } from 'node:fs'
import { mkdir, readFile, rename } from 'node:fs/promises'
import path from 'node:path'
import {
  RULE_ALWAYS_APPLY_KEY,
  RULE_DESCRIPTION_KEY,
  RULE_DISABLED_KEY,
  RULE_NAME_KEY,
  RULES_BODY_MAX,
  RULES_DIR_NAME,
  RULES_PROJECT_DIR,
  RULES_TRASH_DIR,
  isRuleName,
} from '../../shared/rules-constants.js'
import { readRuleFrontmatter } from '../../shared/rules-frontmatter.js'
import type { RuleMode, RuleSaveResult } from '../../shared/rules-types.js'
import { parseFrontmatter, serializeFrontmatter } from '../frontmatter/index.js'
import { writeDocumentAtomic } from '../store/atomic.js'
import type { LoadedRule } from './catalog.js'

/** One rule to write. */
export interface RuleDraft {
  readonly name: string
  /**
   * @deprecated The mode is derived from `frontmatter` when one is supplied.
   * Kept so callers that build a draft from the mode buttons still work.
   */
  readonly mode: RuleMode
  readonly description: string
  readonly body: string
  /** The rule file being edited; absent when creating a new rule. */
  readonly existingPath?: string | undefined
  /** Where a new rule is written. */
  readonly scope?: 'global' | 'project' | undefined
  /**
   * The project directory layer a new project rule is written into.
   *
   * Absent means the workspace root's `.dsh/rules`. A caller-chosen directory
   * must stay inside the workspace, so the panel's per-layer "+" button cannot
   * write outside the project the user is looking at.
   */
  readonly scopeDir?: string | undefined
  /**
   * A manually edited frontmatter block (fences excluded).
   *
   * When present this is what gets written, and it must parse to
   * `true`/`false` for `alwaysApply`; an invalid value is the user's explicit
   * mistake and is refused with a warning instead of being repaired.
   */
  readonly frontmatter?: string | undefined
}

/** The classes of failure the store reports to its callers. */
export type RuleStoreErrorCode = 'invalid' | 'not-found' | 'conflict' | 'io'

/**
 * A store failure carrying a machine-readable class.
 *
 * Routes map the code to an HTTP status instead of guessing from a message.
 */
export class RuleStoreError extends Error {
  readonly code: RuleStoreErrorCode

  constructor(code: RuleStoreErrorCode, message: string) {
    super(message)
    this.name = 'RuleStoreError'
    this.code = code
  }
}

/** Run one filesystem step, turning a raw I/O failure into an `io` error. */
async function io<T>(action: string, step: () => Promise<T>): Promise<T> {
  try {
    return await step()
  } catch (error) {
    if (error instanceof RuleStoreError) throw error
    throw new RuleStoreError('io', `${action}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Validate a draft before anything touches disk.
 *
 * @param draft - the requested rule.
 * @throws when a required field is missing or a value cannot be represented.
 */
export function assertDraft(draft: RuleDraft): void {
  if (!isRuleName(draft.name)) {
    throw new RuleStoreError('invalid', '规则名字必须是 kebab-case（小写字母、数字、连字符）')
  }
  if (draft.body.trim() === '') throw new RuleStoreError('invalid', '规则正文不能为空')
  if (Buffer.byteLength(draft.body, 'utf8') > RULES_BODY_MAX) {
    throw new RuleStoreError('invalid', `规则正文超过 ${RULES_BODY_MAX} 字节上限`)
  }
  if (draft.frontmatter !== undefined) {
    const reading = readRuleFrontmatter(draft.frontmatter)
    if (reading.alwaysApplyInvalid) {
      throw new RuleStoreError(
        'invalid',
        '`alwaysApply` 只能是 true 或 false；请改正后再保存（规则未写入）',
      )
    }
    if (reading.name !== '' && reading.name !== draft.name) {
      throw new RuleStoreError('invalid', `frontmatter 里的 name 必须与规则名一致（当前是 "${reading.name}"）`)
    }
    return
  }
  if (draft.mode === 'smart' && draft.description.trim() === '') {
    throw new RuleStoreError('invalid', '智能生效的规则必须写 description——它是模型判断是否相关的唯一依据')
  }
}

/** The frontmatter keys the editor owns; everything else in a file survives an edit. */
const MANAGED_KEYS = [RULE_NAME_KEY, RULE_ALWAYS_APPLY_KEY, RULE_DESCRIPTION_KEY] as const

/**
 * Build the frontmatter for a save.
 *
 * A global rule always applies, so it needs no frontmatter at all; writing
 * `alwaysApply` into one would only suggest that it can be turned off.
 *
 * @param draft - the requested rule.
 * @param existing - parsed frontmatter of the file being edited, if any.
 * @param scope - where the rule lives.
 * @returns the frontmatter data to serialize, or null when none is needed.
 */
export function saveFrontmatter(
  draft: RuleDraft,
  existing: Record<string, unknown> | undefined,
  scope: 'global' | 'project',
): Record<string, unknown> | null {
  // A manually edited block is written verbatim (plus `name`), so the text the
  // user typed survives exactly, including keys this module does not manage.
  if (draft.frontmatter !== undefined) {
    const reading = readRuleFrontmatter(draft.frontmatter)
    // Globally this helper is not the one that writes raw text (the caller
    // writes the block verbatim), so return the merged map only as a diagnostic.
    return { ...reading.values, [RULE_NAME_KEY]: draft.name }
  }
  if (scope === 'global') {
    // A global rule always applies, so the editor owns no mode field in its
    // frontmatter. Everything else the file declared — `disabled`, plus keys
    // this module does not manage — still survives an edit.
    if (existing === undefined) return null
    const kept: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(existing)) {
      if (MANAGED_KEYS.includes(key as (typeof MANAGED_KEYS)[number])) continue
      kept[key] = value
    }
    return Object.keys(kept).length === 0 ? null : kept
  }

  const data: Record<string, unknown> = { ...(existing ?? {}) }
  for (const key of MANAGED_KEYS) delete data[key]

  data[RULE_NAME_KEY] = draft.name
  data[RULE_ALWAYS_APPLY_KEY] = draft.mode === 'always'
  const description = draft.description.trim()
  if (draft.mode === 'smart' && description !== '') data[RULE_DESCRIPTION_KEY] = description
  return data
}

/** What the store needs. */
export interface RuleStoreDeps {
  /** The global rules directory. */
  readonly globalDir: string
  /** The workspace a project rule is written into. */
  readonly workspaceRoot: string
  /** Read the rules currently in scope, so a write can only target one of them. */
  readonly read: () => Promise<readonly LoadedRule[]>
  /** Read the rules of one directory layer, so a same-layer name is not missed outside the chain. */
  readonly readLayer?: ((scopeDir: string) => Promise<readonly LoadedRule[]>) | undefined
}

/** The store's interface. */
export interface RuleStore {
  save(draft: RuleDraft): Promise<RuleSaveResult>
  remove(filePath: string): Promise<{ name: string; trashed: string }>
  /** Flip the global layer: `disabled` in the rule file's own frontmatter. */
  setGlobal(filePath: string, enabled: boolean): Promise<{ name: string; path: string; enabled: boolean }>
}

/**
 * Create the write side of the rules module.
 *
 * @param deps - directories and the current read.
 * @returns the store.
 */
export function createRuleStore(deps: RuleStoreDeps): RuleStore {
  return {
    async save(draft) {
      assertDraft(draft)

      let target: string
      let scope: 'global' | 'project'
      let existingData: Record<string, unknown> | undefined
      // A hand-edited block is written verbatim whether this is a new rule or an
      // edit; only the fences are added around it.
      const rawFrontmatter: string | undefined = draft.frontmatter

      if (draft.existingPath !== undefined && draft.existingPath !== '') {
        const wanted = path.resolve(draft.existingPath)
        const rules = await deps.read()
        const existing = rules.find((rule) => rule.ref.path === wanted)
        if (existing === undefined) throw new RuleStoreError('not-found', `未找到要编辑的规则 ${wanted}`)
        if (existing.parsed.name !== draft.name) {
          throw new RuleStoreError('invalid', '不能通过编辑修改规则名字；请新建一个再删除旧的')
        }
        if (!existing.row.writable) throw new RuleStoreError('invalid', '这个规则文件不能在这里编辑')
        target = existing.ref.path
        scope = existing.ref.origin
        existingData = parseFrontmatter(await io('read the rule', () => readFile(target, 'utf8'))).data
      } else {
        scope = draft.scope === 'global' ? 'global' : 'project'
        let layerRoot = deps.workspaceRoot
        if (scope === 'project' && draft.scopeDir !== undefined && draft.scopeDir !== '') {
          const wanted = path.resolve(draft.scopeDir)
          const root = path.resolve(deps.workspaceRoot)
          const relative = path.relative(root, wanted)
          if (relative.startsWith('..') || path.isAbsolute(relative)) {
            throw new RuleStoreError('invalid', `目标目录必须位于工作区之内：${draft.scopeDir}`)
          }
          layerRoot = wanted
        }
        const root = scope === 'global'
          ? deps.globalDir
          : path.join(layerRoot, RULES_PROJECT_DIR, RULES_DIR_NAME)
        target = path.join(root, `${draft.name}.md`)
        // A new rule is unique inside its own directory layer. Another layer
        // (global or a parent folder) may declare the same name: that is the
        // priority rule, not a conflict. A same-layer duplicate — including one
        // declared through frontmatter `name` or a single-file spelling — must
        // not be created silently.
        if (existsSync(target)) {
          throw new RuleStoreError('conflict', `"${draft.name}" 已存在于目标目录；请改为编辑已有规则，或先删除再新建`)
        }
        const rules = deps.readLayer === undefined || scope === 'global'
          ? await deps.read()
          : await deps.readLayer(layerRoot)
        // A project rule's `scopeDir` is the directory that owns `.dsh/rules`
        // (and its single-file spellings), so the layer to compare against is
        // the layer root, not the `.dsh/rules` folder itself.
        const ownerRoot = scope === 'global' ? deps.globalDir : layerRoot
        const sameName = rules.find(
          (rule) =>
            rule.parsed.name === draft.name
            && rule.ref.origin === scope
            && path.resolve(rule.ref.scopeDir) === path.resolve(ownerRoot),
        )
        if (sameName !== undefined) {
          throw new RuleStoreError(
            'conflict',
            `同一目录层已有名为 "${draft.name}" 的规则（${sameName.ref.displayPath}）；同一层不允许重名，请换一个名字或改为编辑已有规则`,
          )
        }
      }

      const body = `\n${draft.body.trim()}\n`
      let text: string
      if (rawFrontmatter !== undefined) {
        // Written exactly as typed (apart from the fences), so comments, key
        // order and unknown fields the advanced editor shows are not lost.
        const block = rawFrontmatter.replace(/^\s*\n|\s+$/g, '')
        text = block === '' ? body : `---\n${block}\n---\n${body}`
      } else {
        const data = saveFrontmatter(draft, existingData, scope)
        text = data === null ? body : serializeFrontmatter({ data, body, hasFrontmatter: true })
      }

      await io('create the rules directory', () => mkdir(path.dirname(target), { recursive: true }))
      await io('write the rule', () => writeDocumentAtomic(target, text))
      return { name: draft.name, path: target, displayPath: path.basename(target) }
    },

    async setGlobal(filePath, enabled) {
      const wanted = path.resolve(filePath)
      const rules = await deps.read()
      const existing = rules.find((rule) => rule.ref.path === wanted)
      if (existing === undefined) throw new RuleStoreError('not-found', `未找到规则 ${wanted}`)
      if (!existing.row.writable) throw new RuleStoreError('invalid', '这个规则文件不能在这里编辑')

      const text = await io('read the rule', () => readFile(wanted, 'utf8'))
      const parsed = parseFrontmatter(text)
      const data: Record<string, unknown> = { ...parsed.data }
      if (enabled) delete data[RULE_DISABLED_KEY]
      else data[RULE_DISABLED_KEY] = true
      const next = serializeFrontmatter({ data, body: parsed.body, hasFrontmatter: true })
      await io('write the rule', () => writeDocumentAtomic(wanted, next))
      return { name: existing.parsed.name, path: wanted, enabled }
    },

    async remove(filePath) {
      const wanted = path.resolve(filePath)
      const rules = await deps.read()
      const existing = rules.find((rule) => rule.ref.path === wanted)
      if (existing === undefined) throw new RuleStoreError('not-found', `未找到要删除的规则 ${wanted}`)
      if (!existing.row.writable) throw new RuleStoreError('invalid', '这个规则文件不能在这里删除')

      const trash = path.join(path.dirname(wanted), RULES_TRASH_DIR)
      await io('create the trash directory', () => mkdir(trash, { recursive: true }))
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const moved = path.join(trash, `${path.basename(wanted, '.md')}-${stamp}.md`)
      await io('move the rule to trash', () => rename(wanted, moved))
      return { name: existing.parsed.name, trashed: moved }
    },
  }
}
