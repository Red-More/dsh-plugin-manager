/**
 * Injecting rules into a step.
 *
 * The whole module's contract with the model is one thing: a user-role message
 * whose text is a `<system-reminder>` frame, appended to the batch a step
 * admits. No system-prompt service is touched, so no rule can ever become part
 * of the system message.
 *
 * Two properties shape the code:
 *
 * - **The session log stays the source of truth.** What has already entered the
 *   conversation is remembered per agent, so a rule is injected once and
 *   afterwards only when its content changed or its file disappeared.
 *   Re-sending an unchanged rule on every step would cost tokens on every
 *   request and, worse, make the frame read like an instruction that repeats
 *   itself rather than one that was already given.
 * - **Scope is recomputed, never assumed.** The directory chain, a touched file
 *   and a mention all change what is in scope, and the read happens at the
 *   first step of each turn so an edit made between turns is picked up.
 *
 * @module dsh-plugin-manager/host/rules/inject
 */

import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import { RULES_BUDGET_BYTES, RULES_SOURCE_KIND, ruleMentionsIn } from '../../shared/rules-constants.js'
import type { OverrideValue } from '../../shared/types.js'
import { findRule, readRules, type LoadedRule } from './catalog.js'
import { renderRuleFrame, type RuleFrameEntry, type RuleFrameListed } from './render.js'

/** The tool names whose arguments name a file the model read or changed. */
const FILE_TOUCH_TOOLS = new Set(['read', 'write', 'edit'])

/** How many path-looking tokens one message is checked for; a prompt is not a file list. */
const MENTION_SCAN_LIMIT = 40

/** A user-role message as the session log stores it. */
export interface RuleUserMessage {
  readonly id: string
  readonly role: 'user'
  readonly content: readonly { readonly type: 'text'; readonly text: string }[]
  readonly source: { readonly kind: string; readonly form: 'instructions'; readonly rules: readonly string[] }
}

/** The step decision this listener may replace the messages of. */
export type StepDecision =
  | { readonly kind: 'reject' }
  | { readonly kind: 'enter'; readonly messages: readonly unknown[]; readonly startsRequestSeries?: true }

/** What the `agent/pre-step` listener is handed. */
export interface PreStepPayload {
  readonly agent: object
  readonly messages: readonly unknown[]
  readonly step: number
  readonly signal: AbortSignal
}

/** What the `tools/result` listener observes. */
export interface ToolResultPayload {
  readonly name: string
  readonly arguments: unknown
  readonly agent?: object | undefined
}

/** What one agent has already been shown. */
interface AgentState {
  /** The directory the last read used; a change invalidates everything. */
  cwd: string
  /** Paths a prompt or a tool call touched, absolute. */
  readonly touchedPaths: Set<string>
  /** Rule path to what the model already has from it. */
  readonly visible: Map<string, { digest: string; displayPath: string }>
  /** Names already announced in the on-demand list, with the description shown. */
  readonly listed: Map<string, string>
  /** Names whose body the loader tool already returned. */
  readonly loaded: Set<string>
}

/** What the injector needs from the rest of the plugin. */
export interface RuleInjectorDeps {
  /** The global rules directory. */
  readonly globalDir: string
  /** The directory one session works in. */
  readonly cwdOf: (agent: object) => string
  /** Whether the rules module is switched on. */
  readonly enabled: () => boolean
  /** Ceiling on one frame, in bytes. */
  readonly budgetBytes?: number
  /** Workspace override for one rule name, when the host has an override store. */
  readonly overrideOf?: ((workspaceRoot: string, name: string) => Exclude<OverrideValue, 'default'> | undefined) | undefined
  /** Whether this workspace's configuration is paused awaiting a restore answer. */
  readonly paused?: ((workspaceRoot: string) => boolean) | undefined
  readonly warn: (message: unknown) => void
}

/** The injector's interface. */
export interface RuleInjector {
  /** The `agent/pre-step` waterfall listener. */
  preStep(payload: PreStepPayload, next: () => Promise<StepDecision>): Promise<StepDecision>
  /** The `tools/result` listener that records touched files. */
  toolResult(exec: ToolResultPayload, result: { readonly isError?: boolean }): void
  /** Record that the loader tool returned one rule's body. */
  markLoaded(agent: object, name: string): void
  /** Read one rule for the loader tool, from the same scope the model sees. */
  loadFor(agent: object, name: string): Promise<LoadedRule | undefined>
  /** Names the loader tool may be asked for, for its error message. */
  availableFor(agent: object): Promise<readonly string[]>
  /** Drop one agent's remembered state. */
  forget(agent: object): void
}

/** Readable message from an unknown thrown value. */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** The text of one message's text blocks. */
function textOf(message: unknown): string {
  if (typeof message !== 'object' || message === null) return ''
  const content = (message as { content?: unknown }).content
  if (!Array.isArray(content)) return ''
  return content
    .map((block) => (typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'text'
      ? String((block as { text?: unknown }).text ?? '')
      : ''))
    .join('\n')
}

/** Build one identified, immutable user-role message. */
export function ruleMessage(text: string, names: readonly string[]): RuleUserMessage {
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: RULES_SOURCE_KIND, form: 'instructions', rules: [...names] },
  }
}

/** The path-looking tokens of one text, capped so a long prompt stays cheap. */
function pathTokens(text: string): string[] {
  const tokens: string[] = []
  const seen = new Set<string>()
  for (const match of text.matchAll(/[^\s"'`()<>[\],;:]+[\\/][^\s"'`()<>[\],;:]*/g)) {
    const token = match[0]
    if (token === undefined || seen.has(token)) continue
    seen.add(token)
    tokens.push(token)
    if (tokens.length >= MENTION_SCAN_LIMIT) break
  }
  return tokens
}

/**
 * Create the injector.
 *
 * @param deps - directories, the module switch and a logger.
 * @returns the listeners the plugin registers.
 */
export function createRuleInjector(deps: RuleInjectorDeps): RuleInjector {
  const states = new WeakMap<object, AgentState>()
  const budget = deps.budgetBytes ?? RULES_BUDGET_BYTES

  const stateOf = (agent: object): AgentState => {
    const existing = states.get(agent)
    if (existing !== undefined) return existing
    const created: AgentState = {
      cwd: deps.cwdOf(agent),
      touchedPaths: new Set(),
      visible: new Map(),
      listed: new Map(),
      loaded: new Set(),
    }
    states.set(agent, created)
    return created
  }

  /**
   * Record what a prompt mentions.
   *
   * A token only counts when it names something that exists: a path that merely
   * looks like a directory would otherwise pull unrelated rules into scope for
   * the rest of the session. A directory counts as itself, a file as the
   * directory holding it, and discovery walks upwards from there.
   */
  const absorbMentions = async (state: AgentState, text: string): Promise<void> => {
    const tokens = pathTokens(text)
    if (tokens.length === 0) return
    await Promise.all(tokens.map(async (token) => {
      const resolved = path.resolve(state.cwd, token)
      const info = await stat(resolved).catch(() => undefined)
      if (info === undefined) return
      state.touchedPaths.add(info.isDirectory() ? resolved : path.dirname(resolved))
    }))
  }

  return {
    async preStep(payload, next) {
      const decision = await next()
      if (decision.kind === 'reject' || !deps.enabled() || payload.signal.aborted) return decision

      const state = stateOf(payload.agent)
      const cwd = deps.cwdOf(payload.agent)
      if (cwd !== state.cwd) {
        // A moved session sees a different tree: what it was shown before was
        // about another one, so it starts over rather than reconciling.
        state.cwd = cwd
        state.visible.clear()
        state.listed.clear()
        state.loaded.clear()
        state.touchedPaths.clear()
      }

      const text = [...payload.messages, ...decision.messages].map(textOf).join('\n')
      const mentions = ruleMentionsIn(text)
      const scopeOff = deps.paused?.(state.cwd) === true
      const touchedBefore = state.touchedPaths.size
      try {
        await absorbMentions(state, text)
      } catch (error) {
        deps.warn(`skill-manager: rule mention scan failed: ${describeError(error)}`)
      }

      // A later step re-reads the disk only when it brought something new: a
      // mention, or a path that pulled a directory into scope. Otherwise the
      // frame was already given and nothing about it can have changed, because
      // only the user edits rules and the user speaks between turns.
      if (
        payload.step > 1
        && mentions.length === 0
        && state.touchedPaths.size === touchedBefore
        && (state.visible.size > 0 || state.listed.size > 0)
      ) return decision

      let rules: readonly LoadedRule[]
      try {
        rules = (await readRules({
          globalDir: deps.globalDir,
          cwd: state.cwd,
          touchedPaths: [...state.touchedPaths],
          ...(deps.overrideOf === undefined ? {} : { overrideOf: (name: string) => deps.overrideOf?.(state.cwd, name) }),
          paused: scopeOff,
        })).rules
      } catch (error) {
        deps.warn(`skill-manager: cannot read rules: ${describeError(error)}`)
        return decision
      }

      const mentioned = new Set(mentions)
      const entries: RuleFrameEntry[] = []
      const listed: RuleFrameListed[] = []

      for (const rule of rules) {
        const name = rule.parsed.name
        // A dropped rule (an unreadable `alwaysApply`), a shadowed duplicate of a
        // more specific layer, or a rule switched off in either enablement layer
        // never enters the conversation.
        if (rule.parsed.invalid || rule.row.shadowedBy !== null || rule.row.effectiveEnabled === false) continue
        const forced = mentioned.has(name)
        if (forced || rule.parsed.mode === 'always') {
          const previous = state.visible.get(rule.ref.path)
          // Already in the conversation and unchanged: nothing to repeat.
          if (previous?.digest === rule.parsed.digest) continue
          entries.push({
            name,
            displayPath: rule.ref.displayPath,
            changed: previous !== undefined,
            body: rule.parsed.body,
          })
          continue
        }
        if (
          rule.parsed.mode === 'smart'
          && !state.loaded.has(name)
          && state.listed.get(name) !== rule.parsed.description
        ) {
          listed.push({ name, description: rule.parsed.description })
        }
      }

      // A rule that was switched off, dropped as invalid or shadowed by a more
      // specific declaration is no longer in scope for the model, so its text is
      // retired from the conversation exactly as if the file had disappeared.
      const inScope = new Set(
        rules
          .filter(
            (rule) =>
              !rule.parsed.invalid
              && rule.row.shadowedBy === null
              && rule.row.effectiveEnabled !== false,
          )
          .map((rule) => rule.ref.path),
      )
      const removed: string[] = []
      for (const [rulePath, seen] of state.visible) {
        if (inScope.has(rulePath)) continue
        removed.push(seen.displayPath)
        state.visible.delete(rulePath)
      }

      if (entries.length === 0 && listed.length === 0 && removed.length === 0) return decision

      const frame = renderRuleFrame({ entries, listed, removed, budgetBytes: budget })
      if (frame.text === '') return decision

      // A rule the budget dropped whole stays invisible, so the next turn tries
      // again instead of leaving the model permanently without it.
      const dropped = new Set(frame.omitted)
      for (const entry of entries) {
        if (dropped.has(entry.name)) continue
        const rule = findRule(rules, entry.name)
        if (rule === undefined) continue
        state.visible.set(rule.ref.path, { digest: rule.parsed.digest, displayPath: rule.ref.displayPath })
        state.listed.delete(rule.parsed.name)
      }
      for (const item of listed) state.listed.set(item.name, item.description)

      const names = [...entries.map((entry) => entry.name), ...listed.map((item) => item.name)]
      return { ...decision, messages: [...decision.messages, ruleMessage(frame.text, names)] }
    },

    toolResult(exec, result) {
      if (result.isError === true || exec.agent === undefined) return
      if (!FILE_TOUCH_TOOLS.has(exec.name)) return
      if (typeof exec.arguments !== 'object' || exec.arguments === null) return
      const raw = (exec.arguments as { file_path?: unknown }).file_path
      if (typeof raw !== 'string' || raw.trim() === '') return
      const state = states.get(exec.agent)
      if (state === undefined) return
      // The file's own directory and every directory above it up to the git
      // root are what discovery expands this into.
      state.touchedPaths.add(path.resolve(state.cwd, raw.trim()))
    },

    markLoaded(agent, name) {
      const state = states.get(agent)
      if (state === undefined) return
      state.loaded.add(name)
      state.listed.delete(name)
    },

    async loadFor(agent, name) {
      const state = stateOf(agent)
      const read = await readRules({
        globalDir: deps.globalDir,
        cwd: state.cwd,
        touchedPaths: [...state.touchedPaths],
        ...(deps.overrideOf === undefined ? {} : { overrideOf: (name: string) => deps.overrideOf?.(state.cwd, name) }),
        paused: deps.paused?.(state.cwd) === true,
      })
      return findRule(read.rules, name)
    },

    async availableFor(agent) {
      const state = stateOf(agent)
      const read = await readRules({
        globalDir: deps.globalDir,
        cwd: state.cwd,
        touchedPaths: [...state.touchedPaths],
        ...(deps.overrideOf === undefined ? {} : { overrideOf: (name: string) => deps.overrideOf?.(state.cwd, name) }),
        paused: deps.paused?.(state.cwd) === true,
      })
      // Only the rules the model may load on demand are worth naming; an
      // always-applied one is already in the conversation.
      return read.rules
        .filter(
          (rule) =>
            !rule.parsed.invalid
            && rule.row.shadowedBy === null
            && rule.row.effectiveEnabled !== false
            && rule.parsed.mode !== 'always',
        )
        .map((rule) => rule.parsed.name)
    },

    forget(agent) {
      states.delete(agent)
    },
  }
}
