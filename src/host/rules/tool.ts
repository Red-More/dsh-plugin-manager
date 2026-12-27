/**
 * The on-demand rule loader tool.
 *
 * A smart or manual rule is announced but not injected, and this tool is how the
 * model asks for one. It is the only place a rule body enters the conversation
 * because the model chose to read it.
 *
 * The result carries the rule's text rather than the plain body: the tool result
 * is a durable part of the transcript, so the same `<system-reminder>` frame the
 * injector would have produced keeps one format for one kind of content,
 * whichever path delivered it.
 *
 * @module dsh-plugin-manager/host/rules/tool
 */

import { RULES_TOOL_NAME } from '../../shared/rules-constants.js'
import { renderLoadedRule } from './render.js'
import type { LoadedRule } from './catalog.js'

/** A content block as the tool registry accepts it. */
export interface ToolContentBlock {
  readonly type: 'text'
  readonly text: string
}

/** The minimal tool execution face this tool needs. */
export interface RuleToolExecFace {
  readonly agent?: object | undefined
}

/** The tool definition fields the host registry needs. */
export interface RuleToolDefinitionFace {
  readonly name: string
  readonly description: string
  readonly parameters: Record<string, unknown>
  readonly output: {
    readonly schema: unknown
    render(args: unknown, value: unknown): readonly ToolContentBlock[]
    presentationMeta?(args: unknown, value: unknown): unknown
  }
  readonly host?: 'independent'
  readonly isConcurrencySafe?: () => boolean
  execute(args: unknown, exec: RuleToolExecFace): Promise<unknown>
}

/** The value a successful call returns. */
export interface RuleToolValue {
  readonly kind: 'rule'
  readonly name: string
  readonly displayPath: string
  readonly body: string
}

/** What the tool needs from the injector. */
export interface RuleToolDeps {
  /** Read one rule by name from the calling agent's scope. */
  readonly loadFor: (agent: object, name: string) => Promise<LoadedRule | undefined>
  /** Record that the agent now has this rule's text. */
  readonly markLoaded: (agent: object, name: string) => void
  /** Names of the rules currently announced, for the error message. */
  readonly availableFor: (agent: object) => Promise<readonly string[]>
  /** Whether the rules module is switched on; a stale registration must not load. */
  readonly enabled?: (() => boolean) | undefined
  /** Wrap the finished definition; tests use this, production does not. */
  readonly define?: (definition: RuleToolDefinitionFace) => unknown
}

/** The argument schema; written out because this plugin carries no tool DSL. */
export function rulesLoadParametersSchema(): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      name: {
        type: 'string',
        description: '要加载的规则名字，取自 system-reminder 里列出的可用规则。',
      },
    },
    required: ['name'],
  }
}

/** The output schema. */
export function rulesLoadOutputSchema(): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      kind: { type: 'string', const: 'rule' },
      name: { type: 'string' },
      displayPath: { type: 'string' },
      body: { type: 'string' },
    },
    required: ['kind', 'name', 'displayPath', 'body'],
  }
}

/**
 * Build the loader tool definition.
 *
 * @param deps - the injector's read and bookkeeping.
 * @returns a definition ready for `ctx.tools.register`.
 */
export function createRulesLoadTool(deps: RuleToolDeps): unknown {
  const definition: RuleToolDefinitionFace = {
    name: RULES_TOOL_NAME,
    host: 'independent',
    isConcurrencySafe: () => true,
    description:
      '按名字加载一条规则的完整正文。'
      + '只有「智能生效」或「手动生效」的规则需要它——始终生效的规则已经在上下文里了。'
      + '名字取自 system-reminder 中列出的可用规则；先看描述判断是否相关，再加载。',
    parameters: rulesLoadParametersSchema(),
    output: {
      schema: rulesLoadOutputSchema(),
      render: (_args: unknown, value: unknown) => {
        const loaded = value as RuleToolValue
        return [{
          type: 'text' as const,
          text: renderLoadedRule({
            name: loaded.name,
            displayPath: loaded.displayPath,
            changed: false,
            body: loaded.body,
          }),
        }]
      },
      presentationMeta: (_args: unknown, value: unknown) => {
        const loaded = value as RuleToolValue
        return { kind: loaded.kind, name: loaded.name, path: loaded.displayPath }
      },
    },

    async execute(rawArgs: unknown, exec: RuleToolExecFace): Promise<RuleToolValue> {
      if (deps.enabled !== undefined && !deps.enabled()) {
        throw new Error(`规则模块已在设置中关闭，\`${RULES_TOOL_NAME}\` 不能加载规则`)
      }
      const agent = exec.agent
      if (agent === undefined) throw new Error(`\`${RULES_TOOL_NAME}\` 需要一个调用它的 Agent`)

      const raw = typeof rawArgs === 'object' && rawArgs !== null
        ? (rawArgs as { name?: unknown }).name
        : undefined
      const name = typeof raw === 'string' ? raw.trim() : ''
      if (name === '') throw new Error(`\`${RULES_TOOL_NAME}\` 需要一个 \`name\` 规则名字`)

      const rule = await deps.loadFor(agent, name)
      if (rule === undefined) {
        const available = await deps.availableFor(agent)
        throw new Error(
          `未知的规则 "${name}"。当前可用：${available.length === 0 ? '（没有可按需加载的规则）' : available.join('、')}`,
        )
      }

      deps.markLoaded(agent, rule.parsed.name)
      return {
        kind: 'rule',
        name: rule.parsed.name,
        displayPath: rule.ref.displayPath,
        body: rule.parsed.body,
      }
    },
  }

  return deps.define === undefined ? definition : deps.define(definition)
}
