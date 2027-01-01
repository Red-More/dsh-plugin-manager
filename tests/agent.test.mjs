/**
 * Unit tests for the agent module.
 *
 * Kept in their own suite so the skills, MCP and agent suites stay independent:
 * a failure here names the agent module rather than a line in a 2000-line file.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { Readable } from 'node:stream'
import { createAgentCatalog } from '../src/host/agents/catalog.js'
import { mergeAgentCards, routableCards } from '../src/host/agents/merge.js'
import { parseAgentDocument, parseModelRoute, sequenceLooksLost, stringList } from '../src/host/agents/parse-card.js'
import {
  AGENT_CATALOG_CONTEXT,
  AGENT_CATALOG_CONTEXT_OFFSET,
  AGENT_CATALOG_CONTEXT_ORDER,
  registerAgentCatalogContext,
  renderCatalog,
} from '../src/host/agents/prompt.js'
import { resolveAgentRoots, writableRootFor } from '../src/host/agents/roots.js'
import { createAgentRoutes } from '../src/host/agents/routes.js'
import { createAgentStore } from '../src/host/agents/store.js'
import { createDelegateTool, renderRoleGuidance } from '../src/host/agents/tool.js'
import { ROUTES } from '../src/shared/constants.js'
import {
  AGENT_CATALOG_PROMPT_DEFAULT,
  AGENT_CATALOG_PROMPT_PLACEHOLDER,
  AGENT_DELEGATION_PROMPT_DEFAULT,
  renderAgentCatalogPrompt,
  renderAgentDelegationPrompt,
} from '../src/shared/agent-prompts.js'
import { agentRowActions, agentRowStateOf } from '../src/client/agent-view.js'
import { OverrideStore } from '../src/host/store/override-store.js'

/** Build an agent card with sensible defaults. */
function card(overrides = {}) {
  return {
    name: 'reviewer',
    description: 'Reviews a diff for risk',
    whenToUse: null,
    model: null,
    tools: [],
    disallowedTools: [],
    mcpServers: [],
    members: [],
    team: false,
    disabled: false,
    globalEnabled: true,
    override: 'default',
    effectiveEnabled: overrides.disabled === undefined ? true : !overrides.disabled,
    path: '/a/reviewer.md',
    dir: null,
    source: 'global-dsh',
    category: 'global',
    rank: 400,
    workspaceRoot: null,
    shadowedBy: null,
    bodyWritable: true,
    bodyBytes: 10,
    ...overrides,
  }
}

/** One card origin for parsing. */
const ORIGIN = {
  source: 'global-dsh',
  category: 'global',
  rank: 400,
  workspaceRoot: null,
  writable: true,
}

test('an agent card parses its metadata and never carries the body', () => {
  const text = [
    '---',
    'name: reviewer',
    'description: Reviews a diff for risk and missing cases.',
    'whenToUse: before merging',
    'model: workbuddy/deepseek-v4-pro',
    'tools: Read, Grep',
    'disallowedTools: Write',
    'mcpServers: codegraph, memory',
    '---',
    '',
    'You are a strict reviewer.',
  ].join('\n')

  const parsed = parseAgentDocument('/a/reviewer.md', text, ORIGIN)
  assert.ok('card' in parsed)
  const { card: parsedCard, warnings } = parsed
  assert.deepEqual(warnings, [])
  assert.equal(parsedCard.name, 'reviewer')
  assert.equal(parsedCard.description, 'Reviews a diff for risk and missing cases.')
  assert.equal(parsedCard.whenToUse, 'before merging')
  assert.deepEqual(parsedCard.model, { provider: 'workbuddy', model: 'deepseek-v4-pro' })
  assert.deepEqual(parsedCard.tools, ['Read', 'Grep'])
  assert.deepEqual(parsedCard.mcpServers, ['codegraph', 'memory'])
  assert.equal(parsedCard.team, false)
  assert.equal('body' in parsedCard, false)
  assert.ok(parsedCard.bodyBytes > 0)
})

test('a bundle card derives its name from its directory', () => {
  const parsed = parseAgentDocument('/a/refactor/AGENT.md', '---\ndescription: d\n---\n\nbody\n', ORIGIN)
  assert.ok('card' in parsed)
  assert.equal(parsed.card.name, 'refactor')
  assert.equal(parsed.card.dir, path.dirname('/a/refactor/AGENT.md'))
})

test('a bare model is reported and dropped instead of resolved against the parent', () => {
  const route = parseModelRoute('deepseek-v4-pro')
  assert.equal(route.route, null)
  assert.match(route.warning, /provider/)

  const parsed = parseAgentDocument('/a/x.md', '---\ndescription: d\nmodel: glm-5\n---\n\nb\n', ORIGIN)
  assert.ok('card' in parsed)
  assert.equal(parsed.card.model, null)
  assert.equal(parsed.warnings.length, 1)
  assert.match(parsed.warnings[0], /provider/)

  assert.equal(parseModelRoute('/deepseek-v4-pro').route, null)
  assert.deepEqual(parseModelRoute('workbuddy/m').route, { provider: 'workbuddy', model: 'm' })
  assert.equal(parseModelRoute('').route, null)
})

test('an empty body or description is skipped with a reason', () => {
  const noBody = parseAgentDocument('/a/x.md', '---\ndescription: d\n---\n\n   \n', ORIGIN)
  assert.ok('skipped' in noBody)
  assert.match(noBody.skipped, /prompt body/)

  const noDescription = parseAgentDocument('/a/x.md', '---\nname: x\n---\n\nbody\n', ORIGIN)
  assert.ok('skipped' in noDescription)
  assert.match(noDescription.skipped, /description/)

  const badName = parseAgentDocument('/a/x.md', '---\nname: Not_Kebab\ndescription: d\n---\n\nbody\n', ORIGIN)
  assert.ok('skipped' in badName)
})

test('list fields normalize the three spellings and warn about a lost sequence', () => {
  assert.deepEqual(stringList('a, b ,, c'), ['a', 'b', 'c'])
  assert.deepEqual(stringList(''), [])
  assert.deepEqual(stringList({ _block: [['one', 'x'], ['two', 'y']] }), ['one', 'two'])

  const lost = '---\ndescription: d\nmcpServers:\n  - codegraph\n---\n\nbody\n'
  assert.equal(sequenceLooksLost(lost, 'mcpServers'), true)
  const parsed = parseAgentDocument('/a/x.md', lost, ORIGIN)
  assert.ok('card' in parsed)
  assert.deepEqual(parsed.card.mcpServers, [])
  assert.equal(parsed.warnings.some((w) => w.includes('YAML list')), true)

  assert.equal(sequenceLooksLost('---\nmcpServers:\ntools: a\n---\n', 'mcpServers'), false)
})

test('a team card keeps member names and drops them for a non-team card', () => {
  const teamText = '---\ndescription: d\nteam: true\nmembers: a, b\n---\n\norchestrate\n'
  const team = parseAgentDocument('/a/squad.md', teamText, ORIGIN)
  assert.ok('card' in team)
  assert.equal(team.card.team, true)
  assert.deepEqual(team.card.members, ['a', 'b'])

  const plainText = '---\ndescription: d\nmembers: a, b\n---\n\nwork\n'
  const plain = parseAgentDocument('/a/solo.md', plainText, ORIGIN)
  assert.ok('card' in plain)
  assert.equal(plain.card.team, false)
  assert.deepEqual(plain.card.members, [])
})

test('merging lets the lower rank win and keeps the loser visible', () => {
  const global = card({ name: 'reviewer', source: 'global-dsh', rank: 400, path: '/g/reviewer.md' })
  const workspace = card({ name: 'reviewer', source: 'workspace-dsh', rank: 100, path: '/w/reviewer.md' })
  const merged = mergeAgentCards([global, workspace])

  assert.equal(merged.shadowedCount, 1)
  const winner = merged.cards.find((entry) => entry.path === '/w/reviewer.md')
  assert.equal(winner.shadowedBy, null)
  const loser = merged.cards.find((entry) => entry.path === '/g/reviewer.md')
  assert.equal(loser.shadowedBy, 'workspace-dsh')
  assert.equal(merged.cards.length, 2)
  assert.deepEqual(routableCards(merged.cards).map((entry) => entry.source), ['workspace-dsh'])
})

test('a disabled card does not shadow a usable one', () => {
  const disabled = card({ name: 'reviewer', source: 'workspace-dsh', rank: 100, path: '/w/r.md', disabled: true })
  const usable = card({ name: 'reviewer', source: 'global-dsh', rank: 400, path: '/g/r.md' })
  const merged = mergeAgentCards([disabled, usable])

  assert.deepEqual(routableCards(merged.cards).map((entry) => entry.path), ['/g/r.md'])
  assert.equal(merged.cards.find((entry) => entry.path === '/w/r.md').shadowedBy, 'global-dsh')
})

test('a flat card beats a bundle of the same name in one source, and the duplicate is reported', () => {
  const flat = card({ name: 'reviewer', source: 'workspace-dsh', rank: 100, path: '/w/reviewer.md', dir: null })
  const bundle = card(
    { name: 'reviewer', source: 'workspace-dsh', rank: 100, path: '/w/reviewer/AGENT.md', dir: '/w/reviewer' },
  )
  const merged = mergeAgentCards([bundle, flat])

  assert.equal(merged.cards.find((entry) => entry.path === '/w/reviewer.md').shadowedBy, null)
  assert.equal(merged.cards.find((entry) => entry.path === '/w/reviewer/AGENT.md').shadowedBy, 'workspace-dsh')
  assert.equal(merged.shadowedCount, 1)
  assert.ok(
    merged.warnings.some((warning) => warning.includes('defined more than once') && warning.includes('/w/reviewer.md')),
    'the duplicate spelling in one source is named in the warnings',
  )
})

test('an unresolved team member is a warning, not a failure', () => {
  const team = card({ name: 'squad', team: true, members: ['ghost'], rank: 100, source: 'workspace-dsh' })
  const merged = mergeAgentCards([team])
  assert.equal(merged.cards.length, 1)
  assert.equal(merged.warnings.some((w) => w.includes('ghost')), true)
})

test('the catalog renders metadata only, in a deterministic order', () => {
  const cards = [
    card({ name: 'zeta', description: 'Z role' }),
    card({ name: 'alpha', description: 'A role', whenToUse: 'early' }),
  ]
  const text = renderCatalog(cards)
  const lines = text.split('\n')
  assert.match(lines[0], /delegate_agent/)
  assert.match(lines[1], /`alpha`/)
  assert.match(lines[1], /A role/)
  assert.match(lines[1], /early/)
  assert.match(lines[2], /`zeta`/)

  assert.equal(renderCatalog(cards), text)
  assert.equal(renderCatalog([]), '')
  assert.equal(renderCatalog([card({ name: 'x', disabled: true })]), '')
  assert.equal(renderCatalog([card({ name: 'x', shadowedBy: 'workspace-dsh' })]), '')
})

test('the catalog does not double the sentence stop between parts', () => {
  const text = renderCatalog([card({ description: '审查改动。', whenToUse: '合并前。' })])
  assert.equal(text.includes('。。'), false)
  assert.match(text, /审查改动。合并前/)
})

test('the catalog always prints a recommended route, independent of the caller\'s model', () => {
  const route = { provider: 'workbuddy', model: 'deepseek-v4-pro' }
  const shown = renderCatalog([card({ model: route })])
  assert.match(shown, /推荐模型/)
  assert.equal(renderCatalog([card({ model: route })]), shown)
  // No caller route is an option: the text cannot change when the user
  // switches models, so no fresh runtime-context snapshot is appended.
  assert.equal(renderCatalog([card({ model: route })], { maxChars: 4000 }), shown)
})

test('the catalog sorts by code unit, not by locale', () => {
  const text = renderCatalog([
    card({ name: 'alpha', description: 'lower' }),
    card({ name: 'Beta', description: 'upper' }),
  ])
  const lines = text.split('\n')
  assert.match(lines[1], /`Beta`/)
  assert.match(lines[2], /`alpha`/)
})

test('the catalog respects its character ceiling and says what it dropped', () => {
  const cards = Array.from({ length: 40 }, (_, index) =>
    card({ name: `agent-${String(index).padStart(2, '0')}`, description: 'x'.repeat(120) }))
  const text = renderCatalog(cards, { maxChars: 600 })
  assert.ok(text.length <= 700, `ceiling respected: ${text.length}`)
  assert.match(text, /另有 \d+ 个未列出/)
})

test('the catalog registers as a runtime context and never as a system-prompt section', () => {
  const contexts = []
  const sections = []
  const orderNames = []
  const registry = {
    context(entry) {
      contexts.push(entry)
      return () => {}
    },
    getContextOrder(name) {
      orderNames.push(name)
      return name === AGENT_CATALOG_CONTEXT_ORDER ? 777 : Number.NaN
    },
    // Present only to prove the plugin never calls it: a section would extend
    // the official system prompt, which this plugin must not do.
    section(entry) {
      sections.push(entry)
      return () => {}
    },
    getSectionOrder() {
      throw new Error('the official system prompt must not be touched')
    },
  }

  const seen = []
  const dispose = registerAgentCatalogContext(registry, {
    cachedFor: (workspaceRoot) => {
      seen.push(workspaceRoot)
      return [card({ name: 'reviewer' })]
    },
    workspaceOf: () => '/w',
    fallbackWorkspace: () => '/fallback',
  })
  assert.equal(typeof dispose, 'function')
  assert.deepEqual(sections, [], 'no system-prompt section is registered')
  assert.deepEqual(orderNames, ['SUBAGENT_DELEGATION'], 'placement is asked from the host by name')
  assert.equal(contexts.length, 1)

  const entry = contexts[0]
  assert.equal(entry.name, AGENT_CATALOG_CONTEXT)
  assert.equal(entry.order, 777 + AGENT_CATALOG_CONTEXT_OFFSET, 'order is the host value plus our offset')
  assert.equal(entry.interpolate, false, 'a card description with {{...}} stays literal')
  assert.equal(entry.required, true, 'the catalog survives runtime-context suppression')

  // The host owns the `<system-reminder>` frame; this module contributes text.
  const withoutAgent = entry.text({})
  assert.deepEqual(seen, ['/fallback'])
  assert.match(withoutAgent, /reviewer/)
  assert.equal(withoutAgent.includes('system-reminder'), false)

  const withAgent = entry.text({ agent: { session: { header: {} } } })
  assert.deepEqual(seen, ['/fallback', '/w'])
  assert.match(withAgent, /reviewer/)
})

test('a host without a known context order skips the catalog instead of throwing', () => {
  const contexts = []
  const warnings = []
  const registry = {
    context(entry) { contexts.push(entry); return () => {} },
    getContextOrder: () => undefined,
  }
  const dispose = registerAgentCatalogContext(registry, {
    cachedFor: () => [card({ name: 'reviewer' })],
    workspaceOf: () => '/w',
    fallbackWorkspace: () => '/w',
    warn: (message) => warnings.push(message),
  })
  assert.equal(typeof dispose, 'function')
  assert.equal(contexts.length, 0)
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /SUBAGENT_DELEGATION/)
})

test('a session with no enabled subagent performs no context injection', () => {
  const contexts = []
  let reads = 0
  registerAgentCatalogContext(
    {
      context(entry) { contexts.push(entry); return () => {} },
      getContextOrder: () => 777,
    },
    {
      cachedFor: () => [
        card({ name: 'disabled', disabled: true, effectiveEnabled: false }),
        card({ name: 'shadowed', shadowedBy: 'workspace-dsh' }),
      ],
      workspaceOf: () => '/w',
      fallbackWorkspace: () => '/w',
      template: () => {
        reads += 1
        return `CUSTOM\n${AGENT_CATALOG_PROMPT_PLACEHOLDER}`
      },
    },
  )
  // The template getter is not even consulted: there is nothing to inject,
  // so a custom prompt cannot leak into an empty session.
  assert.equal(contexts[0].text({ agent: { session: { header: {} } } }), '')
  assert.equal(reads, 0)
})

test('the catalog injection prompt is a rendered template with an editable frame', () => {
  const cards = [card({ name: 'alpha', description: 'A role' })]
  const defaulted = renderCatalog(cards)
  assert.equal(defaulted.startsWith('可用子智能体'), true)
  assert.equal(defaulted.includes('`alpha`'), true)
  assert.equal(AGENT_CATALOG_PROMPT_DEFAULT.includes(AGENT_CATALOG_PROMPT_PLACEHOLDER), true)
  assert.match(defaulted, /delegate_agent/)

  const custom = renderCatalog(cards, { template: `PREFIX\n${AGENT_CATALOG_PROMPT_PLACEHOLDER}\nSUFFIX` })
  assert.match(custom, /^PREFIX\n/)
  assert.match(custom, /\nSUFFIX$/)
  assert.match(custom, /`alpha`/)

  // A hand-edited template without the placeholder still carries the list,
  // and an empty session still receives nothing.
  const missing = renderCatalog(cards, { template: 'NO TOKEN' })
  assert.match(missing, /NO TOKEN/)
  assert.match(missing, /`alpha`/)
  assert.equal(renderCatalog([], { template: 'NO TOKEN' }), '')
  assert.equal(renderCatalog([card({ name: 'x', disabled: true })], { template: 'NO TOKEN' }), '')

  // A description is prose, not a replacement pattern: `$&` stays literal.
  const dollars = renderCatalog([card({ name: 'price', description: 'costs $& $1 $`' })])
  assert.match(dollars, /costs \$& \$1 \$`/)

  // Unknown placeholders stay literal and the list text is inserted once.
  assert.equal(renderAgentCatalogPrompt('A {{other}} {{agents}} {{agents}}', 'LIST'), 'A {{other}} LIST {{agents}}')
})

test('the delegation prompt is a rendered template with role variables', () => {
  const team = card({
    name: 'squad',
    description: 'Orchestrates',
    whenToUse: 'refactors',
    team: true,
    members: ['a', 'b'],
  })
  const template = [
    'ROLE={{name}}',
    'DESC={{description}}',
    'WHEN={{whenToUse}}',
    'BODY={{body}}',
    'TEAM={{team}}',
    'MEMBERS={{members}}',
  ].join('\n')
  const text = renderRoleGuidance(team, 'ROLE BODY', true, template)
  assert.match(text, /ROLE=squad/)
  assert.match(text, /DESC=Orchestrates/)
  assert.match(text, /WHEN=\n\n适用场景：refactors/)
  assert.match(text, /BODY=ROLE BODY/)
  assert.match(text, /成员：a、b/)
  assert.match(text, /MEMBERS=a、b/)

  // Role prose is inserted after template substitution, so a body containing
  // `{{name}}` stays exactly as written.
  const literal = renderRoleGuidance(card({ name: 'reviewer' }), 'literal {{name}}', false, 'X: {{body}}')
  assert.equal(literal, 'X: literal {{name}}')

  // A blank or missing template falls back to the documented default.
  assert.equal(renderRoleGuidance(card({ description: 'desc' }), 'BODY', false, '   '), AGENT_DELEGATION_PROMPT_DEFAULT
    .replaceAll('{{name}}', 'reviewer')
    .replaceAll('{{description}}', 'desc')
    .replaceAll('{{whenToUse}}', '')
    .replaceAll('{{team}}', '')
    .replaceAll('{{body}}', 'BODY')
    .replaceAll('{{members}}', '（未声明成员）'))
  assert.equal(renderAgentDelegationPrompt(card(), 'BODY', false), renderRoleGuidance(card(), 'BODY', false))
})

test('the delegation tool renders the prompt from the settings getter at call time', async () => {
  const prompt = 'CUSTOM {{name}}: {{body}}'
  const calls = []
  const tool = createDelegateTool({
    cardsFor: async () => [card({ name: 'reviewer' })],
    bodyOf: async () => 'THE ROLE BODY',
    subagents: {
      startActivation: async (spec) => {
        calls.push(spec)
        return { childId: 'c1', name: spec.name ?? 'agent-1' }
      },
    },
    workspaceFor: () => '/w',
    fallbackWorkspace: () => '/w',
    injectionPrompt: () => prompt,
  })
  await tool.execute(
    { agent: 'reviewer', task: 'review this' },
    { agent: { id: 'p', session: { header: {} } }, signal: new AbortController().signal },
  )
  assert.equal(calls[0].prompt[0].text, 'CUSTOM reviewer: THE ROLE BODY')
  assert.match(calls[0].prompt[1].text, /review this/)
})

test('the catalog context is empty at the delegation depth limit', () => {
  const contexts = []
  registerAgentCatalogContext(
    {
      context(entry) { contexts.push(entry); return () => {} },
      getContextOrder: () => 777,
    },
    {
      cachedFor: () => [card({ name: 'reviewer' })],
      workspaceOf: () => '/w',
      fallbackWorkspace: () => '/w',
      maxDepth: 1,
    },
  )

  const entry = contexts[0]
  assert.equal(entry.text({ agent: { session: { header: { delegationDepth: 1 } } } }), '')
  assert.match(entry.text({ agent: { session: { header: { delegationDepth: 0 } } } }), /delegate_agent/)
})

test('the full description is kept on the card; only the catalog truncates it', () => {
  const long = 'x'.repeat(400)
  const text = ['---', 'name: verbose', 'description: ' + long, '---', '', 'body'].join('\n')
  const parsed = parseAgentDocument('/a/verbose.md', text, ORIGIN)
  assert.ok('card' in parsed)
  // The card is what the panel edits, so it must carry the text verbatim.
  assert.equal(parsed.card.description, long)

  // The model-facing line is bounded: the routing prefix is clipped.
  const rendered = renderCatalog([parsed.card])
  assert.ok(rendered.length < long.length + 60, `catalog bounded: ${rendered.length}`)
  assert.match(rendered, /\.\.\./)
})

test('the role guidance carries the body and states the shared tool surface', () => {
  const text = renderRoleGuidance(card({ description: 'desc' }), 'ROLE BODY', false)
  assert.match(text, /ROLE BODY/)
  assert.match(text, /desc/)
  assert.match(text, /相同的工具集/)
  assert.match(text, /不能向用户直接提问/)
})

test('a team role says so once, and whether it may delegate further', () => {
  const team = card({ name: 'squad', team: true, members: ['a', 'b'] })
  const allowed = renderRoleGuidance(team, 'body', true)
  assert.match(allowed, /成员：a、b/)
  assert.match(allowed, /分派给成员/)

  const blocked = renderRoleGuidance(team, 'body', false)
  assert.match(blocked, /委派深度已到上限/)
  assert.match(blocked, /自己完成全部工作/)
})

test('the delegation tool injects the body and keeps the route paired', async () => {
  const calls = []
  const tool = createDelegateTool({
    cardsFor: async () => [card({ model: { provider: 'workbuddy', model: 'm' } })],
    bodyOf: async () => 'THE ROLE BODY',
    subagents: {
      startActivation: async (spec) => {
        calls.push(spec)
        return { childId: 'c1', name: spec.name ?? 'agent-1' }
      },
    },
    workspaceFor: () => '/w',
    fallbackWorkspace: () => '/w',
    maxDepth: 2,
  })

  assert.equal(tool.name, 'delegate_agent')
  assert.equal(tool.host, 'independent')
  assert.equal(tool.parameters.type, 'object')
  assert.deepEqual(tool.parameters.required, ['agent', 'task'])
  assert.equal(tool.output.schema.properties.kind.const, 'activation')
  assert.deepEqual(tool.output.schema.required, ['kind', 'name'])
  assert.equal(tool.output.render({}, { kind: 'activation', name: 'reviewer' })[0].text, 'started subagent reviewer')

  const parent = { id: 'p', session: { header: {} } }
  const result = await tool.execute(
    { agent: 'reviewer', task: 'review this' },
    { agent: parent, signal: new AbortController().signal },
  )
  assert.deepEqual(result, { kind: 'activation', name: 'reviewer' })

  const spec = calls[0]
  assert.match(spec.prompt[0].text, /THE ROLE BODY/)
  assert.match(spec.prompt[1].text, /review this/)
  assert.deepEqual(spec.agentOptions, { provider: 'workbuddy', model: 'm' })
  assert.equal(spec.name, 'reviewer')
  assert.equal(spec.delivery, 'parent')
  assert.equal(spec.agentPreset, undefined, 'omitting the preset keeps the parent composition')
})

test('delegating the same role twice falls back to the manager default name', async () => {
  const calls = []
  const tool = createDelegateTool({
    cardsFor: async () => [card()],
    bodyOf: async () => 'body',
    subagents: {
      startActivation: async (spec) => {
        calls.push(spec.name)
        if (spec.name !== undefined) {
          const error = new Error('duplicate')
          error.code = 'DUPLICATE_AGENT_NAME'
          throw error
        }
        return { childId: 'c', name: 'agent-1' }
      },
    },
    workspaceFor: () => '/w',
    fallbackWorkspace: () => '/w',
  })

  const result = await tool.execute(
    { agent: 'reviewer', task: 't' },
    { agent: { id: 'p', session: { header: {} } }, signal: new AbortController().signal },
  )
  assert.deepEqual(calls, ['reviewer', undefined])
  assert.deepEqual(result, { kind: 'activation', name: 'agent-1' })
})

test('an unknown role lists what is available, and a bad argument is refused', async () => {
  const tool = createDelegateTool({
    cardsFor: async () => [card({ name: 'reviewer' }), card({ name: 'tester', path: '/a/t.md' })],
    bodyOf: async () => 'body',
    subagents: { startActivation: async () => ({ childId: 'c', name: 'n' }) },
    workspaceFor: () => '/w',
    fallbackWorkspace: () => '/w',
  })
  const exec = { agent: { id: 'p', session: { header: {} } }, signal: new AbortController().signal }

  await assert.rejects(() => tool.execute({ agent: 'nope', task: 't' }, exec), /reviewer.*tester/)
  await assert.rejects(() => tool.execute({ agent: 'reviewer' }, exec), /task/)
  await assert.rejects(() => tool.execute({ agent: 'Bad_Name', task: 't' }, exec), /合法/)
  await assert.rejects(() => tool.execute({ task: 't' }, { signal: exec.signal }), /Agent/)
})

test('agent roots rank workspace before global and never write to a compat dir', () => {
  const roots = resolveAgentRoots({
    dshHome: '/home/.dsh',
    agentsHome: '/home/.agents',
    customAgentDirs: ['/extra'],
    claudeHome: '/home/.claude',
    workspaceRoot: '/work/app',
  })

  const ranks = roots.map((spec) => spec.rank)
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), 'sorted by rank')
  assert.equal(roots[0].source, 'workspace-dsh')

  const claude = roots.find((spec) => spec.source === 'workspace-claude')
  assert.equal(claude.writable, false, 'a compat directory is read-only')
  const workspaceDsh = roots.find((spec) => spec.source === 'workspace-dsh')
  assert.equal(workspaceDsh.writable, true)

  assert.equal(writableRootFor('workspace', { dshHome: '/home/.dsh', workspaceRoot: '/work/app' }), path.join('/work/app', '.dsh', 'agents'))
  assert.equal(writableRootFor('global', { dshHome: '/home/.dsh', workspaceRoot: '/work/app' }), path.join('/home/.dsh', 'agents'))
  assert.equal(writableRootFor('workspace', { dshHome: '/home/.dsh', workspaceRoot: null }), null)
})

test('agent routes list metadata, save a card and keep the body out of the list', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsm-agents-'))
  const workspace = path.join(dir, 'ws')
  const agentsRoot = path.join(workspace, '.dsh', 'agents')
  await mkdir(agentsRoot, { recursive: true })
  await writeFile(
    path.join(agentsRoot, 'reviewer.md'),
    '---\nname: reviewer\ndescription: Reviews a diff for risk.\n---\n\nSECRET BODY TEXT\n',
    'utf8',
  )

  const catalog = createAgentCatalog({
    roots: (root) => resolveAgentRoots({
      dshHome: path.join(dir, 'home'),
      agentsHome: null,
      customAgentDirs: [],
      claudeHome: null,
      workspaceRoot: root,
    }),
    warn: () => {},
  })
  const store = createAgentStore({
    catalog,
    rootFor: (scope, root) => writableRootFor(scope, { dshHome: path.join(dir, 'home'), workspaceRoot: root }),
  })
  const routes = createAgentRoutes({
    catalog,
    store,
    delegationReady: () => true,
    defaultWorkspace: () => workspace,
    warn: () => {},
  })

  /** Call one route with a fake request/response pair. */
  const call = async (routePath, body, method = 'GET') => {
    const route = routes.find((entry) => entry.path === routePath)
    assert.ok(route, `route ${routePath} is registered`)
    const payload = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
    const url = new URL(`http://localhost${routePath}`)
    if (method === 'GET' && body !== undefined) {
      for (const [key, value] of Object.entries(body)) url.searchParams.set(key, String(value))
    }
    const { Readable } = await import('node:stream')
    const request = Object.assign(Readable.from(payload), {
      method,
      url: url.toString(),
      headers: {
        host: '127.0.0.1:9617',
        ...(method === 'GET' ? {} : { 'content-type': 'application/json' }),
      },
      socket: { remoteAddress: '127.0.0.1' },
    })
    const response = {
      status: 0,
      payload: '',
      writeHead(status) { this.status = status },
      end(text) { this.payload = text ?? '' },
    }
    await route.handler(request, response)
    return { status: response.status, body: response.payload === '' ? undefined : JSON.parse(response.payload) }
  }

  const listed = await call(ROUTES.agents, { workspace })
  assert.equal(listed.status, 200)
  assert.equal(listed.body.cards.length, 1)
  assert.equal(listed.body.cards[0].name, 'reviewer')
  assert.equal(listed.body.delegationReady, true)
  assert.equal(JSON.stringify(listed.body).includes('SECRET BODY TEXT'), false)

  const detail = await call(ROUTES.agentRead, { workspace, name: 'reviewer' })
  assert.equal(detail.status, 200)
  assert.match(detail.body.body, /SECRET BODY TEXT/)

  const saved = await call(ROUTES.agentSave, {
    workspace,
    name: 'tester',
    scope: 'workspace',
    description: 'Runs the tests.',
    model: 'workbuddy/m',
    body: 'TESTER BODY',
  }, 'POST')
  assert.equal(saved.status, 200)
  const written = await readFile(path.join(agentsRoot, 'tester.md'), 'utf8')
  assert.match(written, /description: Runs the tests\./)
  assert.match(written, /model: workbuddy\/m/)
  assert.match(written, /TESTER BODY/)

  // Editing an existing card goes through the same route with its path.
  const edited = await call(ROUTES.agentSave, {
    workspace,
    name: 'reviewer',
    scope: 'workspace',
    description: 'Reviews a diff for risk.',
    body: 'UPDATED BODY',
    existingPath: path.join(agentsRoot, 'reviewer.md'),
  }, 'POST')
  assert.equal(edited.status, 200)
  assert.match(await readFile(path.join(agentsRoot, 'reviewer.md'), 'utf8'), /UPDATED BODY/)

  const refused = await call(ROUTES.agentSave, {
    workspace,
    name: 'broken',
    scope: 'workspace',
    description: 'd',
    model: 'no-provider',
    body: 'b',
  }, 'POST')
  assert.equal(refused.status, 400)

  const deleted = await call(ROUTES.agentDelete, { workspace, name: 'tester' }, 'POST')
  assert.equal(deleted.status, 200)
  assert.match(deleted.body.trashed, /\.trash/)

  await rm(dir, { recursive: true, force: true })
})

test('editing a bundle card writes back to its AGENT.md and leaves no flat duplicate', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsm-agents-bundle-'))
  const workspace = path.join(dir, 'ws')
  const agentsRoot = path.join(workspace, '.dsh', 'agents')
  const bundlePath = path.join(agentsRoot, 'reviewer', 'AGENT.md')
  await mkdir(path.dirname(bundlePath), { recursive: true })
  await writeFile(bundlePath, '---\nname: reviewer\ndescription: Old.\n---\n\nOLD BODY\n', 'utf8')

  const catalog = createAgentCatalog({
    roots: (root) => resolveAgentRoots({
      dshHome: path.join(dir, 'home'),
      agentsHome: null,
      customAgentDirs: [],
      claudeHome: null,
      workspaceRoot: root,
    }),
    warn: () => {},
  })
  const store = createAgentStore({
    catalog,
    rootFor: (scope, root) => writableRootFor(scope, { dshHome: path.join(dir, 'home'), workspaceRoot: root }),
  })

  const before = await catalog.cardsFor(workspace)
  assert.equal(before.length, 1)
  assert.equal(before[0].dir, path.join(agentsRoot, 'reviewer'))

  await store.save('workspace', workspace, {
    name: 'reviewer',
    description: 'New.',
    body: 'NEW BODY',
    existingPath: bundlePath,
  })

  // The bundle file is the one that changed; no `<name>.md` sibling appeared.
  assert.match(await readFile(bundlePath, 'utf8'), /NEW BODY/)
  assert.equal(existsSync(path.join(agentsRoot, 'reviewer.md')), false)

  const after = await catalog.cardsFor(workspace)
  assert.equal(after.length, 1)
  assert.equal(after[0].path, bundlePath)
  assert.equal(after[0].shadowedBy, null)

  // A new card may not silently shadow a bundle of the same name.
  await assert.rejects(
    store.save('workspace', workspace, { name: 'reviewer', description: 'Dup.', body: 'B' }),
    /已存在于目标目录/,
  )

  await rm(dir, { recursive: true, force: true })
})

test('a workspace cache invalidation leaves other workspaces cached', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsm-agents-cache-'))
  const one = path.join(dir, 'one')
  const two = path.join(dir, 'two')
  const scanned = []
  const catalog = createAgentCatalog({
    roots: (root) => {
      scanned.push(root)
      return resolveAgentRoots({
        dshHome: null,
        agentsHome: null,
        customAgentDirs: [],
        claudeHome: null,
        workspaceRoot: root,
      })
    },
    warn: () => {},
  })

  await catalog.cardsFor(one)
  await catalog.cardsFor(two)
  const scansAfterWarm = scanned.length

  // Dropping one workspace must not drop the other.
  catalog.invalidate(one)
  await catalog.cardsFor(two)
  assert.equal(scanned.length, scansAfterWarm, 'the other workspace stays cached')

  await catalog.cardsFor(one)
  assert.ok(scanned.length > scansAfterWarm, 'the invalidated workspace rescans')

  // No argument still clears everything (a global card change must be visible
  // from every workspace).
  const beforeSweep = scanned.length
  catalog.invalidate()
  await catalog.cardsFor(one)
  await catalog.cardsFor(two)
  assert.ok(scanned.length >= beforeSweep + 2, 'a full sweep rescans both workspaces')

  await rm(dir, { recursive: true, force: true })
})

test('editing a card preserves the frontmatter fields the editor does not manage', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsm-agents-preserve-'))
  const workspace = path.join(dir, 'ws')
  const agentsRoot = path.join(workspace, '.dsh', 'agents')
  const cardPath = path.join(agentsRoot, 'reviewer.md')
  await mkdir(agentsRoot, { recursive: true })
  await writeFile(
    cardPath,
    [
      '---',
      'name: reviewer',
      'description: Old.',
      'tools: Read, Grep',
      'disallowedTools: Write',
      'mcpServers: codegraph',
      'disabled: true',
      'customKey: keep me',
      '---',
      '',
      'OLD BODY',
      '',
    ].join('\n'),
    'utf8',
  )

  const catalog = createAgentCatalog({
    roots: (root) => resolveAgentRoots({
      dshHome: path.join(dir, 'home'),
      agentsHome: null,
      customAgentDirs: [],
      claudeHome: null,
      workspaceRoot: root,
    }),
    warn: () => {},
  })
  const store = createAgentStore({
    catalog,
    rootFor: (scope, root) => writableRootFor(scope, { dshHome: path.join(dir, 'home'), workspaceRoot: root }),
  })

  await store.save('workspace', workspace, {
    name: 'reviewer',
    description: 'New.',
    body: 'NEW BODY',
    existingPath: cardPath,
  })

  const text = await readFile(cardPath, 'utf8')
  assert.match(text, /description: New\./)
  assert.match(text, /NEW BODY/)
  // Fields the editor does not show must survive the round-trip.
  assert.match(text, /tools: Read, Grep/)
  assert.match(text, /disallowedTools: Write/)
  assert.match(text, /mcpServers: codegraph/)
  assert.match(text, /disabled: true/)
  assert.match(text, /customKey: keep me/)

  // A managed field that the draft clears is actually removed.
  const bundlePath = path.join(agentsRoot, 'clean', 'AGENT.md')
  await mkdir(path.dirname(bundlePath), { recursive: true })
  await writeFile(bundlePath, '---\nname: clean\ndescription: Old.\nwhenToUse: before\n---\n\nOLD\n', 'utf8')
  await store.save('workspace', workspace, {
    name: 'clean',
    description: 'New.',
    body: 'NEW',
    existingPath: bundlePath,
  })
  assert.equal(/whenToUse:/.test(await readFile(bundlePath, 'utf8')), false)

  // No temp files are left behind by the atomic write.
  const leftovers = (await readdir(agentsRoot)).filter((entry) => entry.endsWith('.tmp'))
  assert.deepEqual(leftovers, [])

  await rm(dir, { recursive: true, force: true })
})

test('an agent route refuses a cross-site or proxied request', async () => {
  const routes = createAgentRoutes({
    catalog: { cardsFor: async () => [], inspectFor: async () => ({ cards: [], warnings: [], shadowedCount: 0 }), invalidate: () => {} },
    store: { save: async () => { throw new Error('must not be reached') } },
    delegationReady: () => true,
    defaultWorkspace: () => '/work/app',
    warn: () => {},
  })
  const route = routes.find((entry) => entry.path === ROUTES.agentSave)
  assert.ok(route)

  for (const headers of [
    { host: '127.0.0.1:9617', 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' },
    { host: '127.0.0.1:9617', origin: 'https://evil.example', 'content-type': 'application/json' },
    { host: '127.0.0.1:9617', 'x-forwarded-for': '127.0.0.1', 'content-type': 'application/json' },
    { host: 'evil.example', 'content-type': 'application/json' },
    // A "simple" cross-site POST with a non-JSON body is not preflighted, so
    // the content-type check is the only thing refusing it.
    { host: '127.0.0.1:9617', 'content-type': 'text/plain' },
  ]) {
    const { Readable } = await import('node:stream')
    const request = Object.assign(Readable.from([Buffer.from('{}')]), {
      method: 'POST',
      url: ROUTES.agentSave,
      headers,
      socket: { remoteAddress: '127.0.0.1' },
    })
    const response = { status: 0, payload: '', writeHead(s) { this.status = s }, end(t) { this.payload = t ?? '' } }
    await route.handler(request, response)
    assert.equal(response.status, 403, `refused for ${JSON.stringify(headers)}`)
  }
})

test('a card edit leaves a malformed original frontmatter field out of the write', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsm-agents-malformed-'))
  const workspace = path.join(dir, 'ws')
  const agentsRoot = path.join(workspace, '.dsh', 'agents')
  const cardPath = path.join(agentsRoot, 'reviewer.md')
  await mkdir(agentsRoot, { recursive: true })
  // A YAML-list field the parser cannot represent must not be turned into a
  // bogus scalar by the round trip; the panel warns about it separately.
  await writeFile(
    cardPath,
    '---\nname: reviewer\ndescription: Old.\nmcpServers:\n  - codegraph\n---\n\nOLD\n',
    'utf8',
  )

  const catalog = createAgentCatalog({
    roots: (root) => resolveAgentRoots({
      dshHome: path.join(dir, 'home'),
      agentsHome: null,
      customAgentDirs: [],
      claudeHome: null,
      workspaceRoot: root,
    }),
    warn: () => {},
  })
  const store = createAgentStore({
    catalog,
    rootFor: (scope, root) => writableRootFor(scope, { dshHome: path.join(dir, 'home'), workspaceRoot: root }),
  })
  await store.save('workspace', workspace, {
    name: 'reviewer',
    description: 'New.',
    body: 'NEW',
    existingPath: cardPath,
  })
  const text = await readFile(cardPath, 'utf8')
  assert.match(text, /description: New\./)
  assert.equal(text.includes('codegraph'), false, 'the unparseable list is not rewritten as a scalar')

  await rm(dir, { recursive: true, force: true })
})

test('a failed scan is not cached as a loaded empty catalog', async () => {
  let attempts = 0
  const dir = await mkdtemp(path.join(tmpdir(), 'dsm-agents-scanfail-'))
  const workspace = path.join(dir, 'ws')
  const root = path.join(workspace, '.dsh', 'agents')
  await mkdir(root, { recursive: true })
  await writeFile(path.join(root, 'reviewer.md'), '---\ndescription: d\n---\n\nbody\n', 'utf8')

  const catalog = createAgentCatalog({
    roots: () => {
      attempts += 1
      if (attempts === 1) throw new Error('transient network failure')
      return resolveAgentRoots({
        dshHome: null,
        agentsHome: null,
        customAgentDirs: [],
        claudeHome: null,
        workspaceRoot: workspace,
      })
    },
    warn: () => {},
  })

  // First call fails and yields an empty catalog, but must not mark it loaded.
  const first = await catalog.cardsFor(workspace)
  assert.deepEqual(first, [])
  // The delegation tool has no invalidation path of its own, so the next call
  // must retry and see the cards.
  const second = await catalog.cardsFor(workspace)
  assert.equal(second.length, 1)
  assert.equal(second[0].name, 'reviewer')
  assert.equal(attempts, 2)

  await rm(dir, { recursive: true, force: true })
})

test('store errors carry a class that routes map to HTTP statuses', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsm-agents-errors-'))
  const workspace = path.join(dir, 'ws')
  const agentsRoot = path.join(workspace, '.dsh', 'agents')
  const claudeRoot = path.join(workspace, '.claude', 'agents')
  await mkdir(agentsRoot, { recursive: true })
  await mkdir(claudeRoot, { recursive: true })
  await writeFile(path.join(agentsRoot, 'reviewer.md'), '---\ndescription: d\n---\n\nbody\n', 'utf8')
  await writeFile(path.join(claudeRoot, 'external.md'), '---\ndescription: d\n---\n\nbody\n', 'utf8')

  const catalog = createAgentCatalog({
    roots: (root) => resolveAgentRoots({
      dshHome: path.join(dir, 'home'),
      agentsHome: null,
      customAgentDirs: [],
      claudeHome: null,
      workspaceRoot: root,
    }),
    warn: () => {},
  })
  const store = createAgentStore({
    catalog,
    rootFor: (scope, root) => writableRootFor(scope, { dshHome: path.join(dir, 'home'), workspaceRoot: root }),
  })
  const routes = createAgentRoutes({
    catalog,
    store,
    delegationReady: () => true,
    defaultWorkspace: () => workspace,
    warn: () => {},
  })

  /** Call one route with a fake request/response pair. */
  const call = async (routePath, body) => {
    const route = routes.find((entry) => entry.path === routePath)
    assert.ok(route)
    const { Readable } = await import('node:stream')
    const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
      method: 'POST',
      url: routePath,
      headers: { host: '127.0.0.1:9617', 'content-type': 'application/json' },
      socket: { remoteAddress: '127.0.0.1' },
    })
    const response = { status: 0, payload: '', writeHead(status) { this.status = status }, end(text) { this.payload = text ?? '' } }
    await route.handler(request, response)
    return { status: response.status, body: response.payload === '' ? undefined : JSON.parse(response.payload) }
  }

  // Missing card → 404.
  const missing = await call(ROUTES.agentDelete, { workspace, name: 'ghost' })
  assert.equal(missing.status, 404)

  // A read-only source → 403.
  const readOnly = await call(ROUTES.agentDelete, { workspace, name: 'external' })
  assert.equal(readOnly.status, 403)

  // An already existing name → 409.
  const conflict = await call(ROUTES.agentSave, { workspace, name: 'reviewer', scope: 'workspace', description: 'd', body: 'b' })
  assert.equal(conflict.status, 409)

  // A raw filesystem failure stays a 500 instead of being reported as bad input:
  // the configured root is a regular file, so creating the directory fails.
  const blockedRoot = path.join(agentsRoot, 'blocked.md')
  await writeFile(blockedRoot, 'not a directory\n', 'utf8')
  const failing = createAgentStore({
    catalog,
    rootFor: () => blockedRoot,
  })
  const failingRoutes = createAgentRoutes({
    catalog,
    store: failing,
    delegationReady: () => true,
    defaultWorkspace: () => workspace,
    warn: () => {},
  })
  const route = failingRoutes.find((entry) => entry.path === ROUTES.agentSave)
  const { Readable } = await import('node:stream')
  const request = Object.assign(
    Readable.from([Buffer.from(JSON.stringify({ workspace, name: 'fresh', scope: 'workspace', description: 'd', body: 'b' }))]),
    {
      method: 'POST',
      url: ROUTES.agentSave,
      headers: { host: '127.0.0.1:9617', 'content-type': 'application/json' },
      socket: { remoteAddress: '127.0.0.1' },
    },
  )
  const response = { status: 0, payload: '', writeHead(status) { this.status = status }, end(text) { this.payload = text ?? '' } }
  await route.handler(request, response)
  assert.equal(response.status, 500)

  await rm(dir, { recursive: true, force: true })
})

test('copying a read-only card writes into the user directory and keeps its frontmatter', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsm-agents-copy-'))
  const workspace = path.join(dir, 'ws')
  const claudeRoot = path.join(workspace, '.claude', 'agents')
  const source = path.join(claudeRoot, 'external.md')
  await mkdir(claudeRoot, { recursive: true })
  await writeFile(
    source,
    '---\nname: external\ndescription: From another tool.\ntools: Read, Grep\ncustomKey: keep me\n---\n\nORIGINAL BODY\n',
    'utf8',
  )

  const catalog = createAgentCatalog({
    roots: (root) => resolveAgentRoots({
      dshHome: path.join(dir, 'home'),
      agentsHome: null,
      customAgentDirs: [],
      claudeHome: null,
      workspaceRoot: root,
    }),
    warn: () => {},
  })
  const store = createAgentStore({
    catalog,
    rootFor: (scope, root) => writableRootFor(scope, { dshHome: path.join(dir, 'home'), workspaceRoot: root }),
  })

  const before = await catalog.cardsFor(workspace)
  assert.equal(before.length, 1)
  assert.equal(before[0].bodyWritable, false)

  const result = await store.copy(workspace, 'external', 'workspace')
  assert.equal(result.path, path.join(workspace, '.dsh', 'agents', 'external.md'))
  const copied = await readFile(result.path, 'utf8')
  assert.match(copied, /ORIGINAL BODY/)
  assert.match(copied, /tools: Read, Grep/)
  assert.match(copied, /customKey: keep me/)
  // The source stays byte-identical: copying never rewrites another tool's card.
  assert.equal(await readFile(source, 'utf8'), '---\nname: external\ndescription: From another tool.\ntools: Read, Grep\ncustomKey: keep me\n---\n\nORIGINAL BODY\n')

  // Copying again is a conflict, not a silent overwrite.
  await assert.rejects(() => store.copy(workspace, 'external', 'workspace'), /already exists/)

  // The newly copied card is now the workspace winner and is editable.
  const after = await catalog.cardsFor(workspace)
  const copiedCard = after.find((entry) => entry.shadowedBy === null)
  assert.equal(copiedCard.path, result.path)
  assert.equal(copiedCard.bodyWritable, true)

  await rm(dir, { recursive: true, force: true })
})

test('deleting a bundle card moves the whole bundle into .trash, and a flat card keeps its .md suffix', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsm-agents-delete-'))
  const workspace = path.join(dir, 'ws')
  const agentsRoot = path.join(workspace, '.dsh', 'agents')
  const bundleDir = path.join(agentsRoot, 'squad')
  await mkdir(bundleDir, { recursive: true })
  await writeFile(path.join(bundleDir, 'AGENT.md'), '---\ndescription: d\n---\n\nBUNDLE BODY\n', 'utf8')
  await writeFile(path.join(agentsRoot, 'flat.md'), '---\ndescription: d\n---\n\nFLAT BODY\n', 'utf8')

  const catalog = createAgentCatalog({
    roots: (root) => resolveAgentRoots({
      dshHome: path.join(dir, 'home'),
      agentsHome: null,
      customAgentDirs: [],
      claudeHome: null,
      workspaceRoot: root,
    }),
    warn: () => {},
  })
  const store = createAgentStore({
    catalog,
    rootFor: (scope, root) => writableRootFor(scope, { dshHome: path.join(dir, 'home'), workspaceRoot: root }),
  })
  await catalog.cardsFor(workspace)

  const bundleResult = await store.remove(workspace, 'squad')
  assert.equal(path.dirname(bundleResult.trashed), path.join(agentsRoot, '.trash'))
  assert.match(bundleResult.trashed, /squad-/)
  assert.equal(existsSync(bundleDir), false, 'the bundle directory itself moved')
  assert.match(await readFile(path.join(bundleResult.trashed, 'AGENT.md'), 'utf8'), /BUNDLE BODY/)

  const flatResult = await store.remove(workspace, 'flat')
  assert.match(path.basename(flatResult.trashed), /^flat\.md-/)
  assert.match(await readFile(flatResult.trashed, 'utf8'), /FLAT BODY/)

  // Deleted cards are no longer in the catalog.
  const after = await catalog.cardsFor(workspace)
  assert.equal(after.length, 0)

  await rm(dir, { recursive: true, force: true })
})

test('sequence warning only looks at the frontmatter, not the prompt body', () => {
  const text = [
    '---',
    'description: d',
    '---',
    '',
    'Your prompt may mention:',
    'mcpServers:',
    '  - codegraph',
  ].join('\n')
  assert.equal(sequenceLooksLost(text, 'mcpServers'), false)
  assert.equal(sequenceLooksLost('no frontmatter here\nmcpServers:\n  - codegraph\n', 'mcpServers'), false)
})

// ------------------------------------------------- unified enablement layers

test('agent enablement resolves without an override (default = global switch)', () => {
  const enabled = card({ disabled: false, globalEnabled: true, effectiveEnabled: true })
  assert.equal(agentRowStateOf(enabled), 'global-enabled')
  const disabled = card({ disabled: true, globalEnabled: false, effectiveEnabled: false })
  assert.equal(agentRowStateOf(disabled), 'global-disabled')
})

test('agent enablement: a workspace override wins over the global switch', () => {
  // Disabled globally, enabled for this workspace.
  const forcedOn = card({ disabled: true, globalEnabled: false, override: 'enabled', effectiveEnabled: true })
  assert.equal(agentRowStateOf(forcedOn), 'workspace-enabled')
  const forcedOnActions = agentRowActions(forcedOn, (key) => key)
  assert.deepEqual(forcedOnActions.choices.map((entry) => entry.override), ['disabled', 'default'])

  // Enabled globally, disabled for this workspace.
  const forcedOff = card({ disabled: false, globalEnabled: true, override: 'disabled', effectiveEnabled: false })
  assert.equal(agentRowStateOf(forcedOff), 'workspace-disabled')
  const forcedOffActions = agentRowActions(forcedOff, (key) => key)
  assert.deepEqual(forcedOffActions.choices.map((entry) => entry.override), ['default', 'enabled'])
})

test('an agent with a non-writable card flips only the workspace layer', () => {
  const external = card({ bodyWritable: false, globalEnabled: true, effectiveEnabled: true })
  const actions = agentRowActions(external, (key) => key)
  // Main action falls back to the workspace layer; the global option is disabled.
  assert.equal(actions.main.override, 'disabled')
  assert.equal(actions.main.global, undefined)
  const globalChoice = actions.choices.find((entry) => entry.global !== undefined)
  assert.equal(globalChoice.disabled, true)
})

test('a workspace agent override is read by the host catalog and route', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsm-agents-override-'))
  const workspace = path.join(dir, 'ws')
  const agentsRoot = path.join(workspace, '.dsh', 'agents')
  await mkdir(agentsRoot, { recursive: true })
  await writeFile(
    path.join(agentsRoot, 'reviewer.md'),
    '---\nname: reviewer\ndescription: Reviews a diff.\n---\n\nBODY\n',
    'utf8',
  )
  const overrides = new OverrideStore({ filePath: path.join(dir, 'overrides.json') })
  await overrides.load()
  const catalog = createAgentCatalog({
    roots: (root) => resolveAgentRoots({
      dshHome: path.join(dir, 'home'),
      agentsHome: null,
      customAgentDirs: [],
      claudeHome: null,
      workspaceRoot: root,
    }),
    overrides,
    warn: () => {},
  })
  const store = createAgentStore({
    catalog,
    rootFor: (scope, root) => writableRootFor(scope, { dshHome: path.join(dir, 'home'), workspaceRoot: root }),
  })
  const routes = createAgentRoutes({
    catalog,
    store,
    delegationReady: () => false,
    defaultWorkspace: () => workspace,
    overrides,
    warn: () => {},
  })
  const call = async (routePath, body, method = 'POST') => {
    const barePath = routePath.split('?')[0]
    const route = routes.find((candidate) => candidate.path === barePath)
    const request = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), {
      method,
      url: routePath,
      headers: { host: '127.0.0.1:9617', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      socket: { remoteAddress: '127.0.0.1' },
    })
    const response = { status: 0, payload: '', writeHead(status) { this.status = status }, end(text) { this.payload = text ?? '' } }
    await route.handler(request, response)
    return { status: response.status, body: JSON.parse(response.payload) }
  }

  const withWorkspace = `${ROUTES.agents}?workspace=${encodeURIComponent(workspace)}`
  const before = await call(withWorkspace, undefined, 'GET')
  assert.equal(before.status, 200)
  assert.equal(before.body.cards[0].effectiveEnabled, true)
  assert.equal(before.body.cards[0].override, 'default')

  const disabledHere = await call(ROUTES.agentSetOverride, { workspace, name: 'reviewer', override: 'disabled' })
  assert.equal(disabledHere.status, 200)
  const after = await call(withWorkspace, undefined, 'GET')
  assert.equal(after.body.cards[0].effectiveEnabled, false)
  assert.equal(after.body.cards[0].override, 'disabled')

  // The adapter list and delegation tool follow the effective layer.
  const routable = routableCards(after.body.cards)
  assert.equal(routable.length, 0)

  // Clearing the override hands the card back to the global layer.
  await call(ROUTES.agentSetOverride, { workspace, name: 'reviewer', override: 'default' })
  assert.equal((await call(withWorkspace, undefined, 'GET')).body.cards[0].effectiveEnabled, true)

  // Global off flips frontmatter and clears the workspace override.
  const globalOff = await call(ROUTES.agentSetGlobal, { workspace, name: 'reviewer', enabled: false })
  assert.equal(globalOff.status, 200)
  const off = await call(withWorkspace, undefined, 'GET')
  assert.equal(off.body.cards[0].globalEnabled, false)
  assert.equal(off.body.cards[0].effectiveEnabled, false)
  assert.match(await readFile(path.join(agentsRoot, 'reviewer.md'), 'utf8'), /disabled: true/)
  assert.equal(overrides.get(workspace, 'agent:reviewer'), undefined)

  await rm(dir, { recursive: true, force: true })
})
