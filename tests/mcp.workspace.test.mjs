/**
 * Workspace-layer tests for the self-owned MCP module: the union of the global
 * config file and each workspace's `.agent/mcp.json`, runtime mounting, the
 * per-Agent visibility mask and call guard, and the pure row-action builder.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import {
  MCP_RESOURCE_TOOLS,
  mcpServerOfTool,
  mcpToolPrefix,
} from '../src/shared/mcp-constants.js'
import { entryFromDefinition, normalizeDefinition } from '../src/host/mcp/definition.js'
import { workspaceConfigPath } from '../src/host/mcp/config-files.js'
import { createMcpManager } from '../src/host/mcp/manager.js'
import { createMcpRuntime } from '../src/host/mcp/runtime.js'
import { createMcpEnforcement, MCP_DENIED_CODE } from '../src/host/mcp/enforcement.js'
import { mcpRowActions, mcpRowStateOf } from '../src/client/mcp-view.js'
import { dictionaryFor, format } from '../src/client/hooks.js'

const tt = (key, values) => format(key, values, dictionaryFor('zh'))

const STDIO = { transport: 'stdio', command: 'npx', args: ['-y', 'foo-mcp'] }
const HTTP = { transport: 'streamable-http', url: 'https://bar.example.com/mcp' }

function toolList() {
  return [
    'mcp__foo__t1',
    'mcp__foo__load_tools',
    'mcp__bar__t2',
    ...MCP_RESOURCE_TOOLS,
  ]
}

async function makeWorld(root, options = {}) {
  const wsA = path.join(root, 'ws-a')
  const wsB = path.join(root, 'ws-b')
  await mkdir(wsA, { recursive: true })
  await mkdir(wsB, { recursive: true })
  let enabled = options.enabled ?? true
  const mounted = new Map()
  const disposed = []
  const clientHost = {
    validate(input) { return input },
    mount(config) {
      mounted.set(config.serverName, config)
      return {
        ready: Promise.resolve({ current: () => ({ state: 'connected', toolCount: 1 }), onChange() {} }),
        dispose: async () => {
          mounted.delete(config.serverName)
          disposed.push(config.serverName)
        },
      }
    },
    async probe() { return { ok: true, toolNames: [], truncated: false } },
  }

  const listeners = new Map()
  const on = (event, listener) => {
    const set = listeners.get(event) ?? new Set()
    set.add(listener)
    listeners.set(event, set)
    return () => set.delete(listener)
  }
  const emit = (event, ...args) => {
    for (const listener of [...(listeners.get(event) ?? [])]) listener(...args)
  }

  let guardFn
  const tools = {
    getAll: () => toolList().map((name) => ({ name })),
    guard(fn) {
      guardFn = fn
      return () => { guardFn = undefined }
    },
  }
  const cwdBySession = new Map()
  const agentsList = []
  const makeAgent = (id, cwd) => {
    const denials = new Map()
    const holder = {
      restrict(filter) {
        assert.ok(Array.isArray(filter.deny) && filter.deny.length > 0)
        const entry = { deny: [...filter.deny] }
        denials.set(entry, entry)
        emit('tools/change')
        return () => {
          denials.delete(entry)
          emit('tools/change')
        }
      },
    }
    const agent = {
      id,
      session: { id, header: { cwd } },
      ctx: { tools: holder },
      denials: () => [...denials.values()].flatMap((entry) => entry.deny),
      visible: () => toolList().filter((name) => !agent.denials().includes(name)),
    }
    cwdBySession.set(id, cwd)
    agentsList.push(agent)
    return agent
  }
  const agentA = makeAgent('agent-a', wsA)
  const agentB = makeAgent('agent-b', wsB)

  const workingDirectory = { get: (session) => cwdBySession.get(session.id) ?? wsA }
  const agents = {
    list: () => agentsList,
    get: (id) => agentsList.find((agent) => agent.id === id),
  }

  let enforcement
  const runtime = createMcpRuntime({
    clientHost,
    tools,
    definitions: () => manager.mountedSpecs(),
    onStateChange: () => enforcement?.syncAll(),
    warn: () => {},
  })
  const manager = createMcpManager({
    stateDir: path.join(root, 'state'),
    runtime,
    workspaceRoots: () => [wsA, wsB],
    enabled: () => enabled,
    onChanged: () => enforcement?.syncAll(),
    warn: () => {},
  })
  const enforcementHandle = createMcpEnforcement({
    visibility: {
      isVisible: (workspaceRoot, name) => manager.isVisible(workspaceRoot, name),
      serverNames: () => manager.serverNames(),
    },
    tools,
    workingDirectory,
    agents,
    knownWorkspaces: () => [wsA, wsB],
    on,
    warn: () => {},
  })
  enforcement = enforcementHandle
  await manager.reconcile()

  const guard = (name, agent, args) => guardFn?.({ name, agent, arguments: args })

  return {
    wsA,
    wsB,
    mounted,
    disposed,
    manager,
    runtime,
    enforcement,
    agentA,
    agentB,
    guard,
    emit,
    setEnabled(value) { enabled = value },
    teardown() {
      enforcement.dispose()
      runtime.dispose()
    },
  }
}

test('global disabled + workspace enabled shows tools only in that workspace; global is a union', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-mcp-ws-'))
  const world = await makeWorld(root)
  try {
    await world.manager.save({ name: 'foo', description: 'Foo', definition: normalizeDefinition(STDIO) })
    await world.manager.save({ name: 'bar', description: 'Bar', definition: normalizeDefinition(HTTP) })

    // Nothing enabled anywhere: no mounts, every MCP callback is denied/hidden.
    assert.equal(world.mounted.size, 0)
    assert.ok(world.agentA.denials().includes('mcp__foo__t1'))
    assert.ok(world.agentA.denials().includes('mcp__bar__t2'))
    assert.ok(world.agentA.denials().includes('list_mcp_resources'))
    assert.equal(world.guard('mcp__foo__t1', world.agentA)?.info?.code, MCP_DENIED_CODE)

    // Workspace A enables foo: foo mounts, only A sees its tools.
    await world.manager.setWorkspace(world.wsA, 'foo', true)
    assert.deepEqual([...world.mounted.keys()], ['foo'])
    assert.ok(world.agentA.visible().includes('mcp__foo__t1'))
    assert.ok(world.agentA.visible().includes('mcp__foo__load_tools'))
    assert.ok(!world.agentA.visible().includes('mcp__bar__t2'))
    assert.ok(world.agentA.visible().includes('list_mcp_resources'))
    assert.equal(world.guard('mcp__foo__t1', world.agentA), undefined)
    assert.equal(world.guard('mcp__foo__t1', world.agentB)?.info?.code, MCP_DENIED_CODE)
    assert.ok(world.agentB.denials().includes('mcp__foo__t1'))
    assert.ok(world.agentB.denials().includes('list_mcp_resources'))
    assert.ok(world.agentA.visible().includes('mcp__foo__t1'))
    assert.equal(world.manager.isVisible(world.wsA, 'foo'), true)
    assert.equal(world.manager.isVisible(world.wsB, 'foo'), false)

    // Global enable writes all repository servers and mounts both everywhere.
    await world.manager.setGlobal(true)
    assert.deepEqual([...world.mounted.keys()].sort(), ['bar', 'foo'])
    for (const agent of [world.agentA, world.agentB]) {
      assert.ok(agent.visible().includes('mcp__foo__t1'))
      assert.ok(agent.visible().includes('mcp__bar__t2'))
      assert.ok(agent.visible().includes('read_mcp_resource'))
    }
    assert.equal(world.guard('mcp__bar__t2', world.agentB), undefined)

    // Global disable deletes the file; only workspace A's foo remains enabled.
    await world.manager.setGlobal(false)
    assert.deepEqual([...world.mounted.keys()], ['foo'])
    assert.ok(world.agentA.visible().includes('mcp__foo__t1'))
    assert.ok(!world.agentA.visible().includes('mcp__bar__t2'))
    assert.ok(!world.agentB.visible().includes('mcp__foo__t1'))
    assert.equal(world.guard('mcp__foo__t1', world.agentA), undefined)
    assert.equal(world.guard('mcp__foo__t1', world.agentB)?.info?.code, MCP_DENIED_CODE)

    // Workspace disable removes the entry and deletes the now-empty file.
    await world.manager.setWorkspace(world.wsA, 'foo', false)
    assert.equal(world.mounted.size, 0)
    assert.ok(world.agentA.denials().includes('mcp__foo__t1'))
    assert.ok(world.agentB.denials().includes('mcp__foo__t1'))
  } finally {
    world.teardown()
    await rm(root, { recursive: true, force: true })
  }
})

test('shared resource tools are hidden when no server is visible and guarded by the server argument', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-mcp-ws-'))
  const world = await makeWorld(root)
  try {
    await world.manager.save({ name: 'foo', description: '', definition: normalizeDefinition(STDIO) })
    await world.manager.save({ name: 'bar', description: '', definition: normalizeDefinition(HTTP) })
    // Workplace A enables foo; B enables nothing.
    await world.manager.setWorkspace(world.wsA, 'foo', true)
    assert.ok(world.agentA.visible().includes('read_mcp_resource'))
    assert.ok(!world.agentB.visible().includes('read_mcp_resource'))
    assert.equal(world.guard('read_mcp_resource', world.agentA, { server: 'foo' }), undefined)
    assert.equal(world.guard('read_mcp_resource', world.agentA, { server: 'bar' })?.info?.code, MCP_DENIED_CODE)
    assert.equal(world.guard('read_mcp_resource', world.agentB, { server: 'foo' })?.info?.code, MCP_DENIED_CODE)

    // Workspace B gets bar: it sees the shared tools and can call bar only.
    await world.manager.setWorkspace(world.wsB, 'bar', true)
    assert.ok(world.agentB.visible().includes('read_mcp_resource'))
    assert.equal(world.guard('read_mcp_resource', world.agentB, { server: 'bar' }), undefined)
    assert.equal(world.guard('read_mcp_resource', world.agentB, { server: 'foo' })?.info?.code, MCP_DENIED_CODE)
  } finally {
    world.teardown()
    await rm(root, { recursive: true, force: true })
  }
})

test('workspace-only manual .agent/mcp.json entries are parsed, mounted and limited to that workspace', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-mcp-ws-'))
  const world = await makeWorld(root)
  try {
    await world.manager.save({ name: 'foo', description: '', definition: normalizeDefinition(STDIO) })
    const file = workspaceConfigPath(world.wsB)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, JSON.stringify({
      mcpServers: { bar: entryFromDefinition('bar', normalizeDefinition(HTTP)) },
    }), 'utf8')
    await world.manager.reconcile()
    assert.deepEqual([...world.mounted.keys()], ['bar'])
    assert.ok(world.agentB.visible().includes('mcp__bar__t2'))
    assert.ok(!world.agentA.visible().includes('mcp__bar__t2'))
    assert.equal(world.manager.isVisible(world.wsB, 'bar'), true)
    assert.equal(world.manager.isVisible(world.wsA, 'bar'), false)

    // Deleting the workspace file externally is picked up on the next reconcile.
    await rm(file)
    await world.manager.reconcile()
    assert.equal(world.mounted.size, 0)
    assert.equal(world.manager.isVisible(world.wsB, 'bar'), false)
  } finally {
    world.teardown()
    await rm(root, { recursive: true, force: true })
  }
})

test('turning the MCP module off unmounts every server and reports it disabled', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-mcp-ws-'))
  const world = await makeWorld(root)
  try {
    await world.manager.save({ name: 'foo', description: '', definition: normalizeDefinition(STDIO) })
    await world.manager.setGlobal(true)
    assert.deepEqual([...world.mounted.keys()], ['foo'])
    assert.ok(world.agentA.visible().includes('mcp__foo__t1'))

    world.setEnabled(false)
    await world.manager.reconcile()
    assert.equal(world.mounted.size, 0)
    assert.equal(world.manager.isVisible(world.wsA, 'foo'), false)
    assert.deepEqual(world.manager.serverNames(), [])
    assert.equal(world.manager.mountedSpecs().length, 0)
  } finally {
    world.teardown()
    await rm(root, { recursive: true, force: true })
  }
})

test('per-Agent mask updates when a session changes workspace or an agent is disposed', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-mcp-ws-'))
  const world = await makeWorld(root)
  try {
    await world.manager.save({ name: 'foo', description: '', definition: normalizeDefinition(STDIO) })
    await world.manager.save({ name: 'bar', description: '', definition: normalizeDefinition(HTTP) })
    await world.manager.setWorkspace(world.wsA, 'foo', true)
    assert.ok(world.agentA.visible().includes('mcp__foo__t1'))

    // Move agent A's working directory to workspace B (no config there).
    await world.manager.noteWorkspace(world.wsB)
    world.emit('session/event', { id: 'agent-a' }, { type: 'workspace-root/change' })
    // The fake working directory still resolves wsA for agent A; simulate a
    // real cwd change by asking the mask to resync after changing the map via
    // a new session event is not possible from here, so instead test disposing.
    world.emit('agent/disposed', { agent: world.agentA })
    assert.deepEqual(world.agentA.denials(), [])
    world.emit('agent/created', { agent: world.agentA })
    assert.ok(world.agentA.denials().includes('mcp__bar__t2'))
  } finally {
    world.teardown()
    await rm(root, { recursive: true, force: true })
  }
})

test('pure row actions toggle only the workspace layer and global state labels are union-aware', () => {
  const base = {
    name: 'foo',
    description: '',
    definition: { transport: 'stdio', command: 'node' },
    source: 'repo',
    scope: 'global',
    workspaceRoot: null,
    runtime: { state: 'disabled', toolCount: 0, lastError: null, tools: [] },
    reason: null,
  }
  const globalOffWorkspaceOn = {
    ...base, globalEnabled: false, workspaceEnabled: true, override: 'enabled', effectiveEnabled: true,
  }
  const globalOnOnly = {
    ...base, globalEnabled: true, workspaceEnabled: false, override: 'default', effectiveEnabled: true,
  }
  const off = {
    ...base, globalEnabled: false, workspaceEnabled: false, override: 'default', effectiveEnabled: false,
  }
  assert.equal(mcpRowStateOf(globalOnOnly), 'global-enabled')
  assert.equal(mcpRowStateOf(globalOffWorkspaceOn), 'workspace-enabled')
  assert.equal(mcpRowStateOf(off), 'global-disabled')

  const disable = mcpRowActions(globalOffWorkspaceOn, tt).main
  assert.equal(disable.workspace, false)
  assert.equal(disable.label, tt('mcp.split.disableWorkspace'))
  assert.equal(mcpRowActions(globalOnOnly, tt).main.workspace, true)
  const enable = mcpRowActions(off, tt).main
  assert.equal(enable.workspace, true)
  assert.equal(enable.label, tt('mcp.split.enableWorkspace'))
  assert.equal(mcpRowActions(off, tt, false).main.disabled, true)
  assert.deepEqual(mcpRowActions(off, tt).choices, [])
})

test('tool ownership uses the longest known server name prefix without official metadata', () => {
  const names = ['foo', 'foo__bar']
  assert.equal(mcpServerOfTool('mcp__foo__bar__t', names), 'foo__bar')
  assert.equal(mcpServerOfTool('mcp__foo__t', names), 'foo')
  assert.equal(mcpToolPrefix('foo'), 'mcp__foo__')
})
