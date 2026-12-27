/**
 * 聊天框里的 `@rule` 提及源。
 *
 * 手动生效的规则不会自己进入上下文，用户在输入框里提到它才会。DSH 的聊天框没有
 * 「@Rule」这种类型，但它的 `@` 触发器是插件可注册的：这里注册一个源，候选来自规则
 * 列表，插入的是字面量 `@rule:<名字>`。
 *
 * 三条约束决定了实现方式：
 *
 * - **插入的是纯文本，不是私有结构。** 宿主把这段文本原样发给模型，注入侧再从用户
 *   消息里把它读出来（`ruleMentionsIn`）。没有私有通道，也就不需要宿主配合。
 * - **整个注册过程是防御性的。** 触发器服务可能不存在、可能拒绝注册、可能在注册后
 *   抛错；任何一种都只损失提及菜单，不能让插件的其它座位一起消失。
 * - **不引入任何 `@deepseek-ai/*` 包。** 客户端依赖宿主包会在版本变化时炸掉，这里
 *   只用本地声明的最小接口。
 *
 * @module dsh-plugin-manager/client/rules-mention
 */

import { ruleMention } from '../shared/rules-constants.js'
import type { RuleRow } from '../shared/rules-types.js'
import type { RulesApi } from './rules-api.js'

/** 一个会话的稳定投影，触发器传给每个回调。 */
interface MentionSession {
  readonly sessionId: string
}

/** 候选请求。 */
interface CandidateRequest {
  readonly query: string
  readonly signal: AbortSignal
}

/** 一行候选。 */
interface MentionCandidate {
  readonly name: string
  readonly label?: string
  readonly description?: string
  readonly section?: string
  readonly value?: string
}

/** 触发器源。 */
interface MentionSource {
  readonly trigger: '@'
  readonly name: string
  readonly order?: number
  readonly showGroupTitle?: boolean
  candidates(session: MentionSession, request: CandidateRequest): Promise<readonly MentionCandidate[]>
  onPick(pick: { readonly candidate: MentionCandidate }): unknown
  warm?(session: MentionSession): void
  readonly codec: {
    clipboardText(ref: string): string
    serialize(ref: string, signal: AbortSignal): Promise<string>
  }
}

/** 触发器注册服务。 */
interface TriggerService {
  registerSource(source: MentionSource): () => void
}

/** 客户端上下文里本模块用到的部分。 */
interface MentionContext {
  get?(name: string): unknown
  effect?(body: () => () => void, label?: string): () => void
}

/** 一次列表读取的缓存。 */
interface CachedList {
  readonly promise: Promise<readonly RuleRow[]>
}

/**
 * 把规则列表变成候选行。
 *
 * 只有「手动」与「智能」两种规则值得出现在这里：始终生效的规则已经在上下文里了，
 * 在输入框里再选一次只会让模型收到两份。
 *
 * @param rules - 规则列表，按宿主加载顺序。
 * @param query - `@` 后面的文本。
 * @returns 候选行，顺序不变。
 */
export function ruleCandidates(rules: readonly RuleRow[], query: string): MentionCandidate[] {
  const needle = query.trim().toLowerCase()
  return rules
    // 被禁用、被覆盖或无效的规则不会被注入，也就不该出现在提及菜单里。
    .filter((row) => row.effectiveEnabled !== false && !row.invalid && row.shadowedBy === null)
    .filter((row) => row.mode !== 'always')
    .filter((row) => needle === ''
      || row.name.toLowerCase().includes(needle)
      || row.description.toLowerCase().includes(needle))
    .map((row) => ({
      name: row.name,
      description: row.description === '' ? row.displayPath : row.description,
      section: row.origin === 'global' ? 'global' : 'project',
      value: ruleMention(row.name),
    }))
}

/**
 * 注册 `@rule` 提及源。
 *
 * @param ctx - 客户端上下文。
 * @param api - 规则路由客户端。
 * @returns 注销函数；服务不可用时返回 undefined。
 */
export function registerRuleMentionSource(ctx: MentionContext, api: RulesApi): (() => void) | undefined {
  let service: TriggerService | undefined
  try {
    const found = ctx.get?.('inputTriggers')
    if (typeof found === 'object' && found !== null && typeof (found as TriggerService).registerSource === 'function') {
      service = found as TriggerService
    }
  } catch {
    // A shell without the service simply has no mention menu.
  }
  if (service === undefined) return undefined

  /** 每个会话只读一次列表；规则只在用户编辑时变化，而那会走面板的刷新。 */
  const cache = new Map<string, CachedList>()
  const listFor = (sessionId: string): Promise<readonly RuleRow[]> => {
    const existing = cache.get(sessionId)
    if (existing !== undefined) return existing.promise
    const promise = api
      // The session's own directory decides which rules apply to it; the
      // panel's workspace picker may be looking at another project entirely.
      .list(undefined, sessionId)
      .then((payload) => payload.rules)
      .catch(() => {
        // A failed read must not poison the session: the next keystroke retries.
        cache.delete(sessionId)
        return [] as readonly RuleRow[]
      })
    cache.set(sessionId, { promise })
    return promise
  }

  const source: MentionSource = {
    trigger: '@',
    name: 'rule',
    order: 3,
    showGroupTitle: false,

    async candidates(session, { query, signal }) {
      const rules = await listFor(session.sessionId)
      if (signal.aborted) return []
      return ruleCandidates(rules, query)
    },

    onPick({ candidate }) {
      const value = candidate.value
      if (value === undefined) return undefined
      return {
        insert: {
          source: 'rule',
          ref: value,
          label: candidate.name,
          clipboardText: value,
        },
      }
    },

    warm(session) {
      // Fire-and-forget prewarm; `candidates` reports through the same promise.
      void listFor(session.sessionId)
    },

    codec: {
      clipboardText: (ref) => ref,
      serialize: (ref) => Promise.resolve(ref),
    },
  }

  try {
    return service.registerSource(source)
  } catch {
    return undefined
  }
}
