/**
 * The model-facing agent catalog.
 *
 * This module is the whole point of the feature's token budget: it is the **only**
 * place a card becomes visible to the main model, and it renders nothing but
 * routing metadata. A card's prompt body never appears here; it is injected into
 * the child's own session by the delegation tool.
 *
 * Two constraints shape the code:
 *
 * - {@link renderCatalog} is a pure function of cards and options, so the
 *   expensive part is testable without a harness and the output is provably
 *   deterministic (text that changes between two assemblies would append a new
 *   snapshot on every turn);
 * - the context text is evaluated synchronously, so it reads a cache snapshot
 *   and never awaits (see `catalog.ts`).
 *
 * The catalog is registered as a **runtime context**, never as a system-prompt
 * section: this plugin must not alter the official system prompt. The host
 * wraps every runtime context in `<system-reminder>` and records it as a
 * user-role snapshot, so this module contributes text only — the frame, its
 * introduction and its supersession wording belong to the harness.
 *
 * @module dsh-plugin-manager/host/agents/prompt
 */

import {
  AGENT_ROUTING_DESCRIPTION_MAX,
  DELEGATE_TOOL_NAME,
  AGENTS_PROMPT_MAX_CHARS,
} from '../../shared/agent-constants.js'
import type { AgentCard, AgentModelRoute } from '../../shared/agent-types.js'
import type {
  PromptAssemblyContext,
  PromptContextRegistration,
} from '../cordis.js'

export type { PromptAssemblyContext } from '../cordis.js'

/** The runtime-context name the catalog registers under. */
export const AGENT_CATALOG_CONTEXT = 'plugin-manager:agent-catalog'

/**
 * The harness-owned context position the catalog sorts under.
 *
 * `SUBAGENT_DELEGATION` is where the official delegation guidance lives, so the
 * catalog lands next to the tool it describes instead of at an arbitrary
 * number this plugin made up.
 */
export const AGENT_CATALOG_CONTEXT_ORDER = 'SUBAGENT_DELEGATION'

/**
 * Offset that keeps the catalog after the official delegation contexts.
 *
 * Several first-party contexts share `SUBAGENT_DELEGATION`; equal orders sort
 * by insertion order, which depends on plugin load order. Two steps after the
 * official position also clears `timeline:maintenance`, which DSH 0.3.0-rc.5
 * registers at the hard-coded order 121. The catalog thus lands at 122, stable
 * after the official delegation contexts and still far below the next official
 * position (200).
 */
export const AGENT_CATALOG_CONTEXT_OFFSET = 2

/** Options for {@link renderCatalog}. */
export interface CatalogRenderOptions {
  /** Hard ceiling on the rendered text, in characters. */
  readonly maxChars?: number
}

/** Join a route for display. */
function routeLabel(route: AgentModelRoute): string {
  return `${route.provider}/${route.model}`
}

/** Strip the sentence punctuation a part may already carry. */
function trimStop(value: string): string {
  return value.replace(/[。．.]+$/u, '').trim()
}

/**
 * Shorten a routing text for the model-facing catalog.
 *
 * The card keeps the full text so the panel edits it faithfully; the ceiling
 * belongs here, where a long description would cost every request tokens.
 */
function routingText(value: string): string {
  const trimmed = trimStop(value)
  if (trimmed.length <= AGENT_ROUTING_DESCRIPTION_MAX) return trimmed
  return `${trimmed.slice(0, Math.max(0, AGENT_ROUTING_DESCRIPTION_MAX - 3))}...`
}

/**
 * Render one card as a catalog line.
 *
 * Each part is stripped of its own trailing full stop before the parts are
 * joined, because a description that already ends a sentence would otherwise
 * render as `。。` where the next part begins.
 *
 * @param card - the card to render.
 * @param options - rendering options.
 * @returns one markdown list item, without a trailing newline.
 */
function renderLine(card: AgentCard, options: CatalogRenderOptions): string {
  const parts: string[] = [routingText(card.description)]

  const whenToUse = card.whenToUse === null ? '' : routingText(card.whenToUse)
  if (whenToUse !== '') parts.push(whenToUse)

  if (card.team) {
    // Membership is routing information — it tells the model this role can split
    // work — so names belong here. Member bodies never do.
    const members = card.members.length === 0 ? '（未声明成员）' : `成员：${card.members.join('、')}`
    parts.push(`团队，${members}`)
  }

  // The recommended route is always printed, never compared against the
  // caller's current model: that comparison made the catalog text depend on
  // the live route, so switching models appended a fresh runtime-context
  // snapshot for no change in the cards themselves.
  if (card.model !== null) parts.push(`推荐模型：${routeLabel(card.model)}`)

  return `- \`${card.name}\` — ${parts.join('。')}`
}

/**
 * Render the catalog context text.
 *
 * Pure: same cards and options always produce byte-identical output, which is
 * what keeps the host from appending a fresh snapshot on every turn.
 *
 * @param cards - the cards to consider; order does not matter.
 * @param options - ceiling on the rendered text.
 * @returns the context text, or an empty string when there is nothing to say.
 */
export function renderCatalog(cards: readonly AgentCard[], options: CatalogRenderOptions = {}): string {
  const maxChars = options.maxChars ?? AGENTS_PROMPT_MAX_CHARS
  const usable = cards
    .filter((card) => card.shadowedBy === null && (card.effectiveEnabled ?? !card.disabled))
    .slice()
    // Code-unit order, not localeCompare: the text must be identical on every
    // machine so a snapshot is not appended just because the locale differs.
    .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
  if (usable.length === 0) return ''

  const header = `可用子智能体（用 \`${DELEGATE_TOOL_NAME}\` 的 \`agent\` 参数指定下列名字）：`
  const lines: string[] = [header]
  let budget = maxChars - header.length
  let omitted = 0

  for (let index = 0; index < usable.length; index += 1) {
    const line = renderLine(usable[index] as AgentCard, options)
    // The reserve keeps room for the "N more" notice, so a truncated catalog
    // still tells the model that something was left out.
    const reserve = index === usable.length - 1 ? 0 : 40
    if (line.length + 1 + reserve > budget) {
      omitted = usable.length - index
      break
    }
    lines.push(line)
    budget -= line.length + 1
  }

  if (omitted > 0) lines.push(`（另有 ${omitted} 个未列出）`)
  return lines.join('\n')
}

/** The slice of `ctx.systemPrompt` this module uses. */
export interface RuntimeContextFace {
  context(context: PromptContextRegistration): () => void
  getContextOrder(name: string): number
}

/** What the context needs to answer one assembly. */
export interface CatalogContextDeps {
  /** Synchronous snapshot; must never await. */
  readonly cachedFor: (workspaceRoot: string | null) => readonly AgentCard[]
  /** The workspace of the assembling agent. */
  readonly workspaceOf: (context: PromptAssemblyContext) => string | null
  /** The fallback workspace when the context names no agent. */
  readonly fallbackWorkspace: () => string
  /** Absolute delegation cap, or undefined when the host does not cap it. */
  readonly maxDepth?: number
  /** Ceiling on the rendered text. */
  readonly maxChars?: number
  /** Logger for a missing host context order; registration is skipped instead of throwing. */
  readonly warn?: (message: string) => void
}

/** Re-exported so callers can label the ceiling without importing constants. */
export { AGENT_ROUTING_DESCRIPTION_MAX }

/**
 * Register the catalog as a runtime context.
 *
 * A runtime context rather than a system-prompt section on purpose: this plugin
 * manages user-authored roles and has no business editing the official system
 * prompt. The host frames the contribution in `<system-reminder>` and records
 * it as a user-role snapshot, which is what the model reads as injected
 * context instead of as an instruction it must obey.
 *
 * `interpolate: false` keeps a card description containing `{{...}}` literal
 * instead of failing the whole assembly on an unknown prompt variable.
 *
 * @param runtimeContext - the `ctx.systemPrompt` registry, read for its context API.
 * @param deps - catalog snapshot, workspace resolution and limits.
 * @returns the exact disposer for this registration.
 */
export function registerAgentCatalogContext(
  runtimeContext: RuntimeContextFace,
  deps: CatalogContextDeps,
): () => void {
  const base = runtimeContext.getContextOrder(AGENT_CATALOG_CONTEXT_ORDER)
  if (!Number.isFinite(base)) {
    deps.warn?.(
      `skill-manager: host has no context order "${AGENT_CATALOG_CONTEXT_ORDER}" (got ${String(base)}); agent catalog disabled`,
    )
    return () => undefined
  }
  return runtimeContext.context({
    name: AGENT_CATALOG_CONTEXT,
    order: base + AGENT_CATALOG_CONTEXT_OFFSET,
    interpolate: false,
    // The catalog is operationally required for the delegate_agent tool; an
    // optional runtime context would disappear when a preset suppresses
    // runtime context while the tool stayed visible.
    required: true,
    text: (context) => {
      const agent = context?.agent
      // An agent that cannot delegate does not need a catalog of delegable roles:
      // it is pure overhead at a depth where every attempt is refused.
      const depth = agent?.session.header.delegationDepth ?? 0
      if (deps.maxDepth !== undefined && depth >= deps.maxDepth) return ''

      const workspace = agent === undefined ? null : deps.workspaceOf(context)
      const cards = deps.cachedFor(workspace ?? deps.fallbackWorkspace())
      return renderCatalog(cards, { maxChars: deps.maxChars })
    },
  })
}
