/**
 * The two prompts this plugin injects into a model context, and their
 * editable templates.
 *
 * They are deliberately kept apart from the catalog renderer and the
 * delegation tool: settings validates against the same constants the host
 * renders with, so a template accepted by the settings route can never be
 * rejected by the runtime.
 *
 * - {@link AGENT_CATALOG_PROMPT_DEFAULT} frames the catalog injected into the
 *   main session. `{{agents}}` is the only entry; when no agent is enabled for
 *   the session the whole contribution is empty and nothing is injected.
 * - {@link AGENT_DELEGATION_PROMPT_DEFAULT} is the first instruction of a
 *   delegated child, carrying the card body and the role metadata.
 *
 * @module dsh-plugin-manager/shared/agent-prompts
 */

import { DELEGATE_TOOL_NAME } from './agent-constants.js'
import type { AgentCard } from './agent-types.js'

/** The only placeholder the catalog template must contain. */
export const AGENT_CATALOG_PROMPT_PLACEHOLDER = '{{agents}}'

/** Ceiling on one editable prompt template, in characters. */
export const AGENT_PROMPT_MAX_CHARS = 20_000

/**
 * Default template for the catalog injected into the main session.
 *
 * The rendered text is the same as the previous hard-coded catalog: a header
 * naming the tool and the list of usable cards.
 */
export const AGENT_CATALOG_PROMPT_DEFAULT =
  `可用子智能体（用 \`${DELEGATE_TOOL_NAME}\` 的 \`agent\` 参数指定下列名字）：\n`
  + AGENT_CATALOG_PROMPT_PLACEHOLDER

/**
 * Default template for the first instruction injected into a delegated child.
 *
 * The empty-line placement around the conditional placeholders keeps the
 * rendered text byte-identical to the previous fixed renderer:
 * - `{{team}}` expands to a leading newline plus the team paragraph when the
 *   card is a team, and to nothing otherwise;
 * - `{{whenToUse}}` expands to a blank line plus the `适用场景` line when the
 *   card has one, and to nothing otherwise.
 */
export const AGENT_DELEGATION_PROMPT_DEFAULT = [
  '你现在扮演预置子智能体角色「{{name}}」。',
  '你拥有与主会话相同的工具集；按角色职责使用它们。',
  '你不能向用户直接提问——把需要澄清的点写进最终回答。{{team}}',
  '',
  '---',
  '{{description}}{{whenToUse}}',
  '',
  '{{body}}',
  '---',
  '',
  '以上是本角色的职责说明。下面是被分配的任务。',
  '',
  '结束时请用不超过 300 字给出：结论 / 关键证据 / 未完成项。',
  '主会话只会看到这段文字，看不到你的工具输出和推理过程。',
].join('\n')

/** Every placeholder the delegation template understands. */
export const AGENT_DELEGATION_PROMPT_VARS = [
  'name',
  'description',
  'whenToUse',
  'body',
  'team',
  'members',
] as const

/**
 * Substitute one custom template.
 *
 * Uses one pass over the template, so text inside `{{body}}` that happens to
 * look like another placeholder is never re-scanned. Unknown placeholders are
 * left literal instead of throwing: the template is user-authored prose that
 * the child should receive exactly as written.
 */
function applyTemplate(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? (values[key] ?? '') : match,
  )
}

/**
 * Render the main-session catalog context from a template and the rendered
 * list of agent lines.
 *
 * A custom template without `{{agents}}` still gets the list appended after a
 * newline rather than silently dropping every available role. The settings
 * route rejects such a template up front; this is the load-path fallback for a
 * hand-edited settings file.
 *
 * @param template - the settings template, or the default.
 * @param listText - the rendered card lines, already sorted and budgeted.
 * @returns the complete context text.
 */
export function renderAgentCatalogPrompt(template: string | undefined, listText: string): string {
  const chosen = typeof template === 'string' && template.trim() !== ''
    ? template
    : AGENT_CATALOG_PROMPT_DEFAULT
  if (!chosen.includes(AGENT_CATALOG_PROMPT_PLACEHOLDER)) return `${chosen}\n${listText}`
  // Only the first occurrence is the list; a second token stays literal and
  // is visible to the model, which is easier to diagnose than a doubled list.
  // A function replacement keeps `$&` / `$'` in a card description literal.
  return chosen.replace(AGENT_CATALOG_PROMPT_PLACEHOLDER, () => listText)
}

/**
 * Render the first instruction of a delegated child.
 *
 * @param card - the role being delegated to.
 * @param body - the card's prompt body, already trimmed by the caller.
 * @param canDelegate - whether the child may delegate further to team members.
 * @param template - the settings template, or the default.
 * @returns the first prompt block's text.
 */
export function renderAgentDelegationPrompt(
  card: AgentCard,
  body: string,
  canDelegate: boolean,
  template?: string,
): string {
  const chosen = typeof template === 'string' && template.trim() !== ''
    ? template
    : AGENT_DELEGATION_PROMPT_DEFAULT
  const members = card.members.length === 0 ? '（未声明成员）' : card.members.join('、')
  const team = card.team
    ? `\n这是一个团队角色，成员：${members}。`
      + (canDelegate
        ? `你可以用 \`${DELEGATE_TOOL_NAME}\` 把工作分派给成员。`
        : '但当前委派深度已到上限，无法再分派成员——请自己完成全部工作，并在结论里说明本应由谁承担。')
    : ''
  const whenToUse = card.whenToUse === null ? '' : `\n\n适用场景：${card.whenToUse}`
  return applyTemplate(chosen, {
    name: card.name,
    description: card.description,
    whenToUse,
    body,
    team,
    members,
  })
}
