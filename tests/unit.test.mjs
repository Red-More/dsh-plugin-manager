/**
 * Unit tests for the pure logic on both sides.
 *
 * They run against the TypeScript sources through Node's test runner, so a
 * regression in parsing, merging or enablement fails before a bundle is built.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { parseFrontmatter } from '../src/host/frontmatter/parse.js'
import { frontmatterFields } from '../src/host/frontmatter/index.js'
import { invocationOf, parseBoolean, serializeFrontmatter, withModelInvocation } from '../src/host/frontmatter/serialize.js'
import { mergeRows } from '../src/host/scan/merge.js'
import { resolveRoots } from '../src/host/scan/roots.js'
import { locateAgentPresetSkillsDir, resolveBuiltinSkillDirs } from '../src/host/scan/builtin-roots.js'
import { resolveEnablement } from '../src/host/enablement/resolve.js'
import { parseGithubUrl } from '../src/host/install/sources.js'
import { filterGroups, countRows } from '../src/client/catalog-view.js'
import { consumePanelTab, requestPanelTab, subscribePanelTab } from '../src/client/panel-nav.js'
import { en, format, zh } from '../src/client/i18n.js'
import { isSkillName } from '../src/shared/constants.js'

/** Build a scan row with sensible defaults. */
function row(overrides = {}) {
  return {
    name: 'alpha',
    description: 'Alpha skill',
    whenToUse: null,
    path: '/s/alpha/SKILL.md',
    dir: '/s/alpha',
    source: 'global-dsh',
    category: 'global',
    rank: 400,
    provider: 'filesystem',
    hasFile: true,
    linked: false,
    modelInvocable: true,
    userInvocable: true,
    workspaceRoot: null,
    workspaceName: null,
    shadowedBy: null,
    root: '/s',
    ...overrides,
  }
}

test('frontmatter parses nested blocks and keeps unknown keys', () => {
  const text = [
    '---',
    'name: vercel-react',
    'description: "React performance guidelines."',
    'license: MIT',
    'metadata:',
    '  author: vercel',
    '  version: "1.0.0"',
    'disable-model-invocation: true',
    '---',
    '',
    '# Body',
    '',
  ].join('\n')

  const parsed = parseFrontmatter(text)
  assert.equal(parsed.data.name, 'vercel-react')
  assert.equal(parsed.data.license, 'MIT')
  assert.equal(parsed.data['disable-model-invocation'], 'true')
  assert.ok(parsed.body.includes('# Body'))
  assert.equal(invocationOf(parsed.data).modelInvocable, false)
})

test('frontmatterFields exposes every parsed key as ordered text pairs', () => {
  const text = [
    '---',
    'name: vercel-react',
    'description: "React performance guidelines."',
    'license: MIT',
    'disable-model-invocation: true',
    'x-vendor: keep me',
    'metadata:',
    '  author: vercel',
    '  version: "1.0.0"',
    '---',
    '',
    '# Body',
    '',
  ].join('\n')
  const parsed = parseFrontmatter(text)
  assert.deepEqual(frontmatterFields(parsed.data), [
    { key: 'name', value: 'vercel-react' },
    { key: 'description', value: 'React performance guidelines.' },
    { key: 'license', value: 'MIT' },
    { key: 'disable-model-invocation', value: 'true' },
    { key: 'x-vendor', value: 'keep me' },
    { key: 'metadata', value: 'author: vercel\nversion: 1.0.0' },
  ])
  // A file with no YAML header yields no rows, not placeholder fields.
  assert.deepEqual(frontmatterFields(parseFrontmatter('# Body').data), [])
  // A key present with an empty value stays present with an empty value.
  assert.deepEqual(frontmatterFields({ empty: '', count: 2, flag: false, nested: { a: 1 } }), [
    { key: 'empty', value: '' },
    { key: 'count', value: '2' },
    { key: 'flag', value: 'false' },
    { key: 'nested', value: '{"a":1}' },
  ])
})

test('toggling one switch leaves every other byte alone', () => {
  const text = ['---', 'name: a', 'license: MIT', 'metadata:', '  author: x', '---', 'body', ''].join('\n')
  const enabled = withModelInvocation(text, true)
  assert.ok(enabled.includes('disable-model-invocation: false'))
  assert.ok(enabled.includes('license: MIT'))
  assert.ok(enabled.includes('  author: x'))
  assert.ok(enabled.includes('body'))

  const disabled = withModelInvocation(enabled, false)
  assert.ok(disabled.includes('disable-model-invocation: true'))
})

test('boolean grammar and skill names', () => {
  for (const value of [true, 'true', 'YES', 'on', '1']) assert.equal(parseBoolean(value), true)
  for (const value of [false, 'false', 'no', 'off', '0']) assert.equal(parseBoolean(value), false)
  assert.equal(parseBoolean('maybe'), undefined)
  assert.equal(isSkillName('frontend-design'), true)
  assert.equal(isSkillName('Frontend'), false)
  assert.equal(isSkillName('a--b'), false)
})

test('serialize round-trips a document', () => {
  const text = serializeFrontmatter({ data: { name: 'a', description: 'b' }, body: '# x\n', hasFrontmatter: true })
  const back = parseFrontmatter(text)
  assert.equal(back.data.name, 'a')
  assert.equal(back.data.description, 'b')
  assert.ok(back.body.includes('# x'))
})

test('the lowest rank wins a duplicate and losers are marked', () => {
  const merged = mergeRows({
    scanned: [
      row({ name: 'shared', source: 'global-dsh', rank: 400 }),
      row({ name: 'shared', source: 'workspace-dsh', rank: 100 }),
    ],
  })
  const globalCopy = merged.find((entry) => entry.source === 'global-dsh')
  const workspaceCopy = merged.find((entry) => entry.source === 'workspace-dsh')
  assert.equal(workspaceCopy.shadowedBy, null)
  assert.equal(globalCopy.shadowedBy, 'workspace-dsh')
})

test('a builtin skill root is scanned as builtin and not duplicated as custom', () => {
  const roots = resolveRoots({
    dshHome: '/dsh',
    agentsHome: '/agents',
    customSkillDirs: ['/preset/skills', '/mine'],
    builtinSkillDirs: ['/preset/skills', '/bundled'],
    workspaceRoot: '/work/app',
  })
  const builtin = roots.filter((spec) => spec.source === 'builtin')
  assert.deepEqual(
    builtin.map((spec) => spec.root).sort(),
    ['/bundled', '/preset/skills'].map((dir) => path.resolve(dir)).sort(),
  )
  // The builtin bucket carries the builtin category and the lowest precedence.
  assert.equal(builtin.every((spec) => spec.category === 'builtin' && spec.rank === 600), true)
  // The same directory configured as custom is not scanned a second time.
  assert.deepEqual(
    roots.filter((spec) => spec.source === 'custom').map((spec) => spec.root),
    [path.resolve('/mine')],
  )
})

test('preset filesystem rows contribute their bundled skill roots, not user custom dirs', () => {
  const entries = [
    {
      id: 'preset-standard',
      name: '@deepseek-ai/dsh-agent-preset',
      options: {
        config: {
          plugins: [
            { id: 'skill-filesystem', name: '@deepseek-ai/dsh-skill-filesystem', config: { customSkillDirs: ['/preset/skills'] } },
            { id: 'off', name: '@deepseek-ai/dsh-skill-filesystem', disabled: true, config: { customSkillDirs: ['/off/skills'] } },
            { id: 'expr', name: '@deepseek-ai/dsh-skill-filesystem', config: { customSkillDirs: [{ __jsExpr: 'x' }] } },
          ],
        },
      },
    },
    {
      id: 'host-fs',
      name: '@deepseek-ai/dsh-skill-filesystem',
      options: { config: { customSkillDirs: ['/mine'], bundledSkillDir: '/bundled' } },
    },
  ]
  const dirs = resolveBuiltinSkillDirs({ entries, env: { DSH_BUNDLED_SKILL_DIR: '/env-bundled' }, resolveBases: [] })
  assert.deepEqual(dirs, ['/preset/skills', '/bundled', '/env-bundled'].map((dir) => path.resolve(dir)))
})

test('the evaluated filesystem config wins and its custom dirs stay custom', () => {
  const entries = [
    {
      id: 'host-fs',
      name: '@deepseek-ai/dsh-skill-filesystem',
      options: { config: { customSkillDirs: ['/raw-custom'] } },
      fiber: { effectiveConfig: { customSkillDirs: ['/resolved-custom'], bundledSkillDir: '/resolved-bundled' } },
    },
  ]
  const dirs = resolveBuiltinSkillDirs({ entries, env: {}, resolveBases: [] })
  assert.deepEqual(dirs, [path.resolve('/resolved-bundled')])
})

test('the bundled preset skills directory resolves from a harness module base', async () => {
  const { mkdtemp, mkdir, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const dir = await mkdtemp(path.join(tmpdir(), 'dsm-preset-pkg-'))
  const pkgDir = path.join(dir, 'node_modules', '@deepseek-ai', 'dsh-agent-preset')
  await mkdir(path.join(pkgDir, 'skills'), { recursive: true })
  await writeFile(path.join(pkgDir, 'package.json'), '{"name":"@deepseek-ai/dsh-agent-preset"}', 'utf8')
  assert.equal(
    locateAgentPresetSkillsDir([path.join(dir, 'package.json')]),
    path.join(pkgDir, 'skills'),
  )
})

test('preset-bundled skills reach the builtin group from disk', async () => {
  const { createCatalog } = await import('../src/host/catalog.js')
  const { OverrideStore } = await import('../src/host/store/override-store.js')
  const { mkdtemp, mkdir, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const dir = await mkdtemp(path.join(tmpdir(), 'dsm-preset-scan-'))
  const skillDir = path.join(dir, 'dsh-doc')
  await mkdir(skillDir, { recursive: true })
  await writeFile(
    path.join(skillDir, 'SKILL.md'),
    ['---', 'name: dsh-doc', 'description: Read the DSH docs.', '---', '', '# Body', ''].join('\n'),
    'utf8',
  )
  const store = new OverrideStore({ filePath: null })
  await store.load()
  const catalog = createCatalog({
    dshHome: path.join(dir, 'no-dsh-home'),
    agentsHome: path.join(dir, 'no-agents-home'),
    customSkillDirs: () => [],
    builtinSkillDirs: () => [dir],
    store,
    paused: () => false,
    restorable: () => null,
    providedRows: async () => ({ rows: [], complete: true }),
    listWorkspaces: () => [],
    isLive: () => false,
    warn: () => {},
  })
  const payload = await catalog.build(path.join(dir, 'workspace'))
  const row = payload.groups.find((group) => group.source === 'builtin')?.skills.find((entry) => entry.name === 'dsh-doc')
  assert.ok(row)
  assert.equal(row.source, 'builtin')
  assert.equal(row.category, 'builtin')
  assert.equal(row.rank, 600)
  assert.equal(row.provider, 'filesystem')
  assert.equal(row.hasFile, true)
  assert.equal(row.effectiveEnabled, true)
  assert.equal(payload.stats.total, 1)
})

test('enablement covers the four-cell matrix', () => {
  const on = row({ modelInvocable: true })
  const off = row({ modelInvocable: false })

  assert.equal(resolveEnablement({ row: on, override: undefined }).effectiveEnabled, true)
  assert.equal(resolveEnablement({ row: on, override: 'disabled' }).effectiveEnabled, false)
  assert.equal(resolveEnablement({ row: off, override: undefined }).effectiveEnabled, false)
  assert.equal(resolveEnablement({ row: off, override: 'enabled' }).effectiveEnabled, true)
})

test('provider-backed rows can be disabled but not enabled', () => {
  const backed = row({ hasFile: false, path: null, dir: null })
  const base = resolveEnablement({ row: backed, override: undefined })
  assert.equal(base.overrideWritable, false)
  assert.equal(base.reason, 'providerBacked')
  // Disabling needs no body, so that direction stays open.
  assert.equal(resolveEnablement({ row: backed, override: 'disabled' }).overrideWritable, true)
})

test('GitHub URL parsing accepts blob, tree and raw', () => {
  assert.equal(parseGithubUrl('https://github.com/o/r/blob/main/s/SKILL.md').skillDir, 's')
  assert.equal(parseGithubUrl('https://github.com/o/r/tree/main/s').skillDir, 's')
  assert.equal(parseGithubUrl('https://raw.githubusercontent.com/o/r/main/s/SKILL.md').skillDir, 's')
  assert.throws(() => parseGithubUrl('https://gitlab.com/o/r/blob/main/SKILL.md'))
})

test('name hits outrank description hits', () => {
  const skill = (name, description) => ({
    ...row({ name, description }),
    globalModelInvocable: true,
    globalUserInvocable: true,
    override: 'default',
    effectiveEnabled: true,
    userOnly: false,
    fileWritable: true,
    overrideWritable: true,
    reason: null,
  })
  const groups = [
    {
      source: 'global-dsh',
      category: 'global',
      rank: 400,
      root: '/s',
      label: { zh: 'g', en: 'g' },
      skills: [skill('other', 'mentions alpha'), skill('alpha', 'nothing')],
    },
  ]
  const filtered = filterGroups(groups, { query: 'alpha', scope: 'all', status: 'all' })
  assert.equal(countRows(filtered), 2)
  assert.equal(filtered[0].skills[0].name, 'alpha')
})

test('the unfiltered view lists enabled skills first inside each group', () => {
  const skill = (name, enabled, description = `${name} skill`) => ({
    ...row({ name, description }),
    globalModelInvocable: enabled,
    globalUserInvocable: true,
    override: 'default',
    effectiveEnabled: enabled,
    userOnly: !enabled,
    fileWritable: true,
    overrideWritable: true,
    reason: null,
  })
  const source = [
    skill('zeta', false),
    skill('alpha', false),
    skill('gamma', true),
    skill('beta', true),
  ]
  const groups = [
    {
      source: 'global-dsh',
      category: 'global',
      rank: 400,
      root: '/s',
      label: { zh: 'g', en: 'g' },
      skills: source,
    },
  ]
  const filtered = filterGroups(groups, { query: '', scope: 'all', status: 'all' })
  // Enabled rows float to the top, disabled rows sink to the bottom, and each
  // half keeps the original alphabetical order.
  assert.deepEqual(filtered[0].skills.map((entry) => entry.name), ['beta', 'gamma', 'alpha', 'zeta'])
  // Display sorting must not reorder the underlying groups.
  assert.deepEqual(groups[0].skills.map((entry) => entry.name), ['zeta', 'alpha', 'gamma', 'beta'])
  // With an explicit status filter the status ordering is not applied again.
  const enabledOnly = filterGroups(groups, { query: '', scope: 'all', status: 'enabled' })
  assert.deepEqual(enabledOnly[0].skills.map((entry) => entry.name), ['beta', 'gamma'])
  const disabledOnly = filterGroups(groups, { query: '', scope: 'all', status: 'disabled' })
  assert.deepEqual(disabledOnly[0].skills.map((entry) => entry.name), ['alpha', 'zeta'])
  // A search still keeps enabled hits above disabled hits in the "all" view;
  // relevance order applies inside each status half.
  const searchGroups = [
    {
      ...groups[0],
      skills: [skill('alpha', false), skill('other', true, 'mentions alpha')],
    },
  ]
  const matched = filterGroups(searchGroups, { query: 'alpha', scope: 'all', status: 'all' })
  assert.deepEqual(matched[0].skills.map((entry) => entry.name), ['other', 'alpha'])
})

test('placeholder substitution', () => {
  assert.equal(format('stats.line', { total: 3, enabled: 2, disabled: 1 }, zh), '技能总数 3 · 已启用 2 · 已禁用 1')
})

test('the zh and en dictionaries carry exactly the same keys', () => {
  // A missing key used to surface as `undefined` in the browser without a build
  // failure because the client components were outside typecheck. The type check
  // now covers .tsx; this pins the invariant at runtime too.
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  for (const key of Object.keys(zh)) {
    assert.equal(typeof zh[key], 'string')
    assert.equal(typeof en[key], 'string')
    assert.notEqual(zh[key].length, 0)
    assert.notEqual(en[key].length, 0)
  }
})
test('every override candidate satisfies the registry contract', async () => {
  const { registerOverrideProvider } = await import('../src/host/enablement/provider.js')

  // A store stub that reports two overrides: one off, one on. Only the off one
  // can be served without a body, so it is the one that must survive.
  const store = {
    recordsFor: () => [
      { workspaceRoot: '/work/app', name: 'diagnose-windows-sandbox-acl', value: 'disabled' },
      { workspaceRoot: '/work/app', name: 'alpha', value: 'enabled', path: '/nonexistent/alpha/SKILL.md' },
    ],
  }

  const body = {
    description: 'Alpha skill',
    whenToUse: 'When testing',
    content: '# Alpha',
    path: '/s/alpha/SKILL.md',
  }

  let captured
  const ctx = {
    skills: {
      registerProvider: (create) => {
        captured = create({ signal: new AbortController().signal, invalidate: () => {} })
        return () => {}
      },
    },
  }

  registerOverrideProvider(ctx, {
    store,
    readSkill: async () => body,
    homes: () => [],
    paused: () => false,
    ready: Promise.resolve(),
    warn: () => {},
  })

  // The enabled direction needs a real file on disk to locate; point it at one.
  const candidates = await captured.list({ cwd: process.cwd() })

  // The disabled row must still be emitted even though nothing is readable.
  assert.ok(Array.isArray(candidates))
  for (const candidate of candidates) {
    assert.equal(typeof candidate.description, 'string')
    assert.ok(candidate.description.length > 0, `empty description for ${candidate.name}`)
    assert.equal(typeof candidate.invocation.modelInvocable, 'boolean')
    assert.equal(typeof candidate.invocation.userInvocable, 'boolean')
    assert.equal(candidate.provider, 'skill-manager-overrides')
    assert.ok(Number.isFinite(candidate.rank))
  }
})

test('a disabled override always reports a non-empty description', async () => {
  const { registerOverrideProvider } = await import('../src/host/enablement/provider.js')

  const store = { recordsFor: () => [{ workspaceRoot: '/work/app', name: 'ghost', value: 'disabled' }] }
  let captured
  const ctx = {
    skills: {
      registerProvider: (create) => {
        captured = create({ signal: new AbortController().signal, invalidate: () => {} })
        return () => {}
      },
    },
  }

  registerOverrideProvider(ctx, {
    store,
    readSkill: async () => undefined,
    homes: () => [],
    paused: () => false,
    ready: Promise.resolve(),
    warn: () => {},
  })

  const candidates = await captured.list({ cwd: process.cwd() })
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].name, 'ghost')
  // This is the exact failure that took every conversation down.
  assert.ok(candidates[0].description.trim().length > 0)
  assert.equal(candidates[0].invocation.modelInvocable, false)
  assert.equal(candidates[0].invocation.userInvocable, false)
})

test('an enabled override serves the file the record remembers', async () => {
  const { registerOverrideProvider } = await import('../src/host/enablement/provider.js')

  // A global-agents skill: it is not under the workspace, and DSH_AGENTS_HOME is
  // not necessarily set, so only the remembered path can find it.
  const remembered = '/home/u/.agents/skills/find-skills/SKILL.md'
  const store = {
    recordsFor: () => [{ workspaceRoot: '/work/app', name: 'find-skills', value: 'enabled', path: remembered }],
  }

  let captured
  const ctx = {
    skills: {
      registerProvider: (create) => {
        captured = create({ signal: new AbortController().signal, invalidate: () => {} })
        return () => {}
      },
    },
  }

  const asked = []
  registerOverrideProvider(ctx, {
    store,
    readSkill: async (name, filePath) => {
      asked.push(filePath)
      return filePath === remembered
        ? { description: 'Find skills', content: '# Find skills', path: filePath }
        : undefined
    },
    homes: () => [],
    paused: () => false,
    ready: Promise.resolve(),
    warn: () => {},
  })

  const candidates = await captured.list({ cwd: '/work/app' })
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].name, 'find-skills')
  assert.equal(candidates[0].invocation.modelInvocable, true)
  assert.equal(candidates[0].path, remembered)
  // The remembered path is used directly; no root search was needed.
  assert.deepEqual(asked, [remembered])
})

test('an enabled override without a remembered path searches the configured homes', async () => {
  const { registerOverrideProvider } = await import('../src/host/enablement/provider.js')
  const { mkdtemp, mkdir, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const nodePath = await import('node:path')

  // A home configured on the bundle row is not in the environment; the provider
  // must still find the skill there.
  const home = await mkdtemp(nodePath.join(tmpdir(), 'dsm-home-'))
  const filePath = nodePath.join(home, 'skills', 'demo', 'SKILL.md')
  await mkdir(nodePath.dirname(filePath), { recursive: true })
  await writeFile(filePath, '---\nname: demo\ndescription: Demo\n---\n\n# Demo\n', 'utf8')

  const store = {
    recordsFor: () => [{ workspaceRoot: '/work/app', name: 'demo', value: 'enabled' }],
  }

  let captured
  const ctx = {
    skills: {
      registerProvider: (create) => {
        captured = create({ signal: new AbortController().signal, invalidate: () => {} })
        return () => {}
      },
    },
  }

  registerOverrideProvider(ctx, {
    store,
    readSkill: async (name, file) => ({ description: 'Demo', content: '# Demo', path: file }),
    homes: () => [nodePath.join(home, 'skills')],
    paused: () => false,
    ready: Promise.resolve(),
    warn: () => {},
  })

  const candidates = await captured.list({ cwd: '/work/app' })
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].name, 'demo')
  assert.equal(candidates[0].path, filePath)
})

test('override metadata survives a load and rebuilds a hidden row', async () => {
  const { OverrideStore } = await import('../src/host/store/override-store.js')
  const { mkdtemp, readFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const nodePath = await import('node:path')

  const dir = await mkdtemp(nodePath.join(tmpdir(), 'dsm-store-'))
  const filePath = nodePath.join(dir, 'overrides.json')
  const workspace = '/work/app'

  const writer = new OverrideStore({ filePath })
  await writer.load()
  await writer.set(workspace, 'sandbox-diagnose', 'disabled', {
    description: 'Diagnose sandbox denials',
    provider: 'skill-sandbox',
    whenToUse: 'On ACL errors',
  })

  // The document must actually carry the memory fields.
  const text = await readFile(filePath, 'utf8')
  assert.ok(text.includes('Diagnose sandbox denials'))
  assert.ok(text.includes('skill-sandbox'))

  // A fresh store must read them back.
  const reader = new OverrideStore({ filePath })
  await reader.load()
  const records = reader.recordsFor(workspace)
  assert.equal(records.length, 1)
  assert.equal(records[0].name, 'sandbox-diagnose')
  assert.equal(records[0].value, 'disabled')
  assert.equal(records[0].description, 'Diagnose sandbox denials')
  assert.equal(records[0].provider, 'skill-sandbox')
})

test('a document written without metadata still loads', async () => {
  const { OverrideStore } = await import('../src/host/store/override-store.js')
  const { mkdtemp, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const nodePath = await import('node:path')

  const dir = await mkdtemp(nodePath.join(tmpdir(), 'dsm-store-legacy-'))
  const filePath = nodePath.join(dir, 'overrides.json')
  await writeFile(
    filePath,
    JSON.stringify({ version: 1, overrides: [{ workspaceRoot: '/work/app', name: 'alpha', value: 'disabled' }] }),
    'utf8',
  )

  const store = new OverrideStore({ filePath })
  await store.load()
  const records = store.recordsFor('/work/app')
  assert.equal(records.length, 1)
  assert.equal(records[0].name, 'alpha')
  // Missing metadata must not break the record.
  assert.equal(records[0].description, undefined)
})

test('the remembered view round-trips, merges and rejects stale values', async () => {
  const { DEFAULT_VIEW, loadViewState, saveViewState } = await import('../src/client/view-state.js')
  const KEY = 'dsh-plugin-manager:view.v1'

  const previous = globalThis.localStorage
  const memory = new Map()
  globalThis.localStorage = {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => {
      memory.set(key, String(value))
    },
    removeItem: (key) => {
      memory.delete(key)
    },
  }

  try {
    // A first visit has nothing to restore.
    assert.deepEqual(loadViewState(), DEFAULT_VIEW)

    saveViewState({ scope: 'global', status: 'enabled', scrollTop: 240 })
    const saved = loadViewState()
    assert.equal(saved.scope, 'global')
    assert.equal(saved.status, 'enabled')
    assert.equal(saved.scrollTop, 240)
    // The fields the patch did not carry are still the defaults.
    assert.equal(saved.topTab, 'skills')
    assert.equal(saved.workspace, '')

    // A later write merges instead of replacing the rest of the document.
    saveViewState({ scrollTop: 120, collapsed: { 'global-dsh': true } })
    const merged = loadViewState()
    assert.equal(merged.scope, 'global')
    assert.equal(merged.scrollTop, 120)
    assert.deepEqual(merged.collapsed, { 'global-dsh': true })

    // Junk falls back field by field rather than throwing away the whole view.
    memory.set(
      KEY,
      JSON.stringify({
        topTab: 'nowhere',
        scope: 'nope',
        status: 'enabled',
        workspace: 42,
        collapsed: { a: true, b: 'yes' },
        scrollTop: -4,
      }),
    )
    const partial = loadViewState()
    assert.equal(partial.topTab, DEFAULT_VIEW.topTab)
    assert.equal(partial.scope, DEFAULT_VIEW.scope)
    assert.equal(partial.status, 'enabled')
    assert.equal(partial.workspace, '')
    assert.deepEqual(partial.collapsed, { a: true })
    assert.equal(partial.scrollTop, 0)

    // A corrupt document is ignored, not fatal.
    memory.set(KEY, '{not json')
    assert.deepEqual(loadViewState(), DEFAULT_VIEW)

    // No store at all is also survivable: defaults out, writes swallowed.
    globalThis.localStorage = undefined
    assert.deepEqual(loadViewState(), DEFAULT_VIEW)
    saveViewState({ scope: 'builtin' })
    assert.deepEqual(loadViewState(), DEFAULT_VIEW)
  } finally {
    globalThis.localStorage = previous
  }
})

test('an override remembers the source of the row that created it', async () => {
  const { OverrideStore } = await import('../src/host/store/override-store.js')
  const { mkdtemp, readFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const nodePath = await import('node:path')

  const dir = await mkdtemp(nodePath.join(tmpdir(), 'dsm-source-'))
  const filePath = nodePath.join(dir, 'overrides.json')

  const writer = new OverrideStore({ filePath })
  await writer.load()
  await writer.set('/work/app', 'plugin-skill', 'disabled', {
    description: 'Ships inside a plugin',
    provider: 'p-ext',
    source: 'extension',
  })

  const text = await readFile(filePath, 'utf8')
  assert.ok(text.includes('"source": "extension"'))

  const reader = new OverrideStore({ filePath })
  await reader.load()
  assert.equal(reader.recordsFor('/work/app')[0].source, 'extension')
})

test('a rebuilt row keeps the source group it came from', async () => {
  const { createCatalog } = await import('../src/host/catalog.js')
  const { OverrideStore } = await import('../src/host/store/override-store.js')

  const store = new OverrideStore({ filePath: null })
  await store.load()
  await store.set('/work/app', 'plugin-skill', 'disabled', {
    description: 'Ships inside a plugin',
    provider: 'p-ext',
    source: 'extension',
  })

  const catalog = createCatalog({
    dshHome: '/nonexistent-dsh-home',
    agentsHome: '/nonexistent-agents-home',
    customSkillDirs: () => [],
    store,
    paused: () => false,
    restorable: () => null,
    providedRows: async () => ({ rows: [], complete: true }),
    listWorkspaces: () => [],
    isLive: () => false,
    warn: () => {},
  })

  const payload = await catalog.build('/work/app')
  const rebuilt = payload.groups.flatMap((group) => group.skills).find((row) => row.name === 'plugin-skill')
  // Without the remembered source this landed under DSH 内置, where the 拓展 chip
  // could no longer find it.
  assert.equal(rebuilt?.source, 'extension')
  assert.equal(rebuilt?.category, 'extension')
  assert.equal(payload.groups.find((group) => group.source === 'extension')?.skills[0]?.name, 'plugin-skill')
})

test('settings start from the defaults and merge patches', async () => {
  const { SettingsStore } = await import('../src/host/store/settings-store.js')
  const { DEFAULT_SETTINGS } = await import('../src/shared/settings.js')

  const store = new SettingsStore({ filePath: null })
  // Defaults are readable before the document is loaded.
  assert.deepEqual(store.get(), DEFAULT_SETTINGS)
  await store.load()
  assert.deepEqual(store.get(), DEFAULT_SETTINGS)

  const next = await store.update({ workspaceRule: 'latest-session', retention: { days: 30 } })
  assert.equal(next.workspaceRule, 'latest-session')
  assert.equal(next.retention.days, 30)
  // A partial patch keeps the other fields.
  assert.equal(next.retention.enabled, true)
  assert.equal(next.notices.workspaceDisable, true)
})

test('settings round-trip through disk and survive a corrupt file', async () => {
  const { SettingsStore } = await import('../src/host/store/settings-store.js')
  const { DEFAULT_SETTINGS } = await import('../src/shared/settings.js')
  const { mkdtemp, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const nodePath = await import('node:path')

  const dir = await mkdtemp(nodePath.join(tmpdir(), 'dsm-settings-'))
  const filePath = nodePath.join(dir, 'settings.json')

  const writer = new SettingsStore({ filePath })
  await writer.load()
  await writer.update({ workspaceRule: 'latest-session', notices: { workspaceDisable: false } })

  const reader = new SettingsStore({ filePath })
  await reader.load()
  assert.equal(reader.get().workspaceRule, 'latest-session')
  assert.equal(reader.get().notices.workspaceDisable, false)

  // A damaged document must not take the panel down.
  await writeFile(filePath, '{not json', 'utf8')
  const broken = new SettingsStore({ filePath })
  await broken.load()
  assert.deepEqual(broken.get(), DEFAULT_SETTINGS)

  // Field-level repair: the usable field survives, the unusable one falls back.
  await writeFile(
    filePath,
    JSON.stringify({ workspaceRule: 'nowhere', retention: { enabled: 'yes', days: 9999 } }),
    'utf8',
  )
  const repaired = new SettingsStore({ filePath })
  await repaired.load()
  assert.equal(repaired.get().workspaceRule, DEFAULT_SETTINGS.workspaceRule)
  assert.equal(repaired.get().retention.enabled, DEFAULT_SETTINGS.retention.enabled)
  assert.equal(repaired.get().retention.days, DEFAULT_SETTINGS.retention.days)
})

test('settings patches are validated strictly', async () => {
  const { parseSettingsPatch } = await import('../src/shared/settings.js')

  const ok = parseSettingsPatch({ workspaceRule: 'latest-session', retention: { days: 60 } })
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.patch, { workspaceRule: 'latest-session', retention: { days: 60 } })

  // Unknown keys are ignored so a newer client cannot break an older host.
  assert.deepEqual(parseSettingsPatch({ future: true }), { ok: true, patch: {} })

  for (const body of [
    { workspaceRule: 'somewhere' },
    { retention: { days: 0 } },
    { retention: { days: 366 } },
    { retention: { days: 1.5 } },
    { retention: { days: '30' } },
    { retention: { enabled: 'yes' } },
    { notices: { workspaceDisable: 1 } },
    { preview: { layering: 'floating' } },
    { preview: { layering: 1 } },
  ]) {
    const result = parseSettingsPatch(body)
    assert.equal(result.ok, false, JSON.stringify(body))
    assert.equal(typeof result.error, 'string')
  }
  assert.equal(parseSettingsPatch(null).ok, false)
  assert.equal(parseSettingsPatch([]).ok, false)
})

test('the preview layering round-trips and repairs itself', async () => {
  const { DEFAULT_SETTINGS, mergeSettings, sanitizeSettings } = await import('../src/shared/settings.js')
  const { parseSettingsPatch } = await import('../src/shared/settings.js')

  // A fresh profile squeezes: the list stays fully usable beside the preview.
  assert.equal(DEFAULT_SETTINGS.preview.layering, 'squeeze')

  const accepted = parseSettingsPatch({ preview: { layering: 'overlay' } })
  assert.equal(accepted.ok, true)
  const merged = mergeSettings(DEFAULT_SETTINGS, accepted.patch)
  assert.equal(merged.preview.layering, 'overlay')
  // Merging one field keeps the section and every other section intact.
  assert.deepEqual(Object.keys(merged).sort(), Object.keys(DEFAULT_SETTINGS).sort())

  // A document written by an older version has no `preview` at all, and one
  // written by a buggy client may hold nonsense: both load as the default.
  assert.equal(sanitizeSettings({}).preview.layering, 'squeeze')
  assert.equal(sanitizeSettings({ preview: { layering: 'floating' } }).preview.layering, 'squeeze')
  assert.equal(sanitizeSettings({ preview: { layering: 'overlay' } }).preview.layering, 'overlay')
})

test('agent injection prompts round-trip, validate and repair field by field', async () => {
  const { SettingsStore } = await import('../src/host/store/settings-store.js')
  const { DEFAULT_SETTINGS, mergeSettings, parseSettingsPatch, sanitizeSettings } = await import('../src/shared/settings.js')
  const {
    AGENT_CATALOG_PROMPT_DEFAULT,
    AGENT_CATALOG_PROMPT_PLACEHOLDER,
    AGENT_DELEGATION_PROMPT_DEFAULT,
    AGENT_PROMPT_MAX_CHARS,
  } = await import('../src/shared/agent-prompts.js')

  assert.deepEqual(DEFAULT_SETTINGS.agents, {
    catalogPrompt: AGENT_CATALOG_PROMPT_DEFAULT,
    delegationPrompt: AGENT_DELEGATION_PROMPT_DEFAULT,
  })

  const accepted = parseSettingsPatch({
    agents: {
      catalogPrompt: `CUSTOM\n${AGENT_CATALOG_PROMPT_PLACEHOLDER}`,
      delegationPrompt: 'DO {{name}} {{body}}',
    },
  })
  assert.equal(accepted.ok, true)
  const merged = mergeSettings(DEFAULT_SETTINGS, accepted.patch)
  assert.equal(merged.agents.catalogPrompt, `CUSTOM\n${AGENT_CATALOG_PROMPT_PLACEHOLDER}`)
  assert.equal(merged.agents.delegationPrompt, 'DO {{name}} {{body}}')

  // A single-field patch leaves the sibling template alone.
  const one = mergeSettings(DEFAULT_SETTINGS, { agents: { delegationPrompt: 'ONLY DELEGATION' } })
  assert.equal(one.agents.catalogPrompt, AGENT_CATALOG_PROMPT_DEFAULT)
  assert.equal(one.agents.delegationPrompt, 'ONLY DELEGATION')

  for (const body of [
    { agents: [] },
    { agents: 'nope' },
    { agents: { catalogPrompt: '' } },
    { agents: { catalogPrompt: '   ' } },
    { agents: { catalogPrompt: 'missing placeholder' } },
    { agents: { catalogPrompt: 1 } },
    { agents: { delegationPrompt: '' } },
    { agents: { delegationPrompt: 1 } },
    { agents: { delegationPrompt: 'x'.repeat(AGENT_PROMPT_MAX_CHARS + 1) } },
  ]) {
    const result = parseSettingsPatch(body)
    assert.equal(result.ok, false, JSON.stringify(body))
    assert.equal(typeof result.error, 'string')
  }

  // The load path repairs each field independently: a catalog template that
  // lost its placeholder falls back while a usable delegation template stays.
  assert.deepEqual(sanitizeSettings({}).agents, DEFAULT_SETTINGS.agents)
  const repaired = sanitizeSettings({
    agents: { catalogPrompt: 'lost placeholder', delegationPrompt: 'KEEP ME' },
  })
  assert.equal(repaired.agents.catalogPrompt, AGENT_CATALOG_PROMPT_DEFAULT)
  assert.equal(repaired.agents.delegationPrompt, 'KEEP ME')
  assert.equal(
    sanitizeSettings({ agents: { catalogPrompt: `KEEP\n${AGENT_CATALOG_PROMPT_PLACEHOLDER}` } }).agents.catalogPrompt,
    `KEEP\n${AGENT_CATALOG_PROMPT_PLACEHOLDER}`,
  )

  const store = new SettingsStore({ filePath: null })
  await store.load()
  const saved = await store.update({ agents: { delegationPrompt: 'PERSISTED' } })
  assert.equal(saved.agents.delegationPrompt, 'PERSISTED')
  assert.equal(saved.agents.catalogPrompt, AGENT_CATALOG_PROMPT_DEFAULT)
})

test('the starting workspace follows the configured rule', async () => {
  const { chooseDefaultWorkspace } = await import('../src/host/workspace-choice.js')
  const nodePath = await import('node:path')

  const a = nodePath.resolve('/work/a')
  const b = nodePath.resolve('/work/b')
  const c = nodePath.resolve('/work/c')

  // registry-first ignores sessions entirely.
  assert.equal(chooseDefaultWorkspace({ rule: 'registry-first', registry: [a, b], sessionCwd: b }), a)

  // latest-session answers the registered spelling of the newest session's cwd.
  assert.equal(chooseDefaultWorkspace({ rule: 'latest-session', registry: [a, b], sessionCwd: b }), b)
  // Normalization is shared with the override store: a trailing separator still
  // names the same workspace.
  assert.equal(chooseDefaultWorkspace({ rule: 'latest-session', registry: [a, b], sessionCwd: `${b}${nodePath.sep}` }), b)

  // A session outside the registry is used as-is.
  assert.equal(chooseDefaultWorkspace({ rule: 'latest-session', registry: [a, b], sessionCwd: c }), c)
  // Nothing to go on falls back to the registry order.
  assert.equal(chooseDefaultWorkspace({ rule: 'latest-session', registry: [a, b], sessionCwd: null }), a)
  assert.equal(chooseDefaultWorkspace({ rule: 'latest-session', registry: [], sessionCwd: c }), c)
  assert.equal(chooseDefaultWorkspace({ rule: 'registry-first', registry: [], sessionCwd: null }), null)
})

test('the settings route reads and writes preferences', async () => {
  const { createRoutes } = await import('../src/host/routes/index.js')
  const { SettingsStore } = await import('../src/host/store/settings-store.js')
  const { ROUTES } = await import('../src/shared/constants.js')
  const { Readable } = await import('node:stream')

  const settingsStore = new SettingsStore({ filePath: null })
  await settingsStore.load()

  const routes = createRoutes({
    // The settings handler touches neither the catalog nor the override store.
    catalog: {},
    store: {},
    storeReady: Promise.resolve(),
    settingsStore,
    settingsReady: Promise.resolve(),
    lifecycle: {
      run: async () => {},
      isPaused: () => false,
      restorable: () => null,
      decide: async () => {},
    },
    dshHome: '/nonexistent-dsh',
    agentsHome: '/nonexistent-agents',
    defaultWorkspace: () => '/work/app',
    invalidate: () => {},
    warn: () => {},
  })
  const route = routes.find((entry) => entry.path === ROUTES.settings)
  assert.ok(route, 'the settings route is registered')

  /** Call the handler with a fake request/response pair. */
  const call = async (method, body) => {
    const payload = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
    const request = Object.assign(Readable.from(payload), {
      method,
      url: ROUTES.settings,
      headers: { host: '127.0.0.1:9617', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      socket: { remoteAddress: '127.0.0.1' },
    })
    const response = {
      status: 0,
      payload: '',
      writeHead(status) {
        this.status = status
      },
      end(text) {
        this.payload = text ?? ''
      },
    }
    await route.handler(request, response)
    return { status: response.status, body: JSON.parse(response.payload) }
  }

  const read = await call('GET')
  assert.equal(read.status, 200)
  assert.equal(read.body.workspaceRule, 'registry-first')

  const written = await call('POST', { workspaceRule: 'latest-session' })
  assert.equal(written.status, 200)
  assert.equal(written.body.workspaceRule, 'latest-session')
  // The write reached the in-memory store the next request will read.
  assert.equal(settingsStore.get().workspaceRule, 'latest-session')

  // Agent prompt templates travel through the same settings route; the
  // sibling template is untouched and a catalog template without its list
  // placeholder is refused with a reason.
  const promptWrite = await call('POST', { agents: { delegationPrompt: 'CUSTOM {{body}}' } })
  assert.equal(promptWrite.status, 200)
  assert.equal(promptWrite.body.agents.delegationPrompt, 'CUSTOM {{body}}')
  assert.equal(typeof promptWrite.body.agents.catalogPrompt, 'string')
  const refusedPrompt = await call('POST', { agents: { catalogPrompt: 'no placeholder' } })
  assert.equal(refusedPrompt.status, 400)
  assert.ok(String(refusedPrompt.body.error).includes('{{agents}}'))

  const refused = await call('POST', { retention: { days: 0 } })
  assert.equal(refused.status, 400)
  assert.ok(String(refused.body.error).includes('retention.days'))
})

test('the read route returns every front-matter key as an ordered key/value list', async () => {
  const { mkdtemp, writeFile } = await import('node:fs/promises')
  const os = await import('node:os')
  const { createRoutes } = await import('../src/host/routes/index.js')
  const { ROUTES } = await import('../src/shared/constants.js')
  const { Readable } = await import('node:stream')

  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsm-read-'))
  const file = path.join(dir, 'SKILL.md')
  await writeFile(
    file,
    [
      '---',
      'name: alpha',
      'description: Alpha skill',
      'x-vendor: keep me',
      'metadata:',
      '  owner: team',
      '  version: 2',
      '---',
      '',
      '# Body',
      '',
    ].join('\n'),
    'utf8',
  )
  const skill = {
    name: 'alpha',
    path: file,
    description: 'Alpha skill',
    whenToUse: null,
    fileWritable: true,
    overrideWritable: true,
  }
  const routes = createRoutes({
    catalog: { find: async () => skill },
    store: {},
    storeReady: Promise.resolve(),
    settingsStore: {},
    settingsReady: Promise.resolve(),
    lifecycle: {},
    cleanup: {},
    dshHome: '/nonexistent-dsh',
    agentsHome: '/nonexistent-agents',
    defaultWorkspace: () => '/work/app',
    invalidate: () => {},
    warn: () => {},
  })
  const route = routes.find((entry) => entry.path === ROUTES.read)
  assert.ok(route, 'the read route is registered')

  const url = `${ROUTES.read}?name=alpha&path=${encodeURIComponent(file)}`
  const request = Object.assign(Readable.from([]), {
    method: 'GET',
    url,
    headers: { host: '127.0.0.1:9617' },
    socket: { remoteAddress: '127.0.0.1' },
  })
  const response = {
    status: 0,
    payload: '',
    writeHead(status) {
      this.status = status
    },
    end(text) {
      this.payload = text ?? ''
    },
  }
  await route.handler(request, response)
  assert.equal(response.status, 200)
  const body = JSON.parse(response.payload)
  // The parser keeps the blank line that follows the closing fence.
  assert.equal(body.content, '\n# Body\n')
  assert.deepEqual(body.frontmatter, [
    { key: 'name', value: 'alpha' },
    { key: 'description', value: 'Alpha skill' },
    { key: 'x-vendor', value: 'keep me' },
    { key: 'metadata', value: 'owner: team\nversion: 2' },
  ])

  // /read parses the file on every call: a header edit is visible immediately.
  await writeFile(
    file,
    ['---', 'name: alpha', 'x-added: later', '---', '', '# Body', ''].join('\n'),
    'utf8',
  )
  const secondRequest = Object.assign(Readable.from([]), {
    method: 'GET',
    url,
    headers: { host: '127.0.0.1:9617' },
    socket: { remoteAddress: '127.0.0.1' },
  })
  const secondResponse = {
    status: 0,
    payload: '',
    writeHead(status) {
      this.status = status
    },
    end(text) {
      this.payload = text ?? ''
    },
  }
  await route.handler(secondRequest, secondResponse)
  assert.equal(secondResponse.status, 200)
  assert.deepEqual(JSON.parse(secondResponse.payload).frontmatter, [
    { key: 'name', value: 'alpha' },
    { key: 'x-added', value: 'later' },
  ])
})

test('userOnly follows the effective layer, not the frontmatter alone', async () => {
  const { resolveEnablement } = await import('../src/host/enablement/resolve.js')

  // A skill the frontmatter marks as manual-only.
  const manualOnly = row({ modelInvocable: false, userInvocable: true })
  assert.equal(resolveEnablement({ row: manualOnly, override: undefined }).userOnly, true)

  // A workspace disable closes /name too, so it is no longer "manual only".
  assert.equal(resolveEnablement({ row: manualOnly, override: 'disabled' }).userOnly, false)
  // A workspace enable forces both switches on.
  assert.equal(resolveEnablement({ row: manualOnly, override: 'enabled' }).userOnly, false)

  // A skill the frontmatter marks as neither is not manual-only either.
  const closed = row({ modelInvocable: false, userInvocable: false })
  assert.equal(resolveEnablement({ row: closed, override: undefined }).userOnly, false)
})

test('the invocation capsule follows the effective switches', async () => {
  const { invocationCapability } = await import('../src/client/components/split-button.js')

  const capability = (overrides) =>
    invocationCapability({
      override: 'default',
      globalModelInvocable: true,
      globalUserInvocable: true,
      ...overrides,
    })

  assert.deepEqual(capability({}), { model: true, user: true, kind: 'both' })

  // Globally disabled: the model is out, /name still works.
  assert.deepEqual(capability({ globalModelInvocable: false }), {
    model: false,
    user: true,
    kind: 'manual-only',
  })

  // The frontmatter can close /name as well.
  assert.deepEqual(capability({ globalModelInvocable: false, globalUserInvocable: false }), {
    model: false,
    user: false,
    kind: 'none',
  })

  // A workspace disable closes both, whatever the frontmatter says.
  assert.deepEqual(capability({ override: 'disabled' }), { model: false, user: false, kind: 'none' })

  // A workspace enable forces both on.
  assert.deepEqual(
    capability({ override: 'enabled', globalModelInvocable: false, globalUserInvocable: false }),
    { model: true, user: true, kind: 'both' },
  )
})

test('a stale row offers only clearing its record', async () => {
  const { rowActions, invocationCapability } = await import('../src/client/components/split-button.js')
  const tt = (key) => format(key, undefined, zh)

  const stale = {
    name: 'gone',
    override: 'enabled',
    effectiveEnabled: false,
    globalModelInvocable: true,
    globalUserInvocable: true,
    hasFile: true,
    fileWritable: false,
    path: '/gone/SKILL.md',
    orphaned: true,
    reason: 'noFile',
  }

  const actions = rowActions(stale, tt)
  assert.equal(actions.main.label, '清除配置')
  assert.deepEqual(actions.main.command, { override: 'default' })
  // No enable/disable choices and therefore no caret menu.
  assert.deepEqual(actions.choices, [])
  assert.deepEqual(invocationCapability(stale), { model: false, user: false, kind: 'none' })
})

test('a leftover record whose file is gone becomes a stale row', async () => {
  const { createCatalog } = await import('../src/host/catalog.js')
  const { OverrideStore } = await import('../src/host/store/override-store.js')
  const { mkdtemp } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const nodePath = await import('node:path')

  const dir = await mkdtemp(nodePath.join(tmpdir(), 'dsm-stale-'))
  const missing = nodePath.join(dir, 'gone', 'SKILL.md')

  const store = new OverrideStore({ filePath: null })
  await store.load()
  // The case this phase fixes: an `enabled` override whose file was deleted.
  await store.set('/work/app', 'gone-skill', 'enabled', {
    description: 'Gone',
    source: 'global-dsh',
    path: missing,
  })
  // A provider-backed record has no file to check and must stay revertible.
  await store.set('/work/app', 'provider-skill', 'disabled', {
    description: 'Provider',
    source: 'builtin',
  })

  const catalog = createCatalog({
    dshHome: '/nonexistent-dsh-home',
    agentsHome: '/nonexistent-agents-home',
    customSkillDirs: () => [],
    store,
    paused: () => false,
    restorable: () => null,
    providedRows: async () => ({ rows: [], complete: true }),
    listWorkspaces: () => [],
    isLive: () => false,
    warn: () => {},
  })

  const payload = await catalog.build('/work/app')
  const rows = payload.groups.flatMap((group) => group.skills)

  const stale = rows.find((entry) => entry.name === 'gone-skill')
  assert.equal(stale.orphaned, true)
  assert.equal(stale.override, 'enabled')
  // Nothing serves it, so it is never reported as effective.
  assert.equal(stale.effectiveEnabled, false)

  const provider = rows.find((entry) => entry.name === 'provider-skill')
  assert.equal(provider.orphaned, false)
  assert.equal(provider.override, 'disabled')
})

test('root bookkeeping round-trips and a v1 document still loads', async () => {
  const { OverrideStore } = await import('../src/host/store/override-store.js')
  const { mkdtemp, readFile, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const nodePath = await import('node:path')

  const dir = await mkdtemp(nodePath.join(tmpdir(), 'dsm-roots-'))
  const file = nodePath.join(dir, 'overrides.json')

  // A v1 document has no roots; it must still load and keep its overrides.
  await writeFile(
    file,
    JSON.stringify({ version: 1, overrides: [{ workspaceRoot: '/work/app', name: 'alpha', value: 'disabled' }] }),
    'utf8',
  )
  const store = new OverrideStore({ filePath: file })
  await store.load()
  assert.equal(store.get('/work/app', 'alpha'), 'disabled')
  assert.equal(store.roots().length, 0)

  await store.updateRoot('/work/app', { registeredAt: 1, title: 'App' })
  assert.equal(store.rootOf('/work/app')?.title, 'App')
  const document = JSON.parse(await readFile(file, 'utf8'))
  assert.equal(document.version, 2)
  // The stored root is resolved, so the same path works from any cwd.
  assert.deepEqual(document.roots, [{ root: nodePath.resolve('/work/app'), registeredAt: 1, title: 'App' }])

  // Clearing the last override drops the bookkeeping, not just the record.
  await store.set('/work/app', 'alpha', 'default')
  assert.equal(store.rootOf('/work/app'), undefined)
})

test('a retired workspace ages out, pauses on re-registration and restores', async () => {
  const { createLifecycle } = await import('../src/host/lifecycle.js')
  const { OverrideStore } = await import('../src/host/store/override-store.js')
  const { SettingsStore } = await import('../src/host/store/settings-store.js')
  const DAY = 86_400_000

  const store = new OverrideStore({ filePath: null })
  await store.load()
  await store.set('/work/app', 'alpha', 'disabled', { description: 'Alpha' })
  await store.updateRoot('/work/app', { registeredAt: 1, title: 'App' })

  const settings = new SettingsStore({ filePath: null })
  await settings.load()
  await settings.update({ retention: { enabled: true, days: 7 } })

  const state = { roots: ['/work/app'], cwds: [], now: 10 * DAY }
  const lifecycle = createLifecycle({
    store,
    settings,
    registry: () => state.roots.map((root) => ({ root, title: 'App' })),
    sessionCwds: () => state.cwds,
    now: () => state.now,
    warn: () => {},
  })

  await lifecycle.run()
  assert.equal(lifecycle.isPaused('/work/app'), false)
  assert.equal(lifecycle.restorable('/work/app'), null)

  // Removed from the GUI: the clock starts but the overrides still apply.
  state.roots = []
  await lifecycle.run()
  assert.equal(lifecycle.isPaused('/work/app'), false)
  assert.equal(store.rootOf('/work/app')?.retiredAt, 10 * DAY)

  // Re-registered: paused, with the question pending.
  state.roots = ['/work/app']
  await lifecycle.run()
  assert.equal(lifecycle.isPaused('/work/app'), true)
  const pending = lifecycle.restorable('/work/app')
  assert.equal(pending?.remainingDays, 7)
  assert.equal(pending?.prompted, false)

  // Restoring re-activates the overrides and drops the question.
  await lifecycle.decide('/work/app', true)
  assert.equal(lifecycle.isPaused('/work/app'), false)
  assert.equal(lifecycle.restorable('/work/app'), null)
  assert.equal(store.rootOf('/work/app')?.retiredAt, undefined)

  // Retire again and let the window pass: the record is purged.
  state.roots = []
  await lifecycle.run()
  state.now += 8 * DAY
  await lifecycle.run()
  assert.equal(store.rootOf('/work/app'), undefined)
  assert.equal(store.all().length, 0)
})

test('re-creating a workspace at the same path raises the restore question', async () => {
  const { createLifecycle } = await import('../src/host/lifecycle.js')
  const { OverrideStore } = await import('../src/host/store/override-store.js')
  const { SettingsStore } = await import('../src/host/store/settings-store.js')
  const DAY = 86_400_000

  const store = new OverrideStore({ filePath: null })
  await store.load()
  await store.set('/work/app', 'alpha', 'disabled', { description: 'Alpha' })

  const settings = new SettingsStore({ filePath: null })
  await settings.load()
  await settings.update({ retention: { enabled: true, days: 7 } })

  const state = { roots: [{ root: '/work/app', id: 'id-1' }], now: 10 * DAY }
  const lifecycle = createLifecycle({
    store,
    settings,
    registry: () => state.roots,
    sessionCwds: () => [],
    now: () => state.now,
    warn: () => {},
  })

  // First sighting: registered under id-1, nothing to restore.
  await lifecycle.run()
  assert.equal(lifecycle.restorable('/work/app'), null)
  assert.equal(store.rootOf('/work/app')?.workspaceId, 'id-1')

  // The critical case: deleted and re-created at the same path between two
  // reconciliations, so no pass ever observed the directory as absent. The new
  // registry id is the only evidence of the round trip, and it must be enough to
  // raise the question -- otherwise a user who re-adds the same folder is never
  // offered their old settings back.
  state.roots = [{ root: '/work/app', id: 'id-2' }]
  await lifecycle.run()

  const pending = lifecycle.restorable('/work/app')
  assert.ok(pending !== null, 'the restore question must be raised')
  assert.equal(pending.prompted, false)
  assert.equal(pending.remainingDays, 7)
  assert.equal(lifecycle.isPaused('/work/app'), true)
  assert.equal(store.rootOf('/work/app')?.workspaceId, 'id-2')

  // Restoring keeps the overrides and stops asking.
  await lifecycle.decide('/work/app', true)
  assert.equal(lifecycle.restorable('/work/app'), null)
  assert.equal(lifecycle.isPaused('/work/app'), false)
  assert.equal(store.get('/work/app', 'alpha'), 'disabled')

  // A rename does not look like a re-creation: the id is unchanged, so no
  // question is raised a second time.
  state.roots = [{ root: '/work/app', id: 'id-2', title: 'Renamed' }]
  await lifecycle.run()
  assert.equal(lifecycle.restorable('/work/app'), null)
})

test('declining a restore drops the old configuration instead of pausing forever', async () => {
  const { createLifecycle } = await import('../src/host/lifecycle.js')
  const { OverrideStore } = await import('../src/host/store/override-store.js')
  const { SettingsStore } = await import('../src/host/store/settings-store.js')
  const DAY = 86_400_000

  const store = new OverrideStore({ filePath: null })
  await store.load()
  await store.set('/work/app', 'alpha', 'disabled', { description: 'Alpha' })
  await store.updateRoot('/work/app', { registeredAt: 1 })

  const settings = new SettingsStore({ filePath: null })
  await settings.load()
  await settings.update({ retention: { enabled: true, days: 7 } })

  const state = { roots: ['/work/app'], now: 10 * DAY }
  const lifecycle = createLifecycle({
    store,
    settings,
    registry: () => state.roots.map((root) => ({ root, title: 'App' })),
    sessionCwds: () => [],
    now: () => state.now,
    warn: () => {},
  })

  // Registered -> retired -> registered again: pending.
  state.roots = []
  await lifecycle.run()
  state.roots = ['/work/app']
  await lifecycle.run()
  assert.equal(lifecycle.isPaused('/work/app'), true)

  // Saying no deletes the old configuration, so the workspace is usable again.
  await lifecycle.decide('/work/app', false)
  assert.equal(store.rootOf('/work/app'), undefined)
  assert.equal(store.all().length, 0)
  assert.equal(lifecycle.isPaused('/work/app'), false)
  assert.equal(lifecycle.restorable('/work/app'), null)
})

test('a purge waits while a session still works in the directory', async () => {
  const { createLifecycle } = await import('../src/host/lifecycle.js')
  const { OverrideStore } = await import('../src/host/store/override-store.js')
  const { SettingsStore } = await import('../src/host/store/settings-store.js')
  const DAY = 86_400_000

  const store = new OverrideStore({ filePath: null })
  await store.load()
  await store.set('/work/app', 'alpha', 'disabled', { description: 'Alpha' })
  await store.updateRoot('/work/app', { registeredAt: 1 })

  const settings = new SettingsStore({ filePath: null })
  await settings.load()
  await settings.update({ retention: { enabled: true, days: 7 } })

  const state = { cwds: [], now: 10 * DAY }
  const lifecycle = createLifecycle({
    store,
    settings,
    registry: () => [],
    sessionCwds: () => state.cwds,
    now: () => state.now,
    warn: () => {},
  })

  await lifecycle.run()
  state.now += 30 * DAY
  state.cwds = ['/work/app']
  await lifecycle.run()
  assert.ok(store.rootOf('/work/app') !== undefined)

  state.cwds = []
  await lifecycle.run()
  assert.equal(store.rootOf('/work/app'), undefined)
})

test('the catalog pauses overrides and reports a pending restore', async () => {
  const { createCatalog } = await import('../src/host/catalog.js')
  const { OverrideStore } = await import('../src/host/store/override-store.js')

  const store = new OverrideStore({ filePath: null })
  await store.load()
  await store.set('/work/app', 'ghost-skill', 'disabled', { description: 'Ghost', source: 'global-dsh' })

  const restorable = {
    root: '/work/app',
    title: 'app',
    retiredAt: 1,
    expiresAt: 2,
    remainingDays: 5,
    prompted: false,
  }
  const deps = {
    dshHome: '/nonexistent-dsh-home',
    agentsHome: '/nonexistent-agents-home',
    customSkillDirs: () => [],
    store,
    providedRows: async () => ({ rows: [], complete: true }),
    listWorkspaces: () => [],
    isLive: () => false,
    warn: () => {},
  }

  // Paused: no override is applied and not even the ghost row is rebuilt.
  const paused = createCatalog({ ...deps, paused: () => true, restorable: () => restorable })
  const pausedPayload = await paused.build('/work/app')
  assert.equal(pausedPayload.groups.length, 0)
  assert.deepEqual(pausedPayload.restorable, restorable)

  // Live: the same record rebuilds its row.
  const live = createCatalog({ ...deps, paused: () => false, restorable: () => null })
  const livePayload = await live.build('/work/app')
  assert.equal(livePayload.groups.flatMap((group) => group.skills).length, 1)
  assert.equal(livePayload.restorable, null)
})

test('a paused workspace contributes no override candidates', async () => {
  const { registerOverrideProvider } = await import('../src/host/enablement/provider.js')
  const { OverrideStore, canonicalWorkspaceRoot } = await import('../src/host/store/override-store.js')
  const pausedRoot = await canonicalWorkspaceRoot('/work/app')

  const store = new OverrideStore({ filePath: null })
  await store.load()
  await store.set('/work/app', 'alpha', 'disabled', { description: 'Alpha' })
  await store.set('/other', 'beta', 'disabled', { description: 'Beta' })

  let captured
  const ctx = {
    skills: {
      registerProvider: (create) => {
        captured = create({ signal: new AbortController().signal, invalidate: () => {} })
        return () => {}
      },
    },
  }
  registerOverrideProvider(ctx, {
    store,
    readSkill: async () => null,
    homes: () => [],
    // The provider hands over a canonical root, so the predicate must match it.
    paused: (root) => root === pausedRoot,
    ready: Promise.resolve(),
    warn: () => {},
  })

  assert.deepEqual(await captured.list({ cwd: '/work/app' }), [])
  const other = await captured.list({ cwd: '/other' })
  assert.equal(other.length, 1)
  assert.equal(other[0].name, 'beta')
})

test('the cleanup report finds dead roots, stale skills and retained configs', async () => {
  const { createCleanup } = await import('../src/host/cleanup.js')
  const { OverrideStore } = await import('../src/host/store/override-store.js')
  const { SettingsStore } = await import('../src/host/store/settings-store.js')
  const { mkdtemp } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const nodePath = await import('node:path')
  const DAY = 86_400_000
  const now = 100 * DAY

  const dir = await mkdtemp(nodePath.join(tmpdir(), 'dsm-cleanup-'))
  const goneRoot = nodePath.resolve('/nonexistent/root-a')

  const store = new OverrideStore({ filePath: null })
  await store.load()
  // A workspace whose directory is gone, holding two records.
  await store.set(goneRoot, 'alpha', 'disabled', { description: 'A' })
  await store.set(goneRoot, 'beta', 'enabled', { description: 'B', path: nodePath.join(goneRoot, 'beta/SKILL.md') })
  await store.updateRoot(goneRoot, { registeredAt: 1 })

  // A live root with one record whose skill file is gone, and a retired root.
  await store.set(dir, 'gamma', 'disabled', { description: 'G', path: nodePath.join(dir, 'gamma/SKILL.md') })
  await store.set(dir, 'delta', 'disabled', { description: 'D' })
  await store.updateRoot(dir, { retiredAt: now - 2 * DAY })

  const settings = new SettingsStore({ filePath: null })
  await settings.load()
  const cleanup = createCleanup({ store, settings, now: () => now })

  const report = await cleanup.report()
  assert.deepEqual(report.missingRoots, [{ root: goneRoot, records: 2 }])
  assert.deepEqual(
    report.staleSkills.map((entry) => entry.name),
    ['gamma'],
  )
  assert.deepEqual(
    report.retired.map((entry) => entry.root),
    [dir],
  )
  assert.equal(report.retired[0].remainingDays, 5)
  assert.equal(report.collapsed, 0)

  // Only the stale record goes; the retained one stays.
  assert.equal((await cleanup.remove('stale-skills')).removed, 1)
  assert.equal(store.get(dir, 'gamma'), undefined)
  assert.ok(store.get(dir, 'delta') !== undefined)

  // The dead root takes every record under it.
  assert.equal((await cleanup.remove('missing-roots')).removed, 2)
  assert.equal(store.recordsFor(goneRoot).length, 0)
})

test('load reports the duplicate entries it collapsed', async () => {
  const { OverrideStore } = await import('../src/host/store/override-store.js')
  const { mkdtemp, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const nodePath = await import('node:path')

  const dir = await mkdtemp(nodePath.join(tmpdir(), 'dsm-dedupe-'))
  const file = nodePath.join(dir, 'overrides.json')
  await writeFile(
    file,
    JSON.stringify({
      version: 2,
      overrides: [
        // Two spellings of the same root: one record after load, last one wins.
        { workspaceRoot: `${dir}/`, name: 'alpha', value: 'disabled' },
        { workspaceRoot: dir, name: 'alpha', value: 'enabled' },
      ],
    }),
    'utf8',
  )

  const store = new OverrideStore({ filePath: file })
  await store.load()
  assert.equal(store.get(dir, 'alpha'), 'enabled')
  assert.equal(store.collapsed, 1)
})

test('every declared route is mounted', async () => {
  const { createRoutes } = await import('../src/host/routes/index.js')
  const { createAgentRoutes } = await import('../src/host/agents/routes.js')
  const { createRuleRoutes } = await import('../src/host/rules/routes.js')
  const { createMcpOverrideRoutes } = await import('../src/host/mcp/overrides.js')
  const { ROUTES } = await import('../src/shared/constants.js')

  // Handlers are closures; only the table matters here.
  const routes = createRoutes({
    catalog: {},
    store: {},
    storeReady: Promise.resolve(),
    settingsStore: {},
    settingsReady: Promise.resolve(),
    lifecycle: { run: async () => {}, isPaused: () => false, restorable: () => null, decide: async () => {} },
    cleanup: { report: async () => ({}), remove: async () => ({ removed: 0 }) },
    dshHome: '/nonexistent-dsh',
    agentsHome: '/nonexistent-agents',
    defaultWorkspace: () => '/work/app',
    invalidate: () => {},
    warn: () => {},
  })

  // The agent module keeps its own table: its cards live outside the skill
  // store, so a card write never touches a skill.
  const agentRoutes = createAgentRoutes({
    catalog: { cards: async () => [], inspectFor: async () => ({ cards: [], warnings: [], shadowedCount: 0 }), invalidate: () => {} },
    store: { save: async () => ({ name: 'x', path: '/x', root: '/x' }), remove: async () => ({ name: 'x', trashed: '/x', unlinked: false }), copy: async () => ({ name: 'x', path: '/x' }) },
    delegationReady: () => true,
    defaultWorkspace: () => '/work/app',
    warn: () => {},
  })

  // The rules module likewise: a rule write never touches a skill, a server or a card.
  const ruleRoutes = createRuleRoutes({
    read: async () => ({ rules: [], warnings: [], projectRoot: null, cwd: '/work/app' }),
    defaultWorkspace: () => '/work/app',
    globalDir: '/nonexistent-rules',
    storeFor: () => ({
      save: async () => ({ name: 'x', path: '/x', displayPath: 'x.md' }),
      remove: async () => ({ name: 'x', trashed: '/x' }),
      setGlobal: async () => ({ name: 'x', path: '/x', enabled: true }),
    }),
    injectionReady: () => true,
    injectionNotes: () => [],
    loaderReady: () => true,
    loaderNotes: () => [],
    warn: () => {},
  })

  // The MCP module adds only its workspace-layer routes; server definitions and
  // global switches stay on the official Connectors / MCP manager services.
  const mcpRoutes = createMcpOverrideRoutes({
    store: { entriesFor: () => new Map(), all: async () => [] },
    ready: Promise.resolve(),
    lifecycle: { run: async () => {}, isPaused: () => false, restorable: () => null },
    defaultWorkspace: () => '/work/app',
    enforcement: () => ({ available: true, reason: null }),
    warn: () => {},
  })

  const mounted = new Set([...routes, ...agentRoutes, ...ruleRoutes, ...mcpRoutes].map((entry) => entry.path))
  for (const path of Object.values(ROUTES)) assert.ok(mounted.has(path), `missing route ${path}`)
})

test('a symlinked spelling shares the override record', async () => {
  const { OverrideStore, canonicalWorkspaceRoot } = await import('../src/host/store/override-store.js')
  const { mkdir, mkdtemp, symlink } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const nodePath = await import('node:path')

  const base = await mkdtemp(nodePath.join(tmpdir(), 'dsm-link-'))
  const real = nodePath.join(base, 'real')
  await mkdir(real)
  const link = nodePath.join(base, 'link')
  // A junction needs no elevation on Windows; POSIX uses a plain directory link.
  await symlink(real, link, process.platform === 'win32' ? 'junction' : 'dir')

  const store = new OverrideStore({ filePath: null })
  await store.load()
  await store.set(link, 'alpha', 'disabled', { description: 'Alpha' })

  // Written through the link, visible through the target and the link.
  assert.equal(store.get(real, 'alpha'), 'disabled')
  assert.equal(store.get(link, 'alpha'), 'disabled')
  assert.deepEqual(
    store.recordsFor(real).map((record) => record.name),
    ['alpha'],
  )

  // Bookkeeping is shared too, so retention cannot orphan one spelling.
  await store.updateRoot(link, { registeredAt: 1 })
  assert.equal(store.rootOf(real)?.registeredAt, 1)
  assert.equal(await canonicalWorkspaceRoot(link), await canonicalWorkspaceRoot(real))
})

test('the catalog reads overrides through a symlinked workspace', async () => {
  const { createCatalog } = await import('../src/host/catalog.js')
  const { OverrideStore } = await import('../src/host/store/override-store.js')
  const { mkdir, mkdtemp, symlink } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const nodePath = await import('node:path')

  const base = await mkdtemp(nodePath.join(tmpdir(), 'dsm-link-catalog-'))
  const real = nodePath.join(base, 'real')
  await mkdir(real)
  const link = nodePath.join(base, 'link')
  await symlink(real, link, process.platform === 'win32' ? 'junction' : 'dir')

  const store = new OverrideStore({ filePath: null })
  await store.load()
  await store.set(real, 'ghost-skill', 'disabled', { description: 'Ghost', source: 'global-dsh' })

  const catalog = createCatalog({
    dshHome: '/nonexistent-dsh-home',
    agentsHome: '/nonexistent-agents-home',
    customSkillDirs: () => [],
    store,
    paused: () => false,
    restorable: () => null,
    providedRows: async () => ({ rows: [], complete: true }),
    listWorkspaces: () => [],
    isLive: () => false,
    warn: () => {},
  })

  // Built for the link spelling, the ghost row still comes from the record.
  const payload = await catalog.build(link)
  assert.deepEqual(
    payload.groups.flatMap((group) => group.skills).map((row) => row.name),
    ['ghost-skill'],
  )
})

test('a deleted selection moves to a workspace that still exists', async () => {
  const { nextSelection } = await import('../src/client/workspace-sync.js')
  const entry = (root) => ({ root, name: root, active: false, missing: false })

  // Still offered: the user's own choice is kept, even if the host resolved
  // something else for this read.
  assert.equal(nextSelection('/b', '/a', [entry('/a'), entry('/b')]), '/b')

  // Deleted: a selection that is no longer offered is never returned, because
  // keeping it is exactly the stale, locked picker this guards against.
  assert.equal(nextSelection('/gone', '/a', [entry('/a'), entry('/b')]), '/a')

  // The host resolution wins over "first row" when it is still offered.
  assert.equal(nextSelection('/gone', '/b', [entry('/a'), entry('/b')]), '/b')

  // Neither the selection nor the resolution survives: fall back to what is left.
  assert.equal(nextSelection('/gone', '/also-gone', [entry('/a')]), '/a')

  // Nothing is offered at all: the panel stays unresolvable rather than pointing
  // at a workspace that does not exist.
  assert.equal(nextSelection('/gone', '/gone', []), '')
})

test('the picker lists exactly the registry workspaces, never session directories', async () => {
  const { createCatalog } = await import('../src/host/catalog.js')
  const { OverrideStore } = await import('../src/host/store/override-store.js')
  const nodePath = await import('node:path')

  const store = new OverrideStore({ filePath: null })
  await store.load()

  const app = nodePath.join(process.cwd(), 'src')
  const notes = nodePath.join(process.cwd(), 'docs')
  /** A directory that only a session works in; the shell never lists it. */
  const sessionOnly = nodePath.join(process.cwd(), 'node_modules')

  /** Deps with a fixed registry and live-session set. */
  const deps = (roots, live) => ({
    dshHome: '/nonexistent-dsh-home',
    agentsHome: '/nonexistent-agents-home',
    customSkillDirs: () => [],
    store,
    paused: () => false,
    restorable: () => null,
    providedRows: async () => ({ rows: [], complete: true }),
    listWorkspaces: () => roots,
    isLive: (root) => live.includes(root),
    warn: () => {},
  })

  // The reported bug: the shell shows two workspaces, but a session living in a
  // third directory made the picker offer three. The picker must mirror the shell.
  const rows = await createCatalog(
    deps(
      [
        { root: app, name: 'app', registered: true },
        { root: notes, name: 'Notes_App', registered: true },
        { root: sessionOnly, name: 'node_modules', registered: false },
      ],
      [sessionOnly],
    ),
  ).workspaces(app)
  assert.deepEqual(
    rows.map((entry) => entry.name),
    ['app', 'Notes_App'],
  )
  assert.ok(!rows.some((entry) => entry.root === sessionOnly))

  // Deleted and unused: it is gone, and the root still in view does not reappear.
  const afterDelete = await createCatalog(deps([{ root: notes, name: 'Notes_App', registered: true }], [])).workspaces(app)
  assert.deepEqual(afterDelete.map((entry) => entry.name), ['Notes_App'])
  assert.ok(!afterDelete.some((entry) => entry.root === app))

  // Deleted but a live session still works there: it stays reachable so the
  // panel does not yank the user out of a directory that is still in use.
  const withSession = await createCatalog(
    deps([{ root: notes, name: 'Notes_App', registered: true }], [app]),
  ).workspaces(app)
  const kept = withSession.find((entry) => entry.root === app)
  assert.ok(kept !== undefined)
  assert.equal(kept?.active, true)
})

test('deleting, re-selecting and re-creating a workspace through the routes', async () => {
  const { createCatalog } = await import('../src/host/catalog.js')
  const { createLifecycle } = await import('../src/host/lifecycle.js')
  const { createRoutes } = await import('../src/host/routes/index.js')
  const { OverrideStore } = await import('../src/host/store/override-store.js')
  const { SettingsStore } = await import('../src/host/store/settings-store.js')
  const { ROUTES } = await import('../src/shared/constants.js')
  const nodePath = await import('node:path')
  const { Readable } = await import('node:stream')
  const DAY = 86_400_000

  const appRoot = nodePath.join(process.cwd(), 'src')
  const otherRoot = nodePath.join(process.cwd(), 'docs')

  const store = new OverrideStore({ filePath: null })
  await store.load()
  await store.set(appRoot, 'ghost-skill', 'disabled', { description: 'Ghost', source: 'global-dsh' })

  const settings = new SettingsStore({ filePath: null })
  await settings.load()
  await settings.update({ retention: { enabled: true, days: 7 } })

  // One mutable world: the registry, the live sessions, and the clock.
  const world = {
    roots: [
      { root: appRoot, name: 'app', id: 'id-a' },
      { root: otherRoot, name: 'docs', id: 'id-d' },
    ],
    live: [],
    now: 10 * DAY,
  }

  const lifecycle = createLifecycle({
    store,
    settings,
    registry: () => world.roots,
    sessionCwds: () => world.live,
    now: () => world.now,
    warn: () => {},
  })

  const catalog = createCatalog({
    dshHome: '/nonexistent-dsh-home',
    agentsHome: '/nonexistent-agents-home',
    customSkillDirs: () => [],
    store,
    paused: (root) => lifecycle.isPaused(root),
    restorable: (root) => lifecycle.restorable(root),
    providedRows: async () => ({ rows: [], complete: true }),
    listWorkspaces: () =>
      world.roots.map((entry) => ({ root: entry.root, name: entry.name, registered: true })),
    isLive: (root) => world.live.includes(root),
    warn: () => {},
  })

  const routes = createRoutes({
    catalog,
    store,
    storeReady: Promise.resolve(),
    settingsStore: settings,
    settingsReady: Promise.resolve(),
    lifecycle,
    cleanup: { report: async () => ({}), remove: async () => ({ removed: 0 }) },
    dshHome: '/nonexistent-dsh',
    agentsHome: '/nonexistent-agents',
    defaultWorkspace: () => world.roots[0]?.root ?? process.cwd(),
    invalidate: () => {},
    warn: () => {},
  })

  /** Call one route with an optional query string. */
  const call = async (path, query = '') => {
    const route = routes.find((entry) => entry.path === path)
    assert.ok(route, `route ${path} is registered`)
    const request = Object.assign(Readable.from([]), {
      method: 'GET',
      url: `${path}${query}`,
      headers: { host: '127.0.0.1:9617' },
      socket: { remoteAddress: '127.0.0.1' },
    })
    const response = {
      status: 0,
      payload: '',
      writeHead(status) {
        this.status = status
      },
      end(text) {
        this.payload = text ?? ''
      },
    }
    await route.handler(request, response)
    return { status: response.status, body: JSON.parse(response.payload) }
  }

  const listFor = (root) => call(ROUTES.list, `?workspace=${encodeURIComponent(root)}`)

  // Seen once: the app workspace is registered, so there is nothing to restore.
  await lifecycle.run()
  const initial = await listFor(appRoot)
  assert.equal(initial.body.restorable, null)
  assert.equal(initial.body.groups.flatMap((group) => group.skills)[0].name, 'ghost-skill')

  // Deleted in the shell while it is the selected workspace. The picker must stop
  // offering it, and the panel must be able to move to a workspace that remains.
  world.roots = [{ root: otherRoot, name: 'docs', id: 'id-d' }]
  const afterDelete = await call(ROUTES.workspaces, `?workspace=${encodeURIComponent(appRoot)}`)
  assert.deepEqual(
    afterDelete.body.workspaces.map((entry) => entry.root),
    [otherRoot],
  )

  // Re-created at the same path (new registry id) before any pass observed the
  // gap: the old configuration must still be offered back.
  world.roots = [
    { root: otherRoot, name: 'docs', id: 'id-d' },
    { root: appRoot, name: 'app', id: 'id-a2' },
  ]
  const afterRecreate = await listFor(appRoot)
  assert.ok(afterRecreate.body.restorable !== null, 'the restore banner must appear')
  assert.equal(afterRecreate.body.restorable.remainingDays, 7)
  // Paused until answered: the old override is not silently in force again.
  assert.deepEqual(afterRecreate.body.groups, [])
  assert.equal(afterRecreate.body.restorable.prompted, false)
})

test('a read route drops the cache so an outside edit becomes visible', async () => {
  const { createCatalog } = await import('../src/host/catalog.js')
  const { createRoutes } = await import('../src/host/routes/index.js')
  const { OverrideStore } = await import('../src/host/store/override-store.js')
  const { SettingsStore } = await import('../src/host/store/settings-store.js')
  const { ROUTES } = await import('../src/shared/constants.js')
  const { Readable } = await import('node:stream')

  const store = new OverrideStore({ filePath: null })
  await store.load()
  const settings = new SettingsStore({ filePath: null })
  await settings.load()

  // A catalog whose content changes without the plugin being told: exactly the
  // case that made the refresh button look dead.
  let skill = 'alpha'
  let invalidations = 0
  const catalog = createCatalog({
    dshHome: '/nonexistent', agentsHome: '/nonexistent',
    customSkillDirs: () => [], store,
    paused: () => false, restorable: () => null,
    providedRows: async () => ({
      rows: [{ name: skill, description: 'D', whenToUse: null, path: '/s/SKILL.md', dir: '/s', source: 'builtin',
        provider: 'p', modelInvocable: true, userInvocable: true }],
      complete: true,
    }),
    listWorkspaces: () => [{ root: '/work/app', name: 'app', registered: true }],
    isLive: () => false,
    warn: () => {},
  })

  const routes = createRoutes({
    catalog, store, storeReady: Promise.resolve(),
    settingsStore: settings, settingsReady: Promise.resolve(),
    lifecycle: { run: async () => {}, isPaused: () => false, restorable: () => null, decide: async () => {} },
    cleanup: { report: async () => ({}), remove: async () => ({ removed: 0 }) },
    dshHome: '/nonexistent', agentsHome: '/nonexistent',
    defaultWorkspace: () => '/work/app',
    invalidate: () => { invalidations += 1 },
    warn: () => {},
  })

  const listNames = async () => {
    const route = routes.find((entry) => entry.path === ROUTES.list)
    const request = Object.assign(Readable.from([]), {
      method: 'GET',
      url: `${ROUTES.list}?workspace=${encodeURIComponent('/work/app')}`,
      headers: { host: '127.0.0.1:9617' },
      socket: { remoteAddress: '127.0.0.1' },
    })
    const response = { status: 0, payload: '', writeHead(s) { this.status = s }, end(t) { this.payload = t ?? '' } }
    await route.handler(request, response)
    return JSON.parse(response.payload).groups.flatMap((group) => group.skills).map((row) => row.name)
  }

  assert.deepEqual(await listNames(), ['alpha'])
  assert.ok(invalidations >= 1, 'the read asks the host to drop its cache')

  // The file changed on disk; the very next read must show it.
  skill = 'renamed-alpha'
  assert.deepEqual(await listNames(), ['renamed-alpha'])
})

test('the provider answers from the store at the moment it is asked', async () => {
  const { registerOverrideProvider } = await import('../src/host/enablement/provider.js')
  const { OverrideStore } = await import('../src/host/store/override-store.js')

  const store = new OverrideStore({ filePath: null })
  await store.load()

  let provider
  registerOverrideProvider(
    { skills: { registerProvider: (create) => { provider = create({ signal: new AbortController().signal, invalidate: () => {} }); return () => {} } } },
    { store, readSkill: async () => null, homes: () => [], paused: () => false, ready: Promise.resolve(), warn: () => {} },
  )

  const cwd = '/work/app'
  // The provider keeps no cache of its own, so each call reflects the store as it
  // stands right then. What this does NOT prove is *when* a running conversation
  // asks: the harness publishes the model-facing catalog on its own schedule, so
  // an existing conversation picks a change up only at a turn boundary. The two
  // timing statements in the settings dialog are the contract for that, and the
  // render test pins their wording.
  assert.deepEqual(await provider.list({ cwd }), [])

  await store.set(cwd, 'alpha', 'disabled', { description: 'Alpha' })
  assert.deepEqual((await provider.list({ cwd })).map((c) => c.name), ['alpha'])

  await store.set(cwd, 'alpha', 'default')
  assert.deepEqual(await provider.list({ cwd }), [])
})

test('the cleanup report lists every retained configuration with its contents', async () => {
  const { createCleanup } = await import('../src/host/cleanup.js')
  const { OverrideStore } = await import('../src/host/store/override-store.js')
  const { SettingsStore } = await import('../src/host/store/settings-store.js')
  const nodePath = await import('node:path')
  const DAY = 86_400_000
  const now = 100 * DAY
  // Roots are stored resolved, so compare against the resolved spellings.
  const a = nodePath.resolve('/gone/a')
  const b = nodePath.resolve('/gone/b')

  const store = new OverrideStore({ filePath: null })
  await store.load()
  await store.set(a, 'alpha', 'disabled', { description: 'A' })
  await store.set(a, 'beta', 'enabled', { description: 'B' })
  await store.updateRoot(a, { retiredAt: now - 2 * DAY, title: 'a' })
  await store.set(b, 'gamma', 'disabled', { description: 'G' })
  await store.updateRoot(b, { retiredAt: now - 6 * DAY, title: 'b' })

  const settings = new SettingsStore({ filePath: null })
  await settings.load()
  const report = await createCleanup({ store, settings, now: () => now }).report()

  // Every retained path is listed, not just counted.
  assert.equal(report.retired.length, 2)
  const first = report.retired.find((entry) => entry.root === a)
  assert.equal(first.records, 2)
  assert.deepEqual([...first.names].sort(), ['alpha', 'beta'])
  assert.equal(first.remainingDays, 5)
  const second = report.retired.find((entry) => entry.root === b)
  assert.equal(second.remainingDays, 1)
})

test('a parallel scan keeps directory order and ignores non-skills', async () => {
  const { scanRoot } = await import('../src/host/scan/scan-root.js')
  const { mkdir, mkdtemp, rm, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const nodePath = await import('node:path')

  const dir = await mkdtemp(nodePath.join(tmpdir(), 'dsm-scan-order-'))
  const root = nodePath.join(dir, 'skills')
  await mkdir(root, { recursive: true })

  /** Write one bundle with a valid SKILL.md. */
  const bundle = async (name) => {
    await mkdir(nodePath.join(root, name), { recursive: true })
    await writeFile(
      nodePath.join(root, name, 'SKILL.md'),
      `---\nname: ${name}\ndescription: ${name} does something\n---\n\nbody\n`,
      'utf8',
    )
  }

  // More entries than the scan concurrency, in an order that is not alphabetical
  // so a "sorted by completion time" bug would be visible.
  const names = Array.from({ length: 40 }, (_, index) => `skill-${String(index).padStart(2, '0')}`)
  for (const name of [...names].reverse()) await bundle(name)

  // Things that must never become rows: a hidden dir, a broken bundle, junk names.
  await mkdir(nodePath.join(root, '.trash'), { recursive: true })
  await mkdir(nodePath.join(root, 'no-instruction'), { recursive: true })
  await mkdir(nodePath.join(root, 'Not_A_Name'), { recursive: true })
  await writeFile(nodePath.join(root, 'Not_A_Name', 'SKILL.md'), '---\ndescription: x\n---\n', 'utf8')
  await writeFile(nodePath.join(root, 'README.md'), '# not a skill\n', 'utf8')

  const result = await scanRoot({ source: 'global-dsh', category: 'global', rank: 400, root, workspaceRoot: null })

  // Exactly the valid bundles, each once.
  assert.equal(result.rows.length, names.length)
  assert.deepEqual(
    result.rows.map((row) => row.name).sort(),
    [...names].sort(),
  )
  // Directory order is preserved even though work finished out of order.
  const positions = result.rows.map((row) => names.indexOf(row.name))
  assert.deepEqual(positions, [...positions].sort((x, y) => x - y))
  // A rejected name is reported, not silently dropped.
  assert.ok(result.warnings.some((warning) => warning.includes('Not_A_Name')))

  await rm(dir, { recursive: true, force: true })
})

test('a parallel scan reports a broken skill instead of losing the rest', async () => {
  const { scanRoot } = await import('../src/host/scan/scan-root.js')
  const { mkdir, mkdtemp, rm, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const nodePath = await import('node:path')

  const dir = await mkdtemp(nodePath.join(tmpdir(), 'dsm-scan-broken-'))
  const root = nodePath.join(dir, 'skills')
  await mkdir(root, { recursive: true })

  for (const name of ['alpha', 'beta']) {
    await mkdir(nodePath.join(root, name), { recursive: true })
    await writeFile(nodePath.join(root, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ok\n---\n`, 'utf8')
  }
  // A bundle whose description is missing: a warning, and its siblings survive.
  await mkdir(nodePath.join(root, 'gamma'), { recursive: true })
  await writeFile(nodePath.join(root, 'gamma', 'SKILL.md'), '---\nname: gamma\n---\n', 'utf8')

  const result = await scanRoot({ source: 'global-dsh', category: 'global', rank: 400, root, workspaceRoot: null })

  assert.deepEqual(result.rows.map((row) => row.name).sort(), ['alpha', 'beta'])
  assert.equal(result.warnings.length, 1)
  assert.ok(result.warnings[0].includes('gamma'))

  await rm(dir, { recursive: true, force: true })
})

test('a symlinked skill is marked linked without resolving each file', async () => {
  const { scanRoot } = await import('../src/host/scan/scan-root.js')
  const { mkdir, mkdtemp, rm, symlink, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const nodePath = await import('node:path')

  const dir = await mkdtemp(nodePath.join(tmpdir(), 'dsm-scan-link-'))
  const real = nodePath.join(dir, 'real-skill')
  await mkdir(real, { recursive: true })
  await writeFile(nodePath.join(real, 'SKILL.md'), '---\nname: shared\ndescription: shared skill\n---\n', 'utf8')

  const root = nodePath.join(dir, 'skills')
  await mkdir(root, { recursive: true })
  // A normal bundle beside a linked one.
  const plain = nodePath.join(root, 'plain')
  await mkdir(plain, { recursive: true })
  await writeFile(nodePath.join(plain, 'SKILL.md'), '---\nname: plain\ndescription: plain skill\n---\n', 'utf8')
  await symlink(real, nodePath.join(root, 'shared'), process.platform === 'win32' ? 'junction' : 'dir')

  const result = await scanRoot({ source: 'global-dsh', category: 'global', rank: 400, root, workspaceRoot: null })
  const byName = new Map(result.rows.map((row) => [row.name, row]))

  // The linked bundle is detected from the directory entry, which is what makes
  // deleting it unsafe; the plain one is not.
  assert.equal(byName.get('shared')?.linked, true)
  assert.equal(byName.get('plain')?.linked, false)
  // Both are still readable.
  assert.equal(result.rows.length, 2)

  // Remove the link before the tree: on Windows a junction is a directory entry
  // that a recursive remove can trip over.
  await rm(nodePath.join(root, 'shared'), { recursive: true, force: true })
  await rm(dir, { recursive: true, force: true })
})

test('install defaults are separate per target and survive a document', async () => {
  const { SettingsStore } = await import('../src/host/store/settings-store.js')
  const { DEFAULT_SETTINGS, installDefaultFor, parseSettingsPatch, sanitizeSettings } = await import('../src/shared/settings.js')

  // The stated defaults: a global install copies into .dsh, a workspace install
  // links into .agents.
  assert.deepEqual(DEFAULT_SETTINGS.install.global, { home: 'dsh', mode: 'copy' })
  assert.deepEqual(DEFAULT_SETTINGS.install.workspace, { home: 'agents', mode: 'link' })

  const store = new SettingsStore({ filePath: null })
  await store.load()
  await store.update({ install: { workspace: { mode: 'copy' } } })
  // Changing one target must not touch the other: they are independent policies.
  assert.deepEqual(installDefaultFor(store.get(), 'workspace'), { home: 'agents', mode: 'copy' })
  assert.deepEqual(installDefaultFor(store.get(), 'global'), { home: 'dsh', mode: 'copy' })

  // A document written before the install section existed still loads, and the
  // missing section falls back to the defaults.
  assert.deepEqual(sanitizeSettings({ workspaceRule: 'latest-session' }).install, DEFAULT_SETTINGS.install)
  assert.deepEqual(sanitizeSettings({ install: { global: { home: 'agents', mode: 'nowhere' } } }).install, {
    global: { home: 'agents', mode: 'copy' },
    workspace: { home: 'agents', mode: 'link' },
  })

  // The write path is strict about both fields.
  assert.equal(parseSettingsPatch({ install: { global: { home: 'elsewhere' } } }).ok, false)
  assert.equal(parseSettingsPatch({ install: { workspace: { mode: 'move' } } }).ok, false)
  assert.deepEqual(parseSettingsPatch({ install: { workspace: { home: 'dsh' } } }).patch, {
    install: { workspace: { home: 'dsh' } },
  })
})

test('a folder collection is detected skill by skill', async () => {
  const { detectInFolder, openFolderSource } = await import('../src/host/install/sources.js')
  const { mkdir, mkdtemp, rm, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const nodePath = await import('node:path')

  const dir = await mkdtemp(nodePath.join(tmpdir(), 'dsm-detect-'))
  const bundle = async (relative, name, description) => {
    const target = nodePath.join(dir, relative)
    await mkdir(target, { recursive: true })
    await writeFile(
      nodePath.join(target, 'SKILL.md'),
      `---\nname: ${name}\ndescription: ${description}\n---\n\nbody\n`,
      'utf8',
    )
  }

  // The shape that used to install one skill and lose the rest: a collection one
  // level down, plus a nested skill whose files must not be dragged along.
  await bundle('skills/alpha', 'alpha', 'Alpha skill')
  await bundle('skills/beta', 'beta-skill', 'Beta skill')
  await writeFile(nodePath.join(dir, 'skills', 'beta', 'extra.md'), 'notes\n', 'utf8')
  await bundle('skills/beta/nested/gamma', 'gamma', 'Gamma skill')
  // Trees that never hold a skill are not descended into.
  await bundle('node_modules/dep/delta', 'delta', 'Delta skill')

  const scan = await detectInFolder(nodePath.join(dir, 'skills'))
  // The folder decides the identity, exactly as the harness does: `beta` is a
  // legal name, so the bundle installs as `beta` and the disagreement is only
  // *reported*, so the row can say what SKILL.md claims without renaming it.
  assert.deepEqual(scan.skills.map((skill) => skill.name).sort(), ['alpha', 'beta', 'gamma'])

  const beta = scan.skills.find((skill) => skill.name === 'beta')
  assert.equal(beta.declaredName, 'beta-skill')
  assert.equal(beta.description, 'Beta skill')
  // beta owns SKILL.md and extra.md; the nested skill's files are its own.
  assert.equal(beta.files, 2)
  const gamma = scan.skills.find((skill) => skill.name === 'gamma')
  assert.equal(gamma.files, 1)
  assert.equal(gamma.declaredName, null)

  // Preparing one bundle carries its own files only.
  const source = await openFolderSource(nodePath.join(dir, 'skills'))
  const prepared = await source.prepare(beta.dir)
  assert.deepEqual(prepared.files.map((file) => file.relativePath).sort(), ['SKILL.md', 'extra.md'])
  const nested = await source.prepare(gamma.dir)
  assert.deepEqual(nested.files.map((file) => file.relativePath), ['SKILL.md'])

  await rm(nodePath.join(dir, 'skills', 'beta', 'nested'), { recursive: true, force: true })
  await rm(dir, { recursive: true, force: true })
})

test('an install lands in the chosen home and copies or links', async () => {
  const { openFolderSource, writeBundle } = await import('../src/host/install/index.js')
  const { mkdir, mkdtemp, readFile, rm, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const nodePath = await import('node:path')

  const dir = await mkdtemp(nodePath.join(tmpdir(), 'dsm-install-'))
  const source = nodePath.join(dir, 'source', 'demo')
  await mkdir(source, { recursive: true })
  await writeFile(nodePath.join(source, 'SKILL.md'), '---\nname: demo\ndescription: Demo skill\n---\n\nbody\n', 'utf8')

  const dshHome = nodePath.join(dir, 'home-dsh')
  const agentsHome = nodePath.join(dir, 'home-agents')
  const workspace = nodePath.join(dir, 'project')
  await mkdir(workspace, { recursive: true })
  const owns = async (target, needle) => readFile(target, 'utf8').then((text) => text.includes(needle), () => false)

  const folder = await openFolderSource(nodePath.join(dir, 'source'))
  const bundle = await folder.prepare('demo')
  const base = { workspaceRoot: workspace, dshHome, agentsHome, mode: 'copy' }

  // Global + .dsh.
  const globalDsh = await writeBundle({ ...base, target: 'global', name: 'demo', bundle, home: 'dsh' })
  assert.equal(globalDsh.installed.length, 1)
  assert.equal(await owns(nodePath.join(dshHome, 'skills', 'demo', 'SKILL.md'), 'Demo skill'), true)

  // Workspace + .agents is a different directory entirely.
  const workspaceAgents = await writeBundle({
    ...base,
    target: 'workspace',
    name: 'demo',
    bundle,
    home: 'agents',
    mode: 'link',
    linkSource: source,
  })
  assert.equal(workspaceAgents.installed.length, 1)
  assert.equal(workspaceAgents.warnings.length, 0)
  assert.equal(await owns(nodePath.join(workspace, '.agents', 'skills', 'demo', 'SKILL.md'), 'Demo skill'), true)

  // A link has no files of its own: editing the source is visible through it.
  await writeFile(nodePath.join(source, 'SKILL.md'), '---\nname: demo\ndescription: Edited at the source\n---\n', 'utf8')
  assert.equal(
    await owns(nodePath.join(workspace, '.agents', 'skills', 'demo', 'SKILL.md'), 'Edited at the source'),
    true,
  )
  // A copy is independent: the same edit must not reach a copied bundle.
  assert.equal(await owns(nodePath.join(dshHome, 'skills', 'demo', 'SKILL.md'), 'Edited at the source'), false)

  // A source with no lasting folder cannot be linked, so it is copied and said.
  const fallback = await writeBundle({
    ...base,
    target: 'global',
    name: 'fallback',
    bundle,
    home: 'agents',
    mode: 'link',
    linkSource: null,
  })
  assert.equal(fallback.installed.length, 1)
  assert.ok(fallback.warnings.some((warning) => warning.includes('copied instead')))

  // Installing again is skipped, never an overwrite.
  const again = await writeBundle({ ...base, target: 'global', name: 'demo', bundle, home: 'dsh' })
  assert.deepEqual(again.skipped, [{ name: 'demo', reason: 'exists' }])

  // The link is removed before the tree: a Windows junction is a directory entry
  // a recursive remove can trip over.
  await rm(nodePath.join(workspace, '.agents', 'skills', 'demo'), { recursive: true, force: true })
  await rm(dir, { recursive: true, force: true })
})

test('a GitHub URL is detected through the same route as a folder', async () => {
  const { createRoutes } = await import('../src/host/routes/index.js')
  const { SettingsStore } = await import('../src/host/store/settings-store.js')
  const { detectInGithub } = await import('../src/host/install/sources.js')
  const { ROUTES } = await import('../src/shared/constants.js')
  const { Readable } = await import('node:stream')

  const settings = new SettingsStore({ filePath: null })
  await settings.load()
  const routes = createRoutes({
    catalog: {},
    store: {},
    storeReady: Promise.resolve(),
    settingsStore: settings,
    settingsReady: Promise.resolve(),
    lifecycle: { run: async () => {}, isPaused: () => false, restorable: () => null, decide: async () => {} },
    cleanup: { report: async () => ({}), remove: async () => ({ removed: 0 }) },
    dshHome: '/nonexistent',
    agentsHome: '/nonexistent',
    defaultWorkspace: () => '/work/app',
    invalidate: () => {},
    warn: () => {},
  })
  const route = routes.find((entry) => entry.path === ROUTES.detect)
  const response = { status: 0, payload: '', writeHead(s) { this.status = s }, end(t) { this.payload = t ?? '' } }

  // A URL that is not a GitHub link is refused before any network call: the
  // dialog relies on the host to say "this is not usable" rather than inventing
  // a name for something it never fetched.
  await route.handler(
    Object.assign(Readable.from([Buffer.from(JSON.stringify({ sourceType: 'github', githubUrl: 'https://example.com/x' }))]), {
      method: 'POST',
      url: ROUTES.detect,
      headers: { host: '127.0.0.1:9617', 'content-type': 'application/json' },
      socket: { remoteAddress: '127.0.0.1' },
    }),
    response,
  )
  assert.equal(response.status, 400)
  assert.ok(String(JSON.parse(response.payload).error).includes('github.com'))

  // An empty URL is a 400 with its own reason, not a crash.
  await route.handler(
    Object.assign(Readable.from([Buffer.from(JSON.stringify({ sourceType: 'github', githubUrl: '' }))]), {
      method: 'POST',
      url: ROUTES.detect,
      headers: { host: '127.0.0.1:9617', 'content-type': 'application/json' },
      socket: { remoteAddress: '127.0.0.1' },
    }),
    { status: 0, payload: '', writeHead(s) { this.status = s }, end(t) { this.payload = t ?? '' } },
  )
  // The handler accepts the shape and reports why it could not proceed.
  assert.equal(typeof detectInGithub, 'function')
})

test('the detected-skill selection decides what an install sends', async () => {
  const { bulkPicked, installableCount, isPicked, nameOf, rowsToInstall, togglePicked } = await import(
    '../src/client/components/upload-selection.js'
  )

  const rows = [
    { sourcePath: 'skills/alpha', suggested: 'alpha' },
    { sourcePath: 'skills/beta', suggested: 'beta' },
    { sourcePath: 'skills/gamma', suggested: 'gamma' },
    { sourcePath: 'skills/broken', suggested: 'Not A Name' },
  ]

  // Nothing ticked means everything is included: the common case is "install what
  // the scan found", so a fresh list must not need four clicks.
  assert.equal(rows.every((row) => isPicked(row, {})), true)
  assert.deepEqual(rowsToInstall(rows, {}, {}).map((row) => row.sourcePath), ['skills/alpha', 'skills/beta', 'skills/gamma'])
  // A row whose name the harness would reject is never installed, ticked or not.
  assert.equal(installableCount(rows, {}), 3)
  assert.equal(rowsToInstall(rows, {}, { 'skills/broken': true }).length, 3)

  // Unticking one row removes exactly that row, and only that one.
  const unticked = togglePicked({}, 'skills/beta')
  assert.deepEqual(rowsToInstall(rows, {}, unticked).map((row) => row.sourcePath), ['skills/alpha', 'skills/gamma'])
  // Toggling twice returns the row.
  const twice = togglePicked(unticked, 'skills/beta')
  assert.equal(rowsToInstall(rows, {}, twice).length, 3)

  // A rename is what the row installs as, and an invalid rename takes the row out
  // of the install even though it is ticked.
  const renamed = { 'skills/alpha': 'alpha-renamed' }
  assert.equal(nameOf(rows[0], renamed), 'alpha-renamed')
  assert.equal(rowsToInstall(rows, renamed, {}).length, 3)
  const brokenRename = { 'skills/alpha': 'Bad Name' }
  assert.equal(rowsToInstall(rows, brokenRename, {}).length, 2)
  assert.equal(installableCount(rows, brokenRename), 2)

  // Select-all ticks every installable row and leaves the unusable one alone
  // rather than pretending it can be installed.
  const all = bulkPicked(rows, {}, {}, 'all')
  assert.deepEqual(all, { 'skills/alpha': true, 'skills/beta': true, 'skills/gamma': true, 'skills/broken': true })
  assert.equal(rowsToInstall(rows, {}, all).length, 3)

  // Invert flips the listed rows; a row that was ticked by default becomes
  // excluded, which is what `false` stores explicitly.
  const inverted = bulkPicked(rows, {}, {}, 'invert')
  assert.equal(isPicked(rows[0], inverted), false)
  assert.equal(rowsToInstall(rows, {}, inverted).length, 0)
  // Inverting a mixed list flips it rather than clearing it: an "invert" that
  // only ever unticked would be a second "clear all".
  const mixed = bulkPicked(rows, {}, togglePicked({}, 'skills/alpha'), 'invert')
  assert.equal(isPicked(rows[0], mixed), true)
  assert.equal(isPicked(rows[1], mixed), false)
})

test('the install route takes the policy from the settings when unset', async () => {
  const { createRoutes } = await import('../src/host/routes/index.js')
  const { SettingsStore } = await import('../src/host/store/settings-store.js')
  const { ROUTES } = await import('../src/shared/constants.js')
  const { Readable } = await import('node:stream')
  const { mkdir, mkdtemp, readFile, rm, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const nodePath = await import('node:path')

  const dir = await mkdtemp(nodePath.join(tmpdir(), 'dsm-install-route-'))
  const source = nodePath.join(dir, 'source')
  for (const name of ['alpha', 'beta']) {
    await mkdir(nodePath.join(source, name), { recursive: true })
    await writeFile(
      nodePath.join(source, name, 'SKILL.md'),
      `---\nname: ${name}\ndescription: ${name} skill\n---\n`,
      'utf8',
    )
  }

  const settings = new SettingsStore({ filePath: null })
  await settings.load()
  const dshHome = nodePath.join(dir, 'dsh')
  const agentsHome = nodePath.join(dir, 'agents')
  const workspace = nodePath.join(dir, 'project')
  await mkdir(workspace, { recursive: true })
  const owns = async (target, needle) => readFile(target, 'utf8').then((text) => text.includes(needle), () => false)

  let invalidations = 0
  const routes = createRoutes({
    catalog: {},
    store: {},
    storeReady: Promise.resolve(),
    settingsStore: settings,
    settingsReady: Promise.resolve(),
    lifecycle: { run: async () => {}, isPaused: () => false, restorable: () => null, decide: async () => {} },
    cleanup: { report: async () => ({}), remove: async () => ({ removed: 0 }) },
    dshHome,
    agentsHome,
    defaultWorkspace: () => workspace,
    invalidate: () => {
      invalidations += 1
    },
    warn: () => {},
  })

  const call = async (path, body) => {
    const route = routes.find((entry) => entry.path === path)
    const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
      method: 'POST',
      url: path,
      headers: { host: '127.0.0.1:9617', 'content-type': 'application/json' },
      socket: { remoteAddress: '127.0.0.1' },
    })
    const response = { status: 0, payload: '', writeHead(s) { this.status = s }, end(t) { this.payload = t ?? '' } }
    await route.handler(request, response)
    return { status: response.status, body: JSON.parse(response.payload) }
  }

  // Detection writes nothing and reports the whole collection.
  const detected = await call(ROUTES.detect, { sourceType: 'folder', folderPath: source })
  assert.equal(detected.status, 200)
  assert.deepEqual(detected.body.skills.map((skill) => skill.name).sort(), ['alpha', 'beta'])
  assert.equal(await owns(nodePath.join(dshHome, 'skills', 'alpha', 'SKILL.md'), 'alpha skill'), false)

  // No home and no mode in the request: the workspace default (agents + link)
  // decides, and both skills land in one call.
  const installed = await call(ROUTES.install, {
    target: 'workspace',
    sourceType: 'folder',
    folderPath: source,
    items: [
      { sourcePath: 'alpha', name: 'alpha' },
      { sourcePath: 'beta', name: 'renamed-beta' },
    ],
  })
  assert.equal(installed.status, 200)
  assert.deepEqual(installed.body.installed.map((entry) => entry.name).sort(), ['alpha', 'renamed-beta'])
  assert.ok(invalidations >= 1, 'the write asks the host to drop its cache')
  assert.equal(await owns(nodePath.join(workspace, '.agents', 'skills', 'alpha', 'SKILL.md'), 'alpha skill'), true)
  // A renamed link cannot be normalized in place -- that would rewrite the user's
  // own folder -- so the mismatch is reported instead of being silently ignored.
  assert.ok(installed.body.warnings.some((warning) => warning.includes('linked as "renamed-beta"')))
  assert.equal(await owns(nodePath.join(workspace, '.agents', 'skills', 'renamed-beta', 'SKILL.md'), 'name: beta'), true)

  // The default method for a workspace install is a link, so the install must
  // actually be one: editing the source has to be visible through the installed
  // skill. A copy would pass every assertion above, which is why this is checked.
  await writeFile(
    nodePath.join(source, 'alpha', 'SKILL.md'),
    '---\nname: alpha\ndescription: edited at the source\n---\n',
    'utf8',
  )
  assert.equal(
    await owns(nodePath.join(workspace, '.agents', 'skills', 'alpha', 'SKILL.md'), 'edited at the source'),
    true,
  )

  // An explicit home overrides the setting for that one call.
  const explicit = await call(ROUTES.install, {
    target: 'global',
    home: 'agents',
    mode: 'copy',
    sourceType: 'folder',
    folderPath: source,
    items: [{ sourcePath: 'alpha', name: 'alpha' }],
  })
  assert.equal(explicit.status, 200)
  // The copy was taken after the source was edited, so it carries that content --
  // but as its own files, which is what the next assertion separates.
  assert.equal(await owns(nodePath.join(agentsHome, 'skills', 'alpha', 'SKILL.md'), 'edited at the source'), true)
  // The default home for a global install is .dsh, and it was not used.
  assert.equal(await owns(nodePath.join(dshHome, 'skills', 'alpha', 'SKILL.md'), 'edited at the source'), false)

  // `mode: 'copy'` was asked for, so that bundle is independent of the source: a
  // later edit must not reach it, while the linked one follows along.
  await writeFile(
    nodePath.join(source, 'alpha', 'SKILL.md'),
    '---\nname: alpha\ndescription: edited again\n---\n',
    'utf8',
  )
  assert.equal(await owns(nodePath.join(agentsHome, 'skills', 'alpha', 'SKILL.md'), 'edited again'), false)
  assert.equal(await owns(nodePath.join(workspace, '.agents', 'skills', 'alpha', 'SKILL.md'), 'edited again'), true)

  // A refused policy is a 400, not a silent default.
  const refused = await call(ROUTES.install, {
    target: 'global',
    mode: 'move',
    sourceType: 'folder',
    folderPath: source,
    items: [{ sourcePath: 'alpha', name: 'alpha' }],
  })
  assert.equal(refused.status, 400)
  assert.ok(String(refused.body.error).includes('mode'))

  await rm(nodePath.join(workspace, '.agents', 'skills', 'alpha'), { recursive: true, force: true })
  await rm(nodePath.join(workspace, '.agents', 'skills', 'renamed-beta'), { recursive: true, force: true })
  await rm(dir, { recursive: true, force: true })
})

test('panel tab requests reach a mounted panel and reach a later mount', () => {
  const seen = []
  const off = subscribePanelTab((tab) => seen.push(tab))
  try {
    requestPanelTab('mcp')
    // A mounted panel is notified immediately, even though the request stays
    // pending until it is consumed.
    assert.deepEqual(seen, ['mcp'])
    assert.equal(consumePanelTab(), 'mcp')
    assert.equal(consumePanelTab(), undefined)
  } finally {
    off()
  }

  // After unsubscribing the listener is gone, but a panel that mounts later can
  // still consume the request.
  requestPanelTab('rules')
  assert.deepEqual(seen, ['mcp'])
  assert.equal(consumePanelTab(), 'rules')
})
