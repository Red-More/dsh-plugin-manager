/**
 * Unit tests for the MCP module.
 *
 * They exercise the parts a render test cannot: the durable document's repair
 * rules, the two-layer resolution, the visibility rule the runtime and the catalog
 * share, and the lifecycle hook that drops a purged workspace's definitions.
 *
 * The visibility assertions are the important ones. "Workspace-scoped" is the
 * requirement that has no official implementation, so what it means is pinned here
 * rather than left to whichever code path happened to run.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import nodePath from 'node:path'

import {
  credentialRefOf,
  MCP_OVERRIDE_PREFIX,
  isMcpName,
  isMcpOverrideKey,
  mcpNameFromOverrideKey,
  mcpOverrideKey,
  mcpToolPrefix,
} from '../src/shared/mcp-constants.js'
import {
  McpStore,
  normalizeDefinition,
  parseDocument,
} from '../src/host/mcp/store.js'
import {
  decorateMcpRow,
  definitionComplete,
  definitionsFor,
  emptyRuntime,
  mcpDisabledReasonOf,
  resolveMcpEnablement,
  runtimeInfoOf,
  runtimeStateOf,
  serverOfTool,
} from '../src/host/mcp/resolve.js'
import { belongsTo, statsOf } from '../src/host/mcp/catalog.js'
import { configOf, visibleOf } from '../src/host/mcp/runtime.js'
import { definitionOfProfile, readProfileMcpRows } from '../src/host/mcp/profile.js'
import { createMcpCatalog } from '../src/host/mcp/catalog.js'
import { OverrideStore } from '../src/host/store/override-store.js'

/** A definition with sensible defaults. */
function stdio(overrides = {}) {
  return {
    transport: 'stdio',
    command: 'npx',
    args: ['-y', 'demo-mcp'],
    env: [],
    cwd: '',
    ...overrides,
  }
}

/** A stored record with sensible defaults. */
function record(overrides = {}) {
  return {
    name: 'demo',
    definition: stdio(),
    description: '',
    scope: 'global',
    workspaceRoot: null,
    enabled: true,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  }
}

/** A temporary directory for store documents. */
async function tempDir(label) {
  return mkdtemp(nodePath.join(tmpdir(), `dsm-mcp-${label}-`))
}

// ---------------------------------------------------------------- constants

test('a server name follows the harness grammar, not the skill grammar', () => {
  // The harness pattern is [A-Za-z0-9_-]{1,32}: wider than a skill name, because a
  // server name is a tool namespace rather than a file name.
  assert.equal(isMcpName('demo'), true)
  assert.equal(isMcpName('Demo_Server-2'), true)
  assert.equal(isMcpName('a'), true)
  assert.equal(isMcpName('a'.repeat(32)), true)
  assert.equal(isMcpName('a'.repeat(33)), false)
  assert.equal(isMcpName(''), false)
  assert.equal(isMcpName('with space'), false)
  assert.equal(isMcpName('dot.name'), false)
  assert.equal(isMcpName('kebab-case'), true)
  // A slash would escape the namespace entirely.
  assert.equal(isMcpName('a/b'), false)
})

test('an override key cannot collide with a skill name', () => {
  // Both layers share one override store, so the prefix is what keeps a server
  // override from being read as a skill override.
  assert.equal(mcpOverrideKey('demo'), `${MCP_OVERRIDE_PREFIX}demo`)
  assert.equal(isMcpOverrideKey('mcp:demo'), true)
  assert.equal(isMcpOverrideKey('demo'), false)
  // A skill name is kebab-case and never contains a colon, so there is no name that
  // could be both.
  assert.equal(isMcpOverrideKey('some-skill'), false)
  assert.equal(mcpNameFromOverrideKey('mcp:demo'), 'demo')
  assert.equal(mcpToolPrefix('demo'), 'mcp__demo__')
})

// ------------------------------------------------------------- the document

test('a definition keeps only the fields its transport can use', () => {
  // Switching transport back and forth in the form must not leave a stale command
  // on an http definition: validate would refuse it and the row would show a
  // confusing failure.
  const http = normalizeDefinition({
    transport: 'streamable-http',
    url: 'https://example.test/mcp',
    command: 'leftover',
    args: ['leftover'],
    headers: [{ key: 'X-A', value: '1' }],
    auth: 'none',
  })
  assert.equal(http.transport, 'streamable-http')
  assert.equal(http.url, 'https://example.test/mcp')
  assert.equal(http.command, undefined)
  assert.equal(http.args, undefined)
  assert.deepEqual(http.headers, [{ key: 'X-A', value: '1' }])

  const stdioDef = normalizeDefinition({
    transport: 'stdio',
    command: 'node',
    url: 'https://leftover.test',
    args: ['  spaced  ', ''],
    env: [{ key: 'TOKEN', value: 'x', secret: true }],
  })
  assert.equal(stdioDef.command, 'node')
  assert.equal(stdioDef.url, undefined)
  // Empty arguments are dropped; whitespace is trimmed.
  assert.deepEqual(stdioDef.args, ['spaced'])
  // A secret row is a credential reference, not a literal: the value is cleared
  // so a plain-text secret can never be persisted (S3).
  assert.deepEqual(stdioDef.env, [{ key: 'TOKEN', value: '', secret: true }])
})

test('an unusable definition is refused rather than repaired', () => {
  assert.equal(normalizeDefinition(undefined), null)
  assert.equal(normalizeDefinition({ transport: 'stdio' }), null)
  assert.equal(normalizeDefinition({ transport: 'streamable-http' }), null)
  assert.equal(normalizeDefinition({ transport: 'grpc', url: 'x' }), null)
  // A blank command is not a command.
  assert.equal(normalizeDefinition({ transport: 'stdio', command: '   ' }), null)
})

test('a document drops what it cannot trust instead of guessing', async () => {
  const records = parseDocument({
    version: 1,
    servers: [
      // Kept.
      { name: 'good', definition: stdio(), scope: 'global', enabled: true },
      // Dropped: illegal name, so no tool namespace could be built for it.
      { name: 'bad name', definition: stdio(), scope: 'global' },
      // Dropped: a workspace definition with no workspace can never be shown.
      { name: 'nowhere', definition: stdio(), scope: 'workspace' },
      // Dropped: duplicate name; the first one wins.
      { name: 'good', definition: stdio({ command: 'other' }), scope: 'global' },
      // Kept: a missing `enabled` means on, which is the historical default.
      { name: 'legacy', definition: stdio(), scope: 'global' },
    ],
  })
  assert.deepEqual(
    records.map((entry) => entry.name),
    ['good', 'legacy'],
  )
  assert.equal(records[1].enabled, true)
})

test('definitions round-trip through the document', async () => {
  const dir = await tempDir('store')
  const file = nodePath.join(dir, 'mcp.json')
  const store = new McpStore({ filePath: file })
  await store.load()

  const saved = await store.save({
    name: 'demo',
    description: '  Demo   server  ',
    definition: stdio(),
    scope: 'global',
  })
  assert.equal(saved.ok, true)
  assert.equal(saved.record.description, 'Demo server')

  const reread = new McpStore({ filePath: file })
  await reread.load()
  assert.equal(reread.get('demo').name, 'demo')
  assert.equal(reread.get('demo').definition.command, 'npx')
  // The description is collapsed to one line when stored.
  assert.equal(reread.get('demo').description, 'Demo server')
})

test('a name cannot be taken by two definitions', async () => {
  const dir = await tempDir('names')
  const store = new McpStore({ filePath: nodePath.join(dir, 'mcp.json') })
  await store.load()

  assert.equal((await store.save({ name: 'demo', description: '', definition: stdio(), scope: 'global' })).ok, true)

  // A workspace definition with the same name is refused too: the name is a tool
  // namespace, and two servers claiming one namespace is exactly what the harness
  // rejects.
  const clash = await store.save({
    name: 'demo',
    description: '',
    definition: stdio(),
    scope: 'workspace',
    workspaceRoot: dir,
  })
  assert.equal(clash.ok, false)
  assert.match(clash.error, /already exists/)

  // An illegal name is refused before it reaches the document.
  const illegal = await store.save({ name: 'bad name', description: '', definition: stdio(), scope: 'global' })
  assert.equal(illegal.ok, false)
})

test('a rename replaces the old record in one write', async () => {
  const dir = await tempDir('rename')
  const file = nodePath.join(dir, 'mcp.json')
  const store = new McpStore({ filePath: file })
  await store.load()
  await store.save({ name: 'before', description: '', definition: stdio(), scope: 'global' })

  const renamed = await store.save({
    original: 'before',
    name: 'after',
    description: '',
    definition: stdio(),
    scope: 'global',
  })
  assert.equal(renamed.ok, true)
  assert.equal(store.has('before'), false)
  assert.equal(store.has('after'), true)

  // Renaming onto a name already in use is refused, and the original survives.
  await store.save({ name: 'other', description: '', definition: stdio(), scope: 'global' })
  const collision = await store.save({
    original: 'after',
    name: 'other',
    description: '',
    definition: stdio(),
    scope: 'global',
  })
  assert.equal(collision.ok, false)
  assert.equal(store.has('after'), true)
  assert.equal(store.has('other'), true)
})

test('a corrupt document leaves a usable store', async () => {
  const dir = await tempDir('corrupt')
  const file = nodePath.join(dir, 'mcp.json')
  await writeFile(file, '{ this is not json', 'utf8')
  const store = new McpStore({ filePath: file })
  await store.load()
  assert.deepEqual(store.all(), [])
  // The panel is still usable: a definition can be added over the broken file.
  assert.equal((await store.save({ name: 'demo', description: '', definition: stdio(), scope: 'global' })).ok, true)
})

test('purging a workspace drops its definitions and keeps the globals', async () => {
  const dir = await tempDir('purge')
  const file = nodePath.join(dir, 'mcp.json')
  const workspace = nodePath.join(dir, 'ws')
  const store = new McpStore({ filePath: file })
  await store.load()
  await store.save({ name: 'global-one', description: '', definition: stdio(), scope: 'global' })
  await store.save({ name: 'local-one', description: '', definition: stdio(), scope: 'workspace', workspaceRoot: workspace })

  const removed = await store.deleteWorkspace(workspace)
  assert.equal(removed, 1)
  assert.equal(store.has('local-one'), false)
  assert.equal(store.has('global-one'), true)

  const document = JSON.parse(await readFile(file, 'utf8'))
  assert.deepEqual(document.servers.map((entry) => entry.name), ['global-one'])
})

// --------------------------------------------------------------- the layers

test('the two enablement layers cover the four-cell matrix', () => {
  // No override: the global switch decides.
  assert.equal(resolveMcpEnablement({ record: record({ enabled: true }), override: undefined, paused: false }).effectiveEnabled, true)
  assert.equal(resolveMcpEnablement({ record: record({ enabled: false }), override: undefined, paused: false }).effectiveEnabled, false)

  // A workspace override wins over the global layer in both directions, which is
  // what makes "enable it here only" and "disable it here only" possible.
  assert.equal(resolveMcpEnablement({ record: record({ enabled: false }), override: 'enabled', paused: false }).effectiveEnabled, true)
  assert.equal(resolveMcpEnablement({ record: record({ enabled: true }), override: 'disabled', paused: false }).effectiveEnabled, false)
})

test('a paused workspace resolves as if no override existed', () => {
  // The restore question has not been answered, so showing an override as active
  // would answer it for the user.
  const resolved = resolveMcpEnablement({
    record: record({ enabled: false }),
    override: 'enabled',
    paused: true,
  })
  assert.equal(resolved.override, 'default')
  assert.equal(resolved.effectiveEnabled, false)
  assert.equal(resolved.paused, true)
})

test('both layers are always writable, so a refusal is never about the row', () => {
  // Unlike a provider-backed skill there is no "no body to serve" case: the global
  // switch flips the definition, and the workspace switch records an override.
  const resolved = resolveMcpEnablement({ record: record(), override: undefined, paused: false })
  assert.equal(resolved.reason, null)

  // What can be wrong is the runtime or the composition.
  assert.equal(mcpDisabledReasonOf(resolved, emptyRuntime('failed'), true), 'failed')
  assert.equal(mcpDisabledReasonOf(resolved, emptyRuntime('connected'), false), 'unsupported')
  const paused = resolveMcpEnablement({ record: record(), override: undefined, paused: true })
  assert.equal(mcpDisabledReasonOf(paused, emptyRuntime('disabled'), true), 'paused')
  // A disabled server is not "failed": there is nothing to report.
  assert.equal(mcpDisabledReasonOf(resolved, emptyRuntime('disabled'), true), null)
})

test('the visibility rule is the one the catalog and the runtime share', () => {
  // This is the whole of the workspace layer: mount globally, hide everywhere the
  // definition is not enabled. `visibleOf` is what both halves call.
  const here = '/work/a'
  const on = record({ enabled: true })
  const off = record({ enabled: false })

  assert.equal(visibleOf(on, here, undefined, false), true)
  assert.equal(visibleOf(off, here, undefined, false), false)
  assert.equal(visibleOf(off, here, 'enabled', false), true)
  assert.equal(visibleOf(on, here, 'disabled', false), false)
  // A paused workspace sees nothing from this module.
  assert.equal(visibleOf(on, here, undefined, true), false)
  assert.equal(visibleOf(on, here, 'enabled', true), false)
})

test('ownership outranks both layers', () => {
  // A workspace definition belongs to one workspace. Even with its global switch on
  // and an `enabled` override recorded elsewhere, another workspace must not see it
  // — that was the leak this rule exists to close.
  const local = record({ scope: 'workspace', workspaceRoot: '/work/a', enabled: true })

  assert.equal(visibleOf(local, '/work/a', undefined, false), true)
  assert.equal(visibleOf(local, '/work/b', undefined, false), false, 'another workspace must not see it')
  assert.equal(visibleOf(local, '/work/b', 'enabled', false), false, 'not even with an override')
  assert.equal(visibleOf(local, '/work/a', 'disabled', false), false, 'its own workspace can still hide it')

  // A workspace definition with no recorded root is unshowable rather than global.
  const orphan = record({ scope: 'workspace', workspaceRoot: null, enabled: true })
  assert.equal(visibleOf(orphan, '/work/a', undefined, false), false)

  // A global definition belongs everywhere, so ownership never blocks it.
  const global = record({ enabled: true })
  assert.equal(visibleOf(global, '/work/anything', undefined, false), true)

  // Comparison is path-normalized, so two spellings of one directory agree.
  assert.equal(visibleOf(local, '/work/a/', undefined, false), true)
  assert.equal(visibleOf(local, '\\work\\a', undefined, false), process.platform === 'win32')
})

test('a workspace definition belongs to one workspace only', () => {
  const local = record({ scope: 'workspace', workspaceRoot: '/work/a' })
  assert.equal(belongsTo(local, '/work/a'), true)
  assert.equal(belongsTo(local, '/work/b'), false)
  // A global definition belongs everywhere.
  assert.equal(belongsTo(record(), '/work/b'), true)
})

test('the list shows globals plus this workspace\'s own definitions', () => {
  const globals = [record({ name: 'g1' }), record({ name: 'g2' })]
  const locals = [record({ name: 'l1', scope: 'workspace', workspaceRoot: '/work/a' })]
  const merged = definitionsFor(globals, locals)
  assert.deepEqual(merged.map((entry) => entry.name), ['g1', 'g2', 'l1'])
  // A name that somehow appears in both is shown once: the runtime allows one
  // instance per name, so showing two rows would offer a switch over nothing.
  const duplicated = definitionsFor(globals, [record({ name: 'g1', scope: 'workspace', workspaceRoot: '/work/a' })])
  assert.deepEqual(duplicated.map((entry) => entry.name), ['g1', 'g2'])
})

test('counters follow the effective layer, not the stored switch', () => {
  const row = (name, enabled, scope = 'global') =>
    decorateMcpRow(
      record({ name, enabled, scope }),
      resolveMcpEnablement({ record: record({ name, enabled, scope }), override: undefined, paused: false }),
      emptyRuntime(enabled ? 'connected' : 'disabled'),
      true,
    )
  const groups = [
    { scope: 'global', label: { zh: '', en: '' }, servers: [row('a', true), row('b', false)] },
    { scope: 'workspace', label: { zh: '', en: '' }, servers: [row('c', true, 'workspace')] },
  ]
  assert.deepEqual(statsOf(groups), { total: 3, enabled: 2, disabled: 1 })
})

// -------------------------------------------------------------- the config

test('a definition becomes the config the harness validates', () => {
  // The fields are exactly the ones dsh-mcp-client accepts: an extra one would be
  // refused by validate and turn into a confusing failed mount.
  const stdioConfig = configOf('demo', stdio())
  assert.equal(stdioConfig.serverName, 'demo')
  assert.equal(stdioConfig.transport, 'stdio')
  assert.equal(stdioConfig.command, 'npx')
  assert.deepEqual(stdioConfig.args, ['-y', 'demo-mcp'])
  assert.deepEqual(stdioConfig.env, {})
  // A managed server that fails must not take the composition down.
  assert.equal(stdioConfig.failOnStartupError, false)
  assert.equal(stdioConfig.toolLoading, 'eager')

  const httpConfig = configOf('web', {
    transport: 'streamable-http',
    url: 'https://example.test/mcp',
    headers: [{ key: 'X-A', value: '1' }],
    auth: 'none',
  })
  assert.equal(httpConfig.transport, 'streamable-http')
  assert.deepEqual(httpConfig.headers, { 'X-A': '1' })
  assert.equal(httpConfig.oauth, undefined)
  // The harness expands `${credential:REF}` only when expandTemplates is on; a
  // token reference and a secret row are template tokens by construction.
  assert.equal(stdioConfig.expandTemplates, true)
  assert.equal(httpConfig.expandTemplates, true)
})

test('a secret row becomes a credential reference, never a literal', () => {
  // The document must not hold a plain-text secret; the harness resolves
  // ${credential:REF} itself.
  const secretOnly = configOf('demo', {
    transport: 'stdio',
    command: 'node',
    env: [{ key: 'API_KEY', value: '', secret: true }],
  })
  assert.deepEqual(secretOnly.env, { API_KEY: '${credential:API_KEY}' })

  // A value sent alongside `secret: true` is ignored, never used as a literal.
  const withValue = configOf('demo', {
    transport: 'stdio',
    command: 'node',
    env: [{ key: 'API_KEY', value: 'sk-plaintext', secret: true }],
  })
  assert.deepEqual(withValue.env, { API_KEY: '${credential:API_KEY}' })

  const token = configOf('web', {
    transport: 'streamable-http',
    url: 'https://example.test/mcp',
    headers: [],
    auth: 'token',
    tokenRef: 'MY_TOKEN',
  })
  assert.equal(token.headers.Authorization, 'Bearer ${credential:MY_TOKEN}')
  // A token reference is not an OAuth config: the two cannot coexist, and
  // validate refuses a combination that carries both.
  assert.equal(token.oauth, undefined)
})

test('a reference name is normalized to the harness template grammar', () => {
  // `${credential:REF}` requires REF to match [A-Za-z_][A-Za-z0-9_]*; a header key
  // like `x-api-key` is a legal header name but not a legal reference name.
  const header = configOf('web', {
    transport: 'streamable-http',
    url: 'https://example.test/mcp',
    headers: [{ key: 'x-api-key', value: '', secret: true }],
    auth: 'none',
  })
  assert.equal(header.headers['x-api-key'], '${credential:x_api_key}')
  assert.match(header.headers['x-api-key'], /^\$\{credential:[A-Za-z_][A-Za-z0-9_]*\}$/)

  // A leading digit cannot start a reference name.
  const leadingDigit = configOf('web', {
    transport: 'streamable-http',
    url: 'https://example.test/mcp',
    headers: [{ key: '2fa', value: '', secret: true }],
    auth: 'none',
  })
  assert.match(leadingDigit.headers['2fa'], /^\$\{credential:[A-Za-z_][A-Za-z0-9_]*\}$/)
})

test('credential references are normalized to the credentials-store grammar', () => {
  // The credentials seam requires refs to match [A-Za-z_][A-Za-z0-9_]*; the
  // helper lives in shared code so the host runtime, the client form hint and
  // the tests agree on one rule.
  assert.equal(credentialRefOf('x-api-key'), 'x_api_key')
  assert.equal(credentialRefOf('X-Api-Key'), 'X_Api_Key')
  assert.equal(credentialRefOf('2fa'), 'MCP_2fa')
  assert.equal(credentialRefOf('已配置'), '___')
  for (const key of ['x-api-key', 'API_KEY', '2fa', 'a b', 'x.y']) {
    assert.match(credentialRefOf(key), /^[A-Za-z_][A-Za-z0-9_]*$/)
  }
})

test('an OAuth definition carries its own credential key', () => {
  const oauthConfig = configOf('web', {
    transport: 'streamable-http',
    url: 'https://example.test/mcp',
    headers: [],
    auth: 'oauth',
    clientId: 'client-1',
    scope: 'read',
  })
  assert.deepEqual(oauthConfig.oauth, {
    credentialKey: 'mcp-client/web',
    clientId: 'client-1',
    scope: 'read',
  })
})

// ------------------------------------------------------- connection states

test('the harness connection status maps onto what the panel shows', () => {
  assert.equal(runtimeStateOf({ state: 'connected', toolCount: 3, connectedAt: 1 }), 'connected')
  assert.equal(runtimeStateOf({ state: 'connecting', attempt: 1 }), 'connecting')
  assert.equal(runtimeStateOf({ state: 'reconnecting', attempt: 2, maxAttempts: 5, nextRetryAtMs: 1, lastError: '' }), 'reconnecting')
  assert.equal(runtimeStateOf({ state: 'failed', reason: 'gave-up' }), 'failed')
  assert.equal(runtimeStateOf({ state: 'closed', result: {} }), 'disabled')
  // Both waiting states read the same in the panel: the user has to act, and the
  // distinction between a missing credential and a missing authorization is not
  // one the row can offer a different control for.
  assert.equal(runtimeStateOf({ state: 'waiting-credentials', lastError: '' }), 'waiting')
  assert.equal(runtimeStateOf({ state: 'waiting-authorization', reason: 'missing', lastError: '' }), 'waiting')
  assert.equal(runtimeStateOf(undefined), 'unknown')
})

test('a runtime summary reports the tool count the status carries', () => {
  const info = runtimeInfoOf({ state: 'connected', toolCount: 4, connectedAt: 1 }, [])
  assert.equal(info.state, 'connected')
  assert.equal(info.toolCount, 4)

  // When the status carries no count, the registered names are the count.
  const fromNames = runtimeInfoOf({ state: 'connected' }, ['mcp__demo__a', 'mcp__demo__b'])
  assert.equal(fromNames.toolCount, 2)
  assert.deepEqual(fromNames.tools, ['mcp__demo__a', 'mcp__demo__b'])

  // A failed status keeps its reason: it is the sentence the row shows.
  const failed = runtimeInfoOf({ state: 'failed', lastError: 'spawn ENOENT' }, [])
  assert.equal(failed.lastError, 'spawn ENOENT')
})

// ------------------------------------------------------------ tool naming

test('a tool is attributed to the server that owns its prefix', () => {
  const names = ['demo', 'demo-extra']
  assert.equal(serverOfTool('mcp__demo__search', names), 'demo')
  assert.equal(serverOfTool('mcp__demo-extra__search', names), 'demo-extra')
  assert.equal(serverOfTool('mcp__other__search', names), null)
  // A prefix match must include the trailing separator, or `demo` would claim
  // `demo-extra`'s tools.
  assert.equal(serverOfTool('mcp__demo-extra__search', ['demo']), null)
})

test('a definition is complete when its transport has what it needs', () => {
  assert.equal(definitionComplete({ transport: 'stdio', command: 'node' }), true)
  assert.equal(definitionComplete({ transport: 'stdio', command: '   ' }), false)
  assert.equal(definitionComplete({ transport: 'streamable-http', url: 'https://x.test' }), true)
  assert.equal(definitionComplete({ transport: 'streamable-http', url: '' }), false)
})

// ---------------------------------------- profile-composition custom MCP rows

test('the profile server row and manager dictionary are read as custom rows', () => {
  // The user's CodeGraph server lives in the profile's
  // `@deepseek-ai/dsh-mcp-manager/server` row, not in this plugin's mcp.json.
  const entries = [
    {
      options: {
        id: 'mcp-server-codegraph',
        name: '@deepseek-ai/dsh-mcp-manager/server',
        config: {
          serverName: 'codegraph',
          transport: 'stdio',
          command: 'node.exe',
          args: ['--liftoff-only', 'serve', '--mcp'],
          env: {},
          cwd: '',
        },
      },
    },
    {
      options: {
        id: 'mcp-manager',
        name: '@deepseek-ai/dsh-mcp-manager',
        config: {
          servers: {
            remote: { transport: 'streamable-http', url: 'https://example.test/mcp', headers: { 'X-Key': '${credential:X_Key}' }, enabled: false },
          },
        },
      },
    },
  ]
  const rows = readProfileMcpRows({
    loader: { entries: () => entries },
    manager: {
      list: () => [
        { name: 'codegraph', configured: true, status: { state: 'connected', toolCount: 2 } },
        // A connector-registered server has no custom server row and stays out.
        { name: 'feishu', configured: false, status: { state: 'connected', toolCount: 5 } },
      ],
    },
    tools: { getAll: () => [{ name: 'mcp__codegraph__codegraph_explore' }] },
  })

  assert.deepEqual(rows.map((row) => row.record.name), ['codegraph', 'remote'])
  const codegraph = rows[0]
  assert.equal(codegraph.record.scope, 'global')
  assert.equal(codegraph.record.enabled, true)
  assert.equal(codegraph.record.definition.transport, 'stdio')
  assert.deepEqual(codegraph.record.definition.args, ['--liftoff-only', 'serve', '--mcp'])
  assert.equal(codegraph.runtime.state, 'connected')
  assert.equal(codegraph.runtime.toolCount, 2)

  const remote = rows[1]
  assert.equal(remote.record.enabled, false)
  assert.equal(remote.record.definition.transport, 'streamable-http')
  assert.deepEqual(remote.record.definition.headers, [{ key: 'X-Key', value: '', secret: true }])
})

test('a disabled profile server row is reported as disabled', () => {
  const rows = readProfileMcpRows({
    loader: {
      entries: () => [
        {
          options: {
            name: '@deepseek-ai/dsh-mcp-manager/server',
            disabled: true,
            config: { serverName: 'off', transport: 'stdio', command: 'node' },
          },
        },
      ],
    },
  })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].record.enabled, false)
  assert.equal(rows[0].runtime.state, 'disabled')
})

test('an unrepresentable profile config is skipped, not shown as broken', () => {
  assert.equal(definitionOfProfile({ transport: 'stdio', command: '  ' }), null)
  assert.equal(definitionOfProfile({ transport: 'streamable-http', url: '' }), null)
  assert.equal(definitionOfProfile({ transport: 'grpc' }), null)
  const rows = readProfileMcpRows({
    loader: {
      entries: () => [
        { options: { name: '@deepseek-ai/dsh-mcp-manager/server', config: { serverName: 'bad', transport: 'grpc' } } },
      ],
    },
  })
  assert.deepEqual(rows, [])
})

test('the catalog merges profile rows read-only as custom-profile, never official, and lets own definitions win', async () => {
  const dir = await tempDir('profile-catalog')
  const store = new McpStore({ filePath: nodePath.join(dir, 'mcp.json') })
  await store.load()
  const overrides = new OverrideStore({ filePath: nodePath.join(dir, 'overrides.json') })
  await overrides.load()

  const runtime = {
    available: () => true,
    info: () => emptyRuntime('disabled'),
  }
  const profileRecord = record({ name: 'codegraph', definition: stdio({ command: 'node.exe' }) })
  const catalog = createMcpCatalog({
    store,
    overrides,
    runtime,
    paused: () => false,
    restorable: () => null,
    workspaces: async () => [],
    profile: () => [
      {
        record: profileRecord,
        runtime: { state: 'connected', toolCount: 3, lastError: null, tools: [] },
      },
      {
        record: record({ name: 'shadowed' }),
        runtime: { state: 'connected', toolCount: 1, lastError: null, tools: [] },
      },
    ],
  })
  await store.save({ name: 'shadowed', description: 'own', definition: stdio(), scope: 'global' })

  const payload = await catalog.build(dir)
  const servers = payload.groups.flatMap((group) => group.servers)
  const codegraph = servers.find((row) => row.name === 'codegraph')
  assert.ok(codegraph, 'the profile server is listed')
  // A custom server from the profile composition is NOT an official component.
  assert.equal(codegraph.source, 'profile')
  assert.notEqual(codegraph.source, 'official')
  assert.equal(codegraph.effectiveEnabled, true)
  assert.equal(codegraph.runtime.state, 'connected')
  assert.equal(codegraph.runtime.toolCount, 3)

  // This plugin's own definition wins if both sources carry the same name.
  const shadowed = servers.filter((row) => row.name === 'shadowed')
  assert.equal(shadowed.length, 1)
  assert.equal(shadowed[0].source, 'own')
  assert.equal(shadowed[0].description, 'own')
  assert.equal(payload.stats.total, 2)
})

test('a profile row is not shadowed by this plugin\'s definition in another workspace', async () => {
  const dir = await tempDir('profile-own-names')
  const store = new McpStore({ filePath: nodePath.join(dir, 'mcp.json') })
  await store.load()
  const overrides = new OverrideStore({ filePath: nodePath.join(dir, 'overrides.json') })
  await overrides.load()
  const workspaceA = nodePath.join(dir, 'work-a')
  const workspaceB = nodePath.join(dir, 'work-b')

  await store.save({
    name: 'codegraph',
    description: 'own workspace copy',
    definition: stdio(),
    scope: 'workspace',
    workspaceRoot: workspaceA,
  })
  const catalog = createMcpCatalog({
    store,
    overrides,
    runtime: { available: () => false, info: () => emptyRuntime('disabled') },
    paused: () => false,
    restorable: () => null,
    workspaces: async () => [],
    profile: () => [
      {
        record: record({ name: 'codegraph', definition: stdio({ command: 'node.exe' }) }),
        runtime: { state: 'connected', toolCount: 2, lastError: null, tools: [] },
      },
    ],
  })

  // In A, this plugin's own definition exists and owns the name.
  const inA = await catalog.build(workspaceA)
  const rowA = inA.groups.flatMap((group) => group.servers).filter((row) => row.name === 'codegraph')
  assert.equal(rowA.length, 1)
  assert.equal(rowA[0].source, 'own')

  // In B the workspace definition does not apply, so the profile server shows
  // through; its state does not depend on this plugin's own client host.
  const inB = await catalog.build(workspaceB)
  const rowB = inB.groups.flatMap((group) => group.servers).find((row) => row.name === 'codegraph')
  assert.ok(rowB)
  assert.equal(rowB.source, 'profile')
  assert.equal(rowB.runtime.state, 'connected')
  assert.equal(rowB.reason, null)
})
