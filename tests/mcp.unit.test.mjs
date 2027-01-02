/**
 * Unit tests for the self-owned MCP repository and config-file system.
 *
 * These tests cover definition conversion, repository CRUD, global/workspace
 * config file read/parse/write/delete, union semantics, and the plugin routes.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, writeFile, mkdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'

import {
  MCP_GLOBAL_FILE_NAME,
  MCP_REPO_FILE_NAME,
  MCP_SERVERS_KEY,
  MCP_WORKSPACE_DIR_NAME,
  MCP_WORKSPACE_FILE_NAME,
  isMcpName,
  mcpServerOfTool,
} from '../src/shared/mcp-constants.js'
import { ROUTES } from '../src/shared/constants.js'
import {
  definitionFromEntry,
  entryFromDefinition,
  normalizeDefinition,
  parseConfigText,
  serializeConfig,
} from '../src/host/mcp/definition.js'
import { McpConfigFiles, globalConfigPath, workspaceConfigPath } from '../src/host/mcp/config-files.js'
import { McpRepository } from '../src/host/mcp/repository.js'
import { createMcpManager } from '../src/host/mcp/manager.js'
import { createMcpRuntime, configOf } from '../src/host/mcp/runtime.js'
import { createMcpRoutes } from '../src/host/mcp/routes.js'

const STDIO = {
  transport: 'stdio',
  command: 'npx',
  args: ['-y', 'demo-mcp'],
  env: [
    { key: 'API_KEY', value: '', secret: true },
    { key: 'MODE', value: 'test' },
  ],
  cwd: '/tmp/demo',
}

const HTTP_TOKEN = {
  transport: 'streamable-http',
  url: 'https://mcp.example.com/mcp',
  headers: [{ key: 'X-Team', value: 'core' }],
  auth: 'token',
  tokenRef: 'MCP_DEMO_TOKEN',
}

const HTTP_OAUTH = {
  transport: 'streamable-http',
  url: 'https://mcp.example.com/mcp',
  headers: [],
  auth: 'oauth',
  clientId: 'client-123',
  scope: 'read',
}

async function tempDir() {
  return mkdtemp(path.join(os.tmpdir(), 'dsh-mcp-own-'))
}

function stubRuntime(overrides = {}) {
  const calls = { reconcile: 0, restart: [], probe: [], disposed: 0 }
  const runtime = {
    calls,
    available: () => true,
    info: () => ({ state: 'connected', toolCount: 1, lastError: null, tools: ['mcp__x__t'] }),
    async reconcile() { calls.reconcile += 1 },
    async restart(name) { calls.restart.push(name) },
    async probe(name, definition) {
      calls.probe.push({ name, definition })
      return { ok: true, stage: null, message: '', durationMs: 1, toolNames: [], truncated: false, serverInfo: null }
    },
    dispose() { calls.disposed += 1 },
    ...overrides,
  }
  return runtime
}

async function makeManager(root, options = {}) {
  const runtime = options.runtime ?? stubRuntime()
  const roots = options.roots ?? []
  const enabled = options.enabled ?? (() => true)
  const manager = createMcpManager({
    stateDir: path.join(root, 'state'),
    runtime,
    workspaceRoots: () => roots,
    enabled,
    warn: () => {},
  })
  await manager.refresh()
  return { manager, runtime }
}

async function exists(file) {
  try {
    await stat(file)
    return true
  } catch {
    return false
  }
}

test('definition conversion keeps every edited field across the config-file boundary', () => {
  const stdio = normalizeDefinition(STDIO)
  assert.deepEqual(stdio.env, STDIO.env)
  const entry = entryFromDefinition('demo', stdio)
  assert.deepEqual(entry, {
    transport: 'stdio',
    command: 'npx',
    args: ['-y', 'demo-mcp'],
    env: { API_KEY: '${credential:API_KEY}', MODE: 'test' },
    cwd: '/tmp/demo',
  })
  assert.deepEqual(definitionFromEntry(entry), stdio)

  const token = normalizeDefinition(HTTP_TOKEN)
  const tokenEntry = entryFromDefinition('demo', token)
  assert.deepEqual(tokenEntry, {
    transport: 'streamable-http',
    url: 'https://mcp.example.com/mcp',
    headers: { 'X-Team': 'core', Authorization: 'Bearer ${credential:MCP_DEMO_TOKEN}' },
  })
  assert.deepEqual(definitionFromEntry(tokenEntry), token)

  const oauth = normalizeDefinition(HTTP_OAUTH)
  const oauthEntry = entryFromDefinition('demo', oauth)
  assert.deepEqual(oauthEntry, {
    transport: 'streamable-http',
    url: 'https://mcp.example.com/mcp',
    headers: {},
    oauth: { credentialKey: 'mcp-client/demo', clientId: 'client-123', scope: 'read' },
  })
  assert.deepEqual(definitionFromEntry(oauthEntry), oauth)
})

test('definition normalization rejects incomplete configs and accepts manual transport aliases', () => {
  assert.equal(normalizeDefinition({ transport: 'stdio', command: '' }), null)
  assert.equal(normalizeDefinition({ transport: 'streamable-http', url: 'ftp://x' }), null)
  assert.equal(normalizeDefinition({ transport: 'streamable-http', url: 'https://x', auth: 'token' }), null)
  assert.deepEqual(normalizeDefinition({ command: 'node', args: ['a.js'] }), {
    transport: 'stdio', command: 'node', args: ['a.js'], env: [], cwd: '',
  })
  assert.deepEqual(normalizeDefinition({ transport: 'http', url: 'https://x' }), {
    transport: 'streamable-http', url: 'https://x', headers: [], auth: 'none',
  })
})

test('parseConfigText parses mcpServers, warns about invalid entries, and refuses malformed roots', () => {
  const text = JSON.stringify({
    mcpServers: {
      good: { transport: 'stdio', command: 'node', args: ['x.js'] },
      'bad name': { transport: 'stdio', command: 'node' },
      broken: { transport: 'stdio', command: '' },
    },
  })
  const parsed = parseConfigText(text)
  assert.deepEqual(Object.keys(parsed.servers), ['good'])
  assert.equal(parsed.warnings.length, 2)
  assert.throws(() => parseConfigText('{not json'), /invalid JSON/)
  assert.throws(() => parseConfigText('[]'), /expected a JSON object/)
  assert.throws(() => parseConfigText('{"x":1}'), /missing "mcpServers"/)
  assert.deepEqual(parseConfigText('{}').servers, {})
  assert.equal(serializeConfig({ good: parsed.servers.good }), `${JSON.stringify({ mcpServers: { good: entryFromDefinition('good', parsed.servers.good) } }, null, 2)}\n`)
})

test('repository persists CRUD, rejects duplicates, supports rename, and degrades on corruption', async () => {
  const root = await tempDir()
  try {
    const file = path.join(root, 'mcp-repo.json')
    const repo = new McpRepository({ filePath: file })
    await repo.load()
    assert.equal(repo.all().length, 0)

    const created = await repo.save({ name: 'demo', description: 'Demo server', definition: STDIO })
    assert.equal(created.ok, true)
    assert.equal(repo.get('demo').description, 'Demo server')
    const saved = JSON.parse(await readFile(file, 'utf8'))
    assert.equal(saved.version, 1)
    assert.equal(saved.servers[0].name, 'demo')
    assert.equal(saved.servers[0].enabled, undefined)

    const duplicate = await repo.save({ name: 'DEMO', description: '', definition: STDIO })
    assert.equal(duplicate.ok, false)
    const renamed = await repo.save({ original: 'demo', name: 'demo2', description: 'Renamed', definition: HTTP_TOKEN })
    assert.equal(renamed.ok, true)
    assert.equal(repo.has('demo'), false)
    assert.equal(repo.get('demo2').description, 'Renamed')

    const reloaded = new McpRepository({ filePath: file })
    await reloaded.load()
    assert.equal(reloaded.has('demo2'), true)
    assert.deepEqual(reloaded.get('demo2').definition, normalizeDefinition(HTTP_TOKEN))

    assert.equal(await reloaded.remove('demo2'), true)
    assert.equal(reloaded.all().length, 0)

    await writeFile(file, '{broken', 'utf8')
    const corrupt = new McpRepository({ filePath: file })
    await corrupt.load()
    assert.equal(corrupt.all().length, 0)
    assert.ok(corrupt.error !== null)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('global config enable writes every repository entry and global disable deletes the file', async () => {
  const root = await tempDir()
  try {
    const stateDir = path.join(root, 'state')
    const globalFile = path.join(stateDir, MCP_GLOBAL_FILE_NAME)
    const files = new McpConfigFiles({ globalFile })
    const definitions = new Map([
      ['one', normalizeDefinition(STDIO)],
      ['two', normalizeDefinition(HTTP_TOKEN)],
    ])
    assert.equal(await files.globalExists(), false)

    assert.equal(await files.enableGlobal(definitions), 2)
    assert.equal(await files.globalExists(), true)
    const parsed = JSON.parse(await readFile(globalFile, 'utf8'))
    assert.deepEqual(Object.keys(parsed[MCP_SERVERS_KEY]).sort(), ['one', 'two'])
    assert.equal(parsed[MCP_SERVERS_KEY].one.command, 'npx')
    assert.equal(parsed[MCP_SERVERS_KEY].one.env.API_KEY, '${credential:API_KEY}')
    assert.equal(parsed[MCP_SERVERS_KEY].two.headers.Authorization, 'Bearer ${credential:MCP_DEMO_TOKEN}')

    assert.equal(await files.disableGlobal(), true)
    assert.equal(await files.globalExists(), false)
    assert.equal(await files.disableGlobal(), false)

    // syncGlobal never recreates a missing file (missing = globally disabled).
    assert.equal(await files.syncGlobal(definitions), false)
    assert.equal(await files.globalExists(), false)
    await files.enableGlobal(definitions)
    await writeFile(globalFile, JSON.stringify({ mcpServers: { stale: entryFromDefinition('stale', normalizeDefinition(HTTP_OAUTH)) } }), 'utf8')
    assert.equal(await files.syncGlobal(new Map([['one', normalizeDefinition(STDIO)]])), true)
    const after = JSON.parse(await readFile(globalFile, 'utf8'))
    assert.deepEqual(Object.keys(after[MCP_SERVERS_KEY]), ['one'])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('workspace config supports full read/parse/write/remove/delete operations', async () => {
  const root = await tempDir()
  try {
    const workspace = path.join(root, 'ws')
    const file = workspaceConfigPath(workspace)
    assert.equal(file, path.join(workspace, MCP_WORKSPACE_DIR_NAME, MCP_WORKSPACE_FILE_NAME))
    const files = new McpConfigFiles({ globalFile: path.join(root, 'state', MCP_GLOBAL_FILE_NAME) })
    const stdio = normalizeDefinition(STDIO)
    const http = normalizeDefinition(HTTP_TOKEN)

    assert.deepEqual(await files.enableWorkspace(workspace, 'alpha', stdio), { entries: 1 })
    assert.equal(await exists(file), true)
    assert.deepEqual(await files.enableWorkspace(workspace, 'beta', http), { entries: 2 })
    const read = await files.readWorkspace(workspace)
    assert.equal(read.exists, true)
    assert.equal(read.error, null)
    assert.deepEqual(Object.keys(read.servers).sort(), ['alpha', 'beta'])
    assert.deepEqual(read.servers.alpha, stdio)
    assert.deepEqual(read.servers.beta, http)

    const removed = await files.disableWorkspace(workspace, 'alpha')
    assert.deepEqual(removed, { removed: true, fileDeleted: false, entries: 1 })
    assert.equal((await files.readWorkspace(workspace)).servers.alpha, undefined)

    const missing = await files.disableWorkspace(workspace, 'nope')
    assert.deepEqual(missing, { removed: false, fileDeleted: false, entries: 1 })

    const last = await files.disableWorkspace(workspace, 'beta')
    assert.deepEqual(last, { removed: true, fileDeleted: true, entries: 0 })
    assert.equal(await exists(file), false)

    // A manually authored file is parsed; an invalid existing file is never clobbered.
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, JSON.stringify({ mcpServers: { manual: entryFromDefinition('manual', stdio) } }), 'utf8')
    assert.deepEqual(Object.keys((await files.readWorkspace(workspace)).servers), ['manual'])
    await writeFile(file, '{broken', 'utf8')
    await assert.rejects(() => files.enableWorkspace(workspace, 'x', stdio), /cannot update/)
    assert.equal(await readFile(file, 'utf8'), '{broken')
    assert.equal(await files.clearWorkspace(workspace), true)
    assert.equal(await exists(file), false)
    assert.equal(await files.clearWorkspace(workspace), false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('manager implements union semantics, syncs files after repository changes, and reports the catalog', async () => {
  const root = await tempDir()
  try {
    const wsA = path.join(root, 'ws-a')
    const wsB = path.join(root, 'ws-b')
    const { manager, runtime } = await makeManager(root, { roots: [wsA, wsB] })

    const saved = await manager.save({ name: 'alpha', description: 'Alpha', definition: STDIO })
    assert.equal(saved.ok, true)
    await manager.save({ name: 'beta', description: 'Beta', definition: HTTP_TOKEN })

    // Global disabled, no workspace files: repository rows are listed but disabled.
    let payload = await manager.list(wsA)
    assert.equal(payload.globalEnabled, false)
    assert.equal(payload.workspaceEnabled, false)
    assert.equal(payload.stats.total, 2)
    assert.equal(payload.stats.enabled, 0)
    assert.equal(manager.isVisible(wsA, 'alpha'), false)

    // Workspace enable writes only that workspace's file and enables only there.
    assert.deepEqual(await manager.setWorkspace(wsA, 'alpha', true), {
      workspace: wsA, name: 'alpha', enabled: true, fileExists: true, entries: 1,
    })
    assert.equal(manager.isVisible(wsA, 'alpha'), true)
    assert.equal(manager.isVisible(wsB, 'alpha'), false)
    const wsFileA = workspaceConfigPath(wsA)
    assert.deepEqual(Object.keys(JSON.parse(await readFile(wsFileA, 'utf8'))[MCP_SERVERS_KEY]), ['alpha'])
    assert.equal(await exists(workspaceConfigPath(wsB)), false)
    payload = await manager.list(wsA)
    const alpha = payload.groups.flatMap((g) => g.servers).find((row) => row.name === 'alpha')
    assert.equal(alpha.globalEnabled, false)
    assert.equal(alpha.workspaceEnabled, true)
    assert.equal(alpha.effectiveEnabled, true)

    // Editing the repository syncs the workspace file entry that already exists.
    await manager.save({ name: 'alpha', description: 'Alpha 2', definition: HTTP_OAUTH })
    const wsAfterEdit = parseConfigText(await readFile(wsFileA, 'utf8'))
    assert.deepEqual(wsAfterEdit.servers.alpha, normalizeDefinition(HTTP_OAUTH))

    // Global enable writes all repository servers; every workspace sees all of them.
    assert.deepEqual(await manager.setGlobal(true), { enabled: true, servers: 2 })
    assert.equal(await exists(globalConfigPath(path.join(root, 'state'))), true)
    assert.equal(manager.globalEnabled(), true)
    assert.equal(manager.isVisible(wsA, 'beta'), true)
    assert.equal(manager.isVisible(wsB, 'beta'), true)
    payload = await manager.list(wsB)
    assert.equal(payload.stats.enabled, 2)
    assert.equal(payload.groups.flatMap((g) => g.servers).every((row) => row.globalEnabled && row.effectiveEnabled), true)

    // Adding a repository server while globally enabled injects it into the global file.
    await manager.save({ name: 'gamma', description: 'Gamma', definition: STDIO })
    const globalDoc = JSON.parse(await readFile(globalConfigPath(path.join(root, 'state')), 'utf8'))
    assert.deepEqual(Object.keys(globalDoc[MCP_SERVERS_KEY]).sort(), ['alpha', 'beta', 'gamma'])

    // Renaming moves the workspace entry to the new name.
    await manager.setWorkspace(wsB, 'beta', true)
    await manager.save({ original: 'beta', name: 'beta2', description: 'Beta 2', definition: HTTP_TOKEN })
    assert.deepEqual(Object.keys(parseConfigText(await readFile(workspaceConfigPath(wsB), 'utf8')).servers), ['beta2'])

    // Global disable deletes the file; workspace entries keep working independently.
    assert.deepEqual(await manager.setGlobal(false), { enabled: false, servers: 0 })
    assert.equal(await exists(globalConfigPath(path.join(root, 'state'))), false)
    assert.equal(manager.isVisible(wsA, 'alpha'), true) // workspace A still lists alpha
    assert.equal(manager.isVisible(wsA, 'beta2'), false)
    assert.equal(manager.isVisible(wsB, 'beta2'), true)

    // Deleting a repository server removes it from every workspace file.
    await manager.remove('beta2')
    assert.equal(await exists(workspaceConfigPath(wsB)), false)
    assert.equal(manager.isVisible(wsB, 'beta2'), false)

    // Clearing a workspace deletes its config file.
    assert.deepEqual(await manager.clearWorkspace(wsA), { workspace: wsA, deleted: true })
    assert.equal(await exists(wsFileA), false)
    assert.equal(manager.isVisible(wsA, 'alpha'), false)

    // Workspace-only manual entry is listed and visible only in that workspace.
    await mkdir(path.dirname(workspaceConfigPath(wsB)), { recursive: true })
    await writeFile(workspaceConfigPath(wsB), JSON.stringify({
      mcpServers: { manual: entryFromDefinition('manual', normalizeDefinition(STDIO)) },
    }), 'utf8')
    await manager.reconcile()
    payload = await manager.list(wsB)
    const manual = payload.groups.flatMap((g) => g.servers).find((row) => row.name === 'manual')
    assert.equal(manual.source, 'workspace')
    assert.equal(manual.effectiveEnabled, true)
    assert.equal(manager.isVisible(wsB, 'manual'), true)
    assert.equal(manager.isVisible(wsA, 'manual'), false)

    // Config diagnostics expose repository + parsed files.
    const config = await manager.config(wsB)
    assert.equal(config.workspaceFile, workspaceConfigPath(wsB))
    assert.equal(config.workspaceConfig.servers.manual.command, 'npx')
    assert.equal(config.repository.some((record) => record.name === 'alpha'), true)

    assert.ok(runtime.calls.reconcile > 0)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('runtime mounts the enabled union through the low-level client host and probes without mounting', async () => {
  const root = await tempDir()
  try {
    const wsA = path.join(root, 'ws-a')
    const mounted = new Map()
    const disposed = []
    let mountedConfig
    const clientHost = {
      validate(input) { mountedConfig = input; return input },
      mount(config) {
        const name = config.serverName
        mounted.set(name, config)
        return {
          ready: Promise.resolve({
            current: () => ({ state: 'connected', toolCount: 2 }),
            onChange() {},
          }),
          dispose: async () => { disposed.push(name) },
        }
      },
      async probe() {
        return { ok: true, toolNames: ['tool-a', 'tool-b'], truncated: false, serverInfo: { name: 'demo', version: '1' }, durationMs: 3 }
      },
    }
    const runtime = createMcpRuntime({
      clientHost,
      tools: { getAll: () => [] },
      definitions: () => [{ name: 'alpha', definition: normalizeDefinition(STDIO) }],
      warn: () => {},
    })
    assert.equal(runtime.available(), true)
    await runtime.reconcile()
    assert.equal(mounted.has('alpha'), true)
    assert.equal(mountedConfig.serverName, 'alpha')
    assert.equal(mountedConfig.expandTemplates, true)
    assert.equal(mountedConfig.failOnStartupError, false)
    assert.equal(mountedConfig.type, undefined)
    assert.equal(runtime.info('alpha').state, 'connected')
    assert.equal(runtime.info('alpha').toolCount, 2)

    const probe = await runtime.probe('alpha', normalizeDefinition(STDIO))
    assert.equal(probe.ok, true)
    assert.deepEqual(probe.toolNames, ['tool-a', 'tool-b'])

    await runtime.restart('alpha')
    assert.deepEqual(disposed, ['alpha'])

    runtime.dispose()
    assert.equal(runtime.info('alpha').state, 'disabled')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('routes expose the own-file CRUD and reject non-loopback or invalid requests', async () => {
  const root = await tempDir()
  try {
    const ws = path.join(root, 'ws')
    const { manager } = await makeManager(root, { roots: [ws] })
    await manager.save({ name: 'alpha', description: 'Alpha', definition: STDIO })
    const routes = createMcpRoutes({
      manager,
      ready: Promise.resolve(),
      defaultWorkspace: () => ws,
      enabled: () => true,
      warn: () => {},
    })
    assert.deepEqual(
      routes.map((route) => route.path).sort(),
      [
        ROUTES.mcpClearWorkspace,
        ROUTES.mcpConfig,
        ROUTES.mcpDelete,
        ROUTES.mcpList,
        ROUTES.mcpProbe,
        ROUTES.mcpReconnect,
        ROUTES.mcpSave,
        ROUTES.mcpSetGlobal,
        ROUTES.mcpSetWorkspace,
      ].sort(),
    )

    const call = async (routePath, { method = 'GET', body, remote = '127.0.0.1' } = {}) => {
      const pathname = routePath.split('?')[0]
      const route = routes.find((entry) => entry.path === pathname)
      assert.ok(route, `route ${pathname} exists`)
      const payload = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
      const request = Object.assign(Readable.from(payload), {
        method,
        url: routePath,
        headers: { host: '127.0.0.1:9617', 'content-type': 'application/json' },
        socket: { remoteAddress: remote },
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

    const forbidden = await call(ROUTES.mcpList, { remote: '10.0.0.8' })
    assert.equal(forbidden.status, 403)

    const list = await call(`${ROUTES.mcpList}?workspace=${encodeURIComponent(ws)}`)
    assert.equal(list.status, 200)
    assert.equal(list.body.groups[0].servers[0].name, 'alpha')
    assert.equal(list.body.globalEnabled, false)
    assert.equal(list.body.profile.workspaceFile, workspaceConfigPath(ws))

    const save = await call(ROUTES.mcpSave, {
      method: 'POST',
      body: { name: 'beta', description: 'Beta', definition: HTTP_TOKEN },
    })
    assert.equal(save.status, 200)
    assert.equal(save.body.name, 'beta')

    const badName = await call(ROUTES.mcpSave, {
      method: 'POST',
      body: { name: 'bad name', description: '', definition: STDIO },
    })
    assert.equal(badName.status, 400)
    const badDef = await call(ROUTES.mcpSave, {
      method: 'POST',
      body: { name: 'gamma', description: '', definition: { transport: 'stdio', command: '' } },
    })
    assert.equal(badDef.status, 400)

    const globalOn = await call(ROUTES.mcpSetGlobal, { method: 'POST', body: { enabled: true } })
    assert.equal(globalOn.status, 200)
    assert.equal(globalOn.body.globalEnabled, true)
    assert.equal(JSON.parse(await readFile(globalConfigPath(path.join(root, 'state')), 'utf8')).mcpServers.alpha.command, 'npx')

    const globalOff = await call(ROUTES.mcpSetGlobal, { method: 'POST', body: { enabled: false } })
    assert.equal(globalOff.status, 200)
    assert.equal(await exists(globalConfigPath(path.join(root, 'state'))), false)

    const wsOn = await call(ROUTES.mcpSetWorkspace, {
      method: 'POST',
      body: { workspace: ws, name: 'alpha', enabled: true },
    })
    assert.equal(wsOn.status, 200)
    assert.equal(wsOn.body.fileExists, true)
    assert.equal(wsOn.body.entries, 1)

    const config = await call(`${ROUTES.mcpConfig}?workspace=${encodeURIComponent(ws)}`)
    assert.equal(config.status, 200)
    assert.equal(config.body.workspaceConfig.servers.alpha.command, 'npx')
    assert.ok(config.body.globalFile.endsWith(MCP_GLOBAL_FILE_NAME))
    assert.ok(config.body.repoFile.endsWith(MCP_REPO_FILE_NAME))

    const probe = await call(ROUTES.mcpProbe, {
      method: 'POST',
      body: { name: 'alpha', definition: STDIO },
    })
    assert.equal(probe.status, 200)
    assert.equal(probe.body.ok, true)

    const wsOff = await call(ROUTES.mcpSetWorkspace, {
      method: 'POST',
      body: { workspace: ws, name: 'alpha', enabled: false },
    })
    assert.equal(wsOff.status, 200)
    assert.equal(wsOff.body.fileExists, false)

    await call(ROUTES.mcpSetWorkspace, { method: 'POST', body: { workspace: ws, name: 'alpha', enabled: true } })
    const cleared = await call(ROUTES.mcpClearWorkspace, { method: 'POST', body: { workspace: ws } })
    assert.equal(cleared.status, 200)
    assert.equal(cleared.body.deleted, true)

    const deleted = await call(ROUTES.mcpDelete, { method: 'POST', body: { name: 'beta' } })
    assert.equal(deleted.status, 200)
    assert.equal(deleted.body.ok, true)
    const missing = await call(ROUTES.mcpDelete, { method: 'POST', body: { name: 'beta' } })
    assert.equal(missing.status, 404)

    const disabledRoutes = createMcpRoutes({
      manager,
      ready: Promise.resolve(),
      defaultWorkspace: () => ws,
      enabled: () => false,
      warn: () => {},
    })
    const disabledRoute = disabledRoutes.find((entry) => entry.path === ROUTES.mcpList)
    const request = Object.assign(Readable.from([]), {
      method: 'GET', url: ROUTES.mcpList,
      headers: { host: '127.0.0.1:9617' }, socket: { remoteAddress: '127.0.0.1' },
    })
    const response = { status: 0, payload: '', writeHead(status) { this.status = status }, end(text) { this.payload = text ?? '' } }
    await disabledRoute.handler(request, response)
    assert.equal(response.status, 403)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('server-name grammar and tool ownership helpers remain independent of official services', () => {
  assert.equal(isMcpName('codegraph'), true)
  assert.equal(isMcpName('bad name'), false)
  assert.equal(mcpServerOfTool('mcp__foo__bar__t', ['foo', 'foo__bar']), 'foo__bar')
  assert.equal(mcpServerOfTool('other', ['foo']), null)
})
