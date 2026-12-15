/**
 * The delegation tool: the only place a card's prompt body enters a session.
 *
 * The body travels as the **first block of the child's initial prompt**, which
 * `ctx.subagents.startActivation` hands to a fresh child agent. The parent's
 * context never sees it: the model supplies a card name and a task, this module
 * looks the body up on disk, and the tool result carries only the child's name.
 *
 * Two design choices are load-bearing:
 *
 * - no `agentPreset` is passed. Omitting it joins the child to the parent's
 *   current preset generation, so the child keeps the full tool surface. That is
 *   what this plugin chose over per-role tool allowlists.
 * - a recommended route is passed as a `provider`/`model` pair or not at all.
 *   The subagent manager validates the pair through the live LLM adapter, so a
 *   bare model would silently be resolved against the parent's provider.
 *
 * @module dsh-plugin-manager/host/agents/tool
 */

import { DELEGATE_TOOL_NAME, isAgentName } from '../../shared/agent-constants.js'
import type { AgentCard, AgentModelRoute } from '../../shared/agent-types.js'

/** A content block as the subagent seam accepts it. */
export interface PromptBlock {
  readonly type: 'text'
  readonly text: string
}

/** The minimal subagent service face this tool needs. */
export interface SubagentsFace {
  startActivation(spec: {
    readonly provider: string
    readonly label?: string
    readonly name?: string
    readonly prompt: readonly PromptBlock[]
    readonly parent: AgentFace
    readonly signal: AbortSignal
    readonly delivery: 'parent' | 'caller'
    readonly agentOptions?: { readonly provider?: string; readonly model?: string }
    readonly maxDepth?: number
  }): Promise<{ readonly childId: string; readonly name: string }>
  resolveMaxDepth?(configured?: number | 'provider-managed'): number | undefined
}

/** The minimal agent face this tool needs. */
export interface AgentFace {
  readonly id: string
  readonly session: { readonly header: { readonly delegationDepth?: number } }
}

/** The minimal tool execution face this tool needs. */
export interface ToolExecFace {
  readonly agent?: AgentFace | undefined
  readonly signal: AbortSignal
}

/** The tool definition fields the host registry needs. */
export interface ToolDefinitionFace {
  readonly name: string
  readonly description: string
  readonly parameters: Record<string, unknown>
  readonly output: {
    readonly schema: unknown
    render(args: unknown, value: unknown): readonly PromptBlock[]
    presentationMeta?(args: unknown, value: unknown): unknown
  }
  readonly host?: 'independent'
  readonly isConcurrencySafe?: () => boolean
  execute(args: unknown, exec: ToolExecFace): Promise<unknown>
}

/** JSON Schema for one string property. */
function stringProperty(description: string): Record<string, unknown> {
  return { type: 'string', description }
}

/**
 * The raw JSON Schema the registry expects for the arguments.
 *
 * `ctx.tools.register` takes a real `ToolDefinition`, whose `parameters` is
 * already-compiled JSON Schema — not the authoring DSL `defineTool` accepts. This
 * plugin carries no dependency on `@deepseek-ai/dsh-tools`, so the schema is
 * written out here instead of being compiled.
 *
 * @returns the object-rooted schema for `{ agent, task, description }`.
 */
export function delegateParametersSchema(): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      agent: stringProperty('预置角色的名字，取自系统提示里列出的可用子智能体。'),
      task: stringProperty('交给这个角色的完整任务。它看不到本会话，所以要写全。'),
      description: stringProperty('用于界面显示的简短标题，用户当前请求的语言，3–5 个词。'),
    },
    required: ['agent', 'task'],
  }
}

/**
 * The canonical output schema.
 *
 * Deliberately identical in shape to the shipped `subagent` tool's value: the
 * panel already knows how to present `{ kind: 'activation', name }`.
 *
 * @returns the object-rooted output schema.
 */
export function delegateOutputSchema(): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      kind: { type: 'string', const: 'activation' },
      name: { type: 'string' },
    },
    required: ['kind', 'name'],
  }
}

/** What the tool needs from the rest of the plugin. */
export interface DelegateDeps {
  /** Reads the truthful card list for a workspace. */
  readonly cardsFor: (workspaceRoot: string | null) => Promise<readonly AgentCard[]>
  /** Reads one card's prompt body from disk. */
  readonly bodyOf: (workspaceRoot: string | null, name: string) => Promise<string | undefined>
  readonly subagents: SubagentsFace
  /** The workspace of the calling agent. */
  readonly workspaceFor: (exec: ToolExecFace) => string | null
  readonly fallbackWorkspace: () => string
  /** Provider name on `ctx.subagents`; defaults to `spawn`. */
  readonly providerName?: string
  /** Absolute delegation cap; omitted means the host setting decides. */
  readonly maxDepth?: number
  /** Wrap the finished definition; tests use this, production does not. */
  readonly define?: (definition: ToolDefinitionFace) => unknown
}

/** Arguments the model supplies. */
interface DelegateArgs {
  readonly agent?: string
  readonly task?: string
  readonly description?: string
}

/** The value a successful call returns. */
export interface DelegateValue {
  readonly kind: 'activation'
  readonly name: string
}

/** What building the tool needs; `define` is an escape hatch for tests. */
export interface BuildDelegateOptions {
  /** Wrap the finished definition, e.g. to pass it through a test harness. */
  readonly define?: (definition: ToolDefinitionFace) => unknown
}

/**
 * Read the argument object defensively.
 *
 * @param raw - whatever the registry handed over.
 * @returns the three known fields, all optional.
 */
function readArgs(raw: unknown): DelegateArgs {
  if (typeof raw !== 'object' || raw === null) return {}
  const record = raw as Record<string, unknown>
  return {
    ...(typeof record['agent'] === 'string' ? { agent: record['agent'] } : {}),
    ...(typeof record['task'] === 'string' ? { task: record['task'] } : {}),
    ...(typeof record['description'] === 'string' ? { description: record['description'] } : {}),
  }
}

/**
 * Render the role guidance that precedes the body in the child's prompt.
 *
 * The three fixed sentences each earn their place:
 *
 * - the child shares the parent's tool surface, so saying so stops it inventing
 *   restrictions the harness does not impose;
 * - its approval policy is pinned to `never`, so it must not wait for an answer
 *   that cannot arrive;
 * - the closing summary request is the only way this plugin can bound what comes
 *   back, because the completion notice's wording belongs to the runtime.
 *
 * @param card - the card being delegated to.
 * @param body - the card's prompt body, verbatim.
 * @param canDelegate - whether the child may itself delegate to team members.
 * @returns the first prompt block's text.
 */
export function renderRoleGuidance(card: AgentCard, body: string, canDelegate: boolean): string {
  const lines = [
    `你现在扮演预置子智能体角色「${card.name}」。`,
    '你拥有与主会话相同的工具集；按角色职责使用它们。',
    '你不能向用户直接提问——把需要澄清的点写进最终回答。',
  ]

  if (card.team) {
    const members = card.members.length === 0 ? '（未声明成员）' : card.members.join('、')
    lines.push(
      canDelegate
        ? `这是一个团队角色，成员：${members}。你可以用 \`${DELEGATE_TOOL_NAME}\` 把工作分派给成员。`
        : `这是一个团队角色，成员：${members}。但当前委派深度已到上限，无法再分派成员——`
          + '请自己完成全部工作，并在结论里说明本应由谁承担。',
    )
  }

  lines.push(
    '',
    '---',
    card.description,
    ...(card.whenToUse === null ? [] : ['', `适用场景：${card.whenToUse}`]),
    '',
    body,
    '---',
    '',
    '以上是本角色的职责说明。下面是被分配的任务。',
    '',
    '结束时请用不超过 300 字给出：结论 / 关键证据 / 未完成项。',
    '主会话只会看到这段文字，看不到你的工具输出和推理过程。',
  )

  return lines.join('\n')
}

/** Whether an error is the manager's duplicate-name refusal. */
function isDuplicateName(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const code = (error as { code?: unknown }).code
  return code === 'DUPLICATE_AGENT_NAME'
}

/**
 * Build the delegation tool definition.
 *
 * The returned object *is* a registry-ready `ToolDefinition`: its `parameters`
 * and `output.schema` are plain JSON Schema, because this plugin cannot import
 * the harness's authoring DSL.
 *
 * @param deps - catalog access, the subagent service and limits.
 * @returns a definition ready for `ctx.tools.register`.
 */
export function createDelegateTool(deps: DelegateDeps): unknown {
  const provider = deps.providerName ?? 'spawn'

  const definition: ToolDefinitionFace = {
    name: DELEGATE_TOOL_NAME,
    host: 'independent',
    isConcurrencySafe: () => true,
    description:
      '把一个任务委派给一个预置子智能体角色。'
      + '子智能体看不到本会话，因此 task 必须自包含。'
      + '每个角色的专长写在它的描述里；角色的专属指令会自动注入子智能体的上下文，'
      + '你不需要也不应该复述它们。调用立即返回，子智能体在后台工作，'
      + '结束时你会收到包含其最终回答的完成通知。',
    parameters: delegateParametersSchema(),
    output: {
      schema: delegateOutputSchema(),
      render: (_args: unknown, value: unknown) => {
        const name = (value as DelegateValue).name
        return [{ type: 'text' as const, text: `started subagent ${name}` }]
      },
      presentationMeta: (_args: unknown, value: unknown) => ({
        kind: (value as DelegateValue).kind,
        name: (value as DelegateValue).name,
      }),
    },

    async execute(rawArgs: unknown, exec: ToolExecFace): Promise<DelegateValue> {
      const args = readArgs(rawArgs)
      const parent = exec.agent
      if (parent === undefined) throw new Error(`\`${DELEGATE_TOOL_NAME}\` 需要一个调用它的 Agent`)

      const requested = args.agent?.trim() ?? ''
      if (requested === '') throw new Error(`\`${DELEGATE_TOOL_NAME}\` 需要一个 \`agent\` 名字`)
      if (!isAgentName(requested)) throw new Error(`"${requested}" 不是合法的子智能体名字`)

      const task = args.task?.trim() ?? ''
      if (task === '') throw new Error(`\`${DELEGATE_TOOL_NAME}\` 需要一个 \`task\` 任务描述`)

      const workspace = deps.workspaceFor(exec) ?? deps.fallbackWorkspace()
      const cards = await deps.cardsFor(workspace)
      const available = cards.filter((card) => card.shadowedBy === null && !card.disabled)
      const card = available.find((candidate) => candidate.name === requested)
      if (card === undefined) {
        const names = available.map((candidate) => candidate.name).sort()
        throw new Error(
          `未知的子智能体角色 "${requested}"。可用：${names.length === 0 ? '（当前工作区没有可用的子智能体）' : names.join('、')}`,
        )
      }

      const body = (await deps.bodyOf(workspace, card.name))?.trim() ?? ''
      if (body === '') throw new Error(`角色 "${card.name}" 的提示词正文为空，无法委派`)

      // A team card needs one more level of delegation to reach its members.
      const childDepth = (parent.session.header.delegationDepth ?? 0) + 1
      const canDelegate = deps.maxDepth === undefined || childDepth < deps.maxDepth

      const prompt: PromptBlock[] = [
        { type: 'text', text: renderRoleGuidance(card, body, canDelegate) },
        { type: 'text', text: `# 任务\n\n${task}` },
      ]

      const route: AgentModelRoute | null = card.model
      const base = {
        provider,
        label: args.description?.trim() || card.name,
        prompt,
        parent,
        signal: exec.signal,
        delivery: 'parent' as const,
        ...(route === null ? {} : { agentOptions: { provider: route.provider, model: route.model } }),
        ...(deps.maxDepth === undefined ? {} : { maxDepth: deps.maxDepth }),
      }

      // Prefer the card name so `send_message` can address the child by role.
      // A second delegation of the same role collides on that name, and the
      // manager refuses rather than renaming — so fall back to its own
      // `agent-N` default instead of failing the call.
      let started
      try {
        started = await deps.subagents.startActivation({ ...base, name: card.name })
      } catch (error: unknown) {
        if (!isDuplicateName(error)) throw error
        started = await deps.subagents.startActivation(base)
      }

      return { kind: 'activation', name: started.name }
    },
  }

  return deps.define === undefined ? definition : deps.define(definition)
}
