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
 *   deterministic (a section that changes between two assemblies would
 *   invalidate the request cache on every turn);
 * - the section text is evaluated synchronously, so it reads a cache snapshot and
 *   never awaits (see `catalog.ts`).
 *
 * @module dsh-plugin-manager/host/agents/prompt
 */

import {
  AGENT_ROUTING_DESCRIPTION_MAX,
  DELEGATE_TOOL_NAME,
  AGENTS_PROMPT_MAX_CHARS,
} from '../../shared/agent-constants.js'
import type { AgentCard, AgentModelRoute } from '../../shared/agent-types.js'

/** The section name the catalog registers under. */
export const AGENT_CATALOG_SECTION = 'plugin-manager:agent-catalog'

/** Options for {@link renderCatalog}. */
export interface CatalogRenderOptions {
  /** Hard ceiling on the rendered text, in characters. */
  readonly maxChars?: number
  /**
   * The delegating agent's current route.
   *
   * Used only to decide whether a recommended route is worth printing: telling
   * the model "recommended model: the one you are already using" is pure noise.
   */
  readonly currentRoute?: AgentModelRoute | null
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

  const recommended = card.model
  const current = options.currentRoute ?? null
  const sameRoute = recommended !== null
    && current !== null
    && recommended.provider === current.provider
    && recommended.model === current.model
  if (recommended !== null && !sameRoute) parts.push(`推荐模型：${routeLabel(recommended)}`)

  return `- \`${card.name}\` — ${parts.join('。')}`
}

/**
 * Render the catalog section text.
 *
 * Pure: same cards and options always produce byte-identical output, which is
 * what keeps the request cache reusable across turns.
 *
 * @param cards - the cards to consider; order does not matter.
 * @param options - ceiling and the delegating agent's route.
 * @returns the section text, or an empty string when there is nothing to say.
 */
export function renderCatalog(cards: readonly AgentCard[], options: CatalogRenderOptions = {}): string {
  const maxChars = options.maxChars ?? AGENTS_PROMPT_MAX_CHARS
  const usable = cards
    .filter((card) => card.shadowedBy === null && (card.effectiveEnabled ?? !card.disabled))
    .slice()
    .sort((left, right) => left.name.localeCompare(right.name))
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
export interface SystemPromptFace {
  section(section: {
    readonly name: string
    readonly order: number
    readonly text: string | ((context: PromptAssemblyContext) => string)
  }): () => void
  getSectionOrder(name: string): number
}

/** The parts of the assembly context the catalog reads. */
export interface PromptAssemblyContext {
  readonly agent?: PromptAgentFace | undefined
  readonly session?: unknown
}

/** The parts of an Agent the catalog reads. */
export interface PromptAgentFace {
  readonly session: { readonly header: { readonly delegationDepth?: number } }
  readonly model: { current(): { readonly provider: string; readonly model: string } | undefined }
}

/** What the section needs to answer one assembly. */
export interface CatalogSectionDeps {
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
}

/** Re-exported so callers can label the ceiling without importing constants. */
export { AGENT_ROUTING_DESCRIPTION_MAX }

/**
 * Register the catalog as a system-prompt section.
 *
 * A section rather than a runtime context on purpose: the catalog is stable for
 * the life of a session, so it belongs in the cacheable prefix. A context would
 * append a fresh user-role snapshot every time it changed and never reclaim the
 * old ones.
 *
 * @param systemPrompt - the prompt registry.
 * @param deps - catalog snapshot, workspace resolution and limits.
 * @returns the exact disposer for this registration.
 */
export function registerAgentCatalogSection(
  systemPrompt: SystemPromptFace,
  deps: CatalogSectionDeps,
): () => void {
  return systemPrompt.section({
    name: AGENT_CATALOG_SECTION,
    order: systemPrompt.getSectionOrder('TOOL_SUBAGENT'),
    text: (context) => {
      const agent = context?.agent
      // An agent that cannot delegate does not need a catalog of delegable roles:
      // it is pure overhead at a depth where every attempt is refused.
      const depth = agent?.session.header.delegationDepth ?? 0
      if (deps.maxDepth !== undefined && depth >= deps.maxDepth) return ''

      const workspace = agent === undefined ? null : deps.workspaceOf(context)
      const cards = deps.cachedFor(workspace ?? deps.fallbackWorkspace())
      const current = agent?.model.current() ?? null
      return renderCatalog(cards, {
        maxChars: deps.maxChars,
        currentRoute: current === null ? null : { provider: current.provider, model: current.model },
      })
    },
  })
}
