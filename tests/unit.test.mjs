/**
 * Unit tests for the pure logic on both sides.
 *
 * They run against the TypeScript sources through Node's test runner, so a
 * regression in parsing, merging or enablement fails before a bundle is built.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseFrontmatter } from '../src/host/frontmatter/parse.js'
import { invocationOf, parseBoolean, serializeFrontmatter, withModelInvocation } from '../src/host/frontmatter/serialize.js'
import { mergeRows } from '../src/host/scan/merge.js'
import { resolveEnablement } from '../src/host/enablement/resolve.js'
import { parseGithubUrl } from '../src/host/install/sources.js'
import { filterGroups, countRows } from '../src/client/catalog-view.js'
import { format, zh } from '../src/client/i18n.js'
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

test('placeholder substitution', () => {
  assert.equal(format('stats.line', { total: 3, enabled: 2, disabled: 1 }, zh), '技能总数 3 · 已启用 2 · 已禁用 1')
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
    providedRows: async () => ({ rows: [], complete: true }),
    listWorkspaces: () => [],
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
