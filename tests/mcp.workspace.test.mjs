/**
 * Workspace-layer tests for MCP servers: shared merge rules, the host
 * enforcement path (per-Agent visibility masks plus call guard), the override
 * routes, lifecycle tracking, and the pure client action builder.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import path from 'node:path'

import {
  MCP_RESOURCE_TOOLS,
  isMcpOverrideKey,
  isMcpServerName,
  mcpNameFromOverrideKey,
  mcpOverrideKey,
  mcpResourceServerArg,
  mcpServerOfTool,
  mcpToolPrefix,
} from '../src/shared/mcp-constants.js'
import { resolveMcpEnablement } from '../src/shared/mcp-enablement.js'
import { MCP_DENIED_CODE, createMcpEnforcement } from '../src/host/mcp/enforcement.js'
import { createMcpMountReconciler } from '../src/host/mcp/mount.js'
import { createMcpOverrideRoutes, readMcpOverrides, removeMcpServers } from '../src/host/mcp/overrides.js'
import { createMcpVisibility } from '../src/host/mcp/visibility.js'
import { createLifecycle } from '../src/host/lifecycle.js'
import { McpGlobalStore } from '../src/host/store/mcp-global-store.js'
import { OverrideStore, canonicalWorkspaceRootSync } from '../src/host/store/override-store.js'
import { SettingsStore } from '../src/host/store/settings-store.js'
import { ROUTES } from '../src/shared/constants.js'
import { mcpRowActions, mcpRowEnablement, mcpRowStateOf } from '../src/client/mcp-view.js'
import { dictionaryFor, format } from '../src/client/hooks.js'

const tt = (key, values) => format(key, values, dictionaryFor('zh'))

async function memoryStore() {
  const store = new OverrideStore({ filePath: null })
  await store.load()
  return store
}

function makeHarness(options = {}) {
  const store = options.store
  const globals = new McpGlobalStore({ filePath: null })
  const paused = new Set()
  const warned = []
  const listeners = new Map()
  const toolDefs = [...(options.tools ?? ['mcp__foo__t1', 'mcp__foo__load_tools', 'mcp__bar__t2'])]
  const servers = [...(options.servers ?? ['foo', 'bar'])]
  const officialStates = new Map(servers.map((name) => [name, !(options.officialDisabled ?? []).includes(name)]))
  const knownWorkspaces = new Set()
  const cwdBySession = new Map()
  const agentsList = []
  let guard
  let guardDisposeCount = 0

  const emit = (event, ...args) => {
    for (const listener of [...(listeners.get(event) ?? [])]) listener(...args)
  }
  const on = (event, listener) => {
    const set = listeners.get(event) ?? new Set()
    set.add(listener)
    listeners.set(event, set)
    return () => set.delete(listener)
  }
  const tools = {
    getAll: () => options.onlyRunCode === true ? [{ name: 'run_code' }] : toolDefs.map((name) => ({ name })),
    guard(fn) {
      guard = fn
      return () => {
        guard = undefined
        guardDisposeCount += 1
      }
    },
  }
  const workingDirectory = {
    get: (session) => cwdBySession.get(session.id) ?? options.defaultCwd ?? '/work/one',
  }
  const agentsService = {
    list: () => [...agentsList],
    get: (id) => agentsList.find((agent) => agent.session.id === id || agent.id === id),
  }
  const makeAgent = ({ id = 'agent-1', sessionId = id, cwd = '/work/one' } = {}) => {
    cwdBySession.set(sessionId, cwd)
    knownWorkspaces.add(cwd)
    const masks = new Map()
    const holder = {
      restrict(filter) {
        assert.ok(Array.isArray(filter.deny) && filter.deny.length > 0, 'restrict is called with a non-empty deny list')
        const entry = { deny: [...filter.deny] }
        masks.set(entry, entry)
        if (options.emitOnRestrict === true) emit('tools/change')
        return () => {
          masks.delete(entry)
          if (options.emitOnRestrict === true) emit('tools/change')
        }
      },
    }
    const agent = {
      id: sessionId,
      session: { id: sessionId, header: { cwd } },
      ctx: { tools: holder },
    }
    agent.denials = () => [...masks.values()].map((entry) => [...entry.deny])
    agent.visible = () => toolDefs.filter((name) => ![...masks.values()].some((entry) => entry.deny.includes(name)))
    agentsList.push(agent)
    return agent
  }

  const agents = (options.agents ?? []).map((spec) => makeAgent(spec))
  const visibility = createMcpVisibility({
    overrides: store,
    globals,
    paused: (root) => paused.has(canonicalWorkspaceRootSync(root)),
    officialEnabled: (name) => officialStates.get(name),
    serverNames: () => servers,
    knownWorkspaces: () => [...knownWorkspaces],
  })
  const enforcement = createMcpEnforcement({
    store,
    visibility,
    tools,
    workingDirectory,
    agents: agentsService,
    ...(options.workspaceRegistry === undefined ? {} : { workspaceRegistry: options.workspaceRegistry }),
    on,
    warn: (message) => warned.push(String(message)),
  })

  return {
    store,
    globals,
    visibility,
    enforcement,
    agents,
    agent: agents[0],
    makeAgent,
    emit,
    warned,
    addTools(...names) {
      toolDefs.push(...names)
    },
    removeTool(name) {
      const index = toolDefs.indexOf(name)
      if (index >= 0) toolDefs.splice(index, 1)
    },
    setCwd(sessionId, cwd) {
      cwdBySession.set(sessionId, cwd)
    },
    pause(root) {
      paused.add(canonicalWorkspaceRootSync(root))
    },
    unpause(root) {
      paused.delete(canonicalWorkspaceRootSync(root))
    },
    async setGlobal(name, enabled) {
      await globals.set(name, enabled)
      enforcement.syncAll()
    },
    call(agent, name, args) {
      assert.equal(typeof guard, 'function', 'guard is registered')
      return guard({ name, agent, arguments: args })
    },
    get guard() {
      return guard
    },
    get guardDisposeCount() {
      return guardDisposeCount
    },
  }
}

/** Attach a per-agent query helper to a harness-created Agent. */
function denialsOf(harness, agent) {
  void harness
  return agent.denials()
}

// ------------------------------------------------------------- shared rules

test('MCP override keys, server names and tool ownership helpers agree', () => {
  assert.equal(mcpOverrideKey('foo'), 'mcp:foo')
  assert.equal(isMcpOverrideKey('mcp:foo'), true)
  assert.equal(isMcpOverrideKey('agent:foo'), false)
  assert.equal(mcpNameFromOverrideKey('mcp:foo'), 'foo')
  assert.equal(mcpNameFromOverrideKey('mcp:bad name'), null)
  assert.equal(mcpNameFromOverrideKey('mcp:'), null)
  assert.equal(isMcpServerName('foo-bar_1'), true)
  assert.equal(isMcpServerName('foo bar'), false)
  assert.equal(isMcpServerName(''), false)
  assert.equal(mcpToolPrefix('foo'), 'mcp__foo__')
  assert.equal(MCP_RESOURCE_TOOLS.size, 3)
  assert.equal(mcpResourceServerArg({ server: 'foo' }), 'foo')
  assert.equal(mcpResourceServerArg({}), null)
  assert.equal(mcpResourceServerArg(null), null)

  // Server names may contain underscores; ownership resolves to the longest
  // matching server name.
  assert.equal(mcpServerOfTool('mcp__foo__bar__x', ['foo', 'foo__bar']), 'foo__bar')
  assert.equal(mcpServerOfTool('mcp__foo__t', ['foo', 'foo__bar']), 'foo')
  assert.equal(mcpServerOfTool('not_mcp', ['foo']), null)
})

test('MCP two-layer merge restores the four-cell matrix', () => {
  assert.deepEqual(resolveMcpEnablement({ globalEnabled: true, override: 'default' }), {
    override: 'default',
    effectiveEnabled: true,
  })
  assert.deepEqual(resolveMcpEnablement({ globalEnabled: true, override: 'enabled' }), {
    override: 'enabled',
    effectiveEnabled: true,
  })
  assert.deepEqual(resolveMcpEnablement({ globalEnabled: true, override: 'disabled' }), {
    override: 'disabled',
    effectiveEnabled: false,
  })
  assert.deepEqual(resolveMcpEnablement({ globalEnabled: false, override: 'default' }), {
    override: 'default',
    effectiveEnabled: false,
  })
  assert.deepEqual(resolveMcpEnablement({ globalEnabled: false, override: 'disabled' }), {
    override: 'disabled',
    effectiveEnabled: false,
  })
  // A workspace enable shows a globally disabled server in that workspace only.
  assert.deepEqual(resolveMcpEnablement({ globalEnabled: false, override: 'enabled' }), {
    override: 'enabled',
    effectiveEnabled: true,
  })
})

// --------------------------------------------------------- host enforcement

test('a workspace-disabled MCP server is hidden and denied only in that workspace', async () => {
  const store = await memoryStore()
  await store.set('/work/one', mcpOverrideKey('foo'), 'disabled')
  const harness = makeHarness({
    store,
    agents: [
      { id: 'a1', cwd: '/work/one' },
      { id: 'a2', cwd: '/work/two' },
    ],
  })
  const [a1, a2] = harness.agents

  assert.deepEqual(denialsOf(harness, a1), [['mcp__foo__load_tools', 'mcp__foo__t1']])
  assert.deepEqual(denialsOf(harness, a2), [])
  assert.deepEqual(a1.visible(), ['mcp__bar__t2'])
  assert.deepEqual(a2.visible(), ['mcp__foo__t1', 'mcp__foo__load_tools', 'mcp__bar__t2'])

  const denied = harness.call(a1, 'mcp__foo__t1')
  assert.equal(denied?.info?.code, MCP_DENIED_CODE)
  assert.match(denied?.reason ?? '', /not visible in this workspace/)
  assert.equal(harness.call(a1, 'mcp__bar__t2'), undefined)
  assert.equal(harness.call(a2, 'mcp__foo__t1'), undefined)
  assert.deepEqual(harness.warned, [])
  harness.enforcement.dispose()
})

test('a new Agent receives its visibility mask on agent/created', async () => {
  const store = await memoryStore()
  await store.set('/work/one', mcpOverrideKey('foo'), 'disabled')
  const harness = makeHarness({ store })
  const agent = harness.makeAgent({ id: 'late', cwd: '/work/one' })
  harness.emit('agent/created', { agent })
  assert.deepEqual(denialsOf(harness, agent), [['mcp__foo__load_tools', 'mcp__foo__t1']])
  assert.ok(harness.call(agent, 'mcp__foo__t1'))
  harness.enforcement.dispose()
})

test('tool ownership uses the longest matching server name', async () => {
  const store = await memoryStore()
  await store.set('/work/one', mcpOverrideKey('foo'), 'disabled')
  const harness = makeHarness({
    store,
    servers: ['foo', 'foo__bar'],
    tools: ['mcp__foo__t1', 'mcp__foo__bar__x'],
    agents: [{ id: 'a', cwd: '/work/one' }],
  })
  const [agent] = harness.agents
  assert.deepEqual(denialsOf(harness, agent), [['mcp__foo__t1']])
  assert.ok(harness.call(agent, 'mcp__foo__t1'))
  assert.equal(harness.call(agent, 'mcp__foo__bar__x'), undefined)
  harness.enforcement.dispose()
})

test('shared MCP resource calls naming a disabled server are denied', async () => {
  const store = await memoryStore()
  await store.set('/work/one', mcpOverrideKey('foo'), 'disabled')
  const harness = makeHarness({ store, agents: [{ id: 'a', cwd: '/work/one' }] })
  const agent = harness.agents[0]

  assert.ok(harness.call(agent, 'read_mcp_resource', { server: 'foo', uri: 'file://x' }))
  assert.equal(harness.call(agent, 'read_mcp_resource', { server: 'bar', uri: 'file://x' }), undefined)
  assert.ok(harness.call(agent, 'list_mcp_resources', { server: 'foo' }))
  assert.ok(harness.call(agent, 'list_mcp_resource_templates', { server: 'foo' }))
  assert.equal(harness.call(agent, 'read_mcp_resource', { uri: 'file://x' }), undefined)
  harness.enforcement.dispose()
})

test('tools/change refreshes masks without recursing and picks up new tools', async () => {
  const store = await memoryStore()
  await store.set('/work/one', mcpOverrideKey('foo'), 'disabled')
  const harness = makeHarness({
    store,
    emitOnRestrict: true,
    agents: [{ id: 'a', cwd: '/work/one' }],
  })
  const agent = harness.agents[0]
  assert.deepEqual(denialsOf(harness, agent), [['mcp__foo__load_tools', 'mcp__foo__t1']])

  harness.addTools('mcp__foo__t2')
  harness.emit('tools/change')
  assert.deepEqual(denialsOf(harness, agent), [['mcp__foo__load_tools', 'mcp__foo__t1', 'mcp__foo__t2']])

  harness.removeTool('mcp__foo__t1')
  harness.emit('tools/change')
  assert.deepEqual(denialsOf(harness, agent), [['mcp__foo__load_tools', 'mcp__foo__t2']])
  assert.deepEqual(harness.warned, [])
  harness.enforcement.dispose()
})

test('a Session moving workspace updates visibility and the guard', async () => {
  const store = await memoryStore()
  await store.set('/work/one', mcpOverrideKey('foo'), 'disabled')
  const harness = makeHarness({ store, agents: [{ id: 'a', cwd: '/work/one' }] })
  const agent = harness.agents[0]
  assert.equal(denialsOf(harness, agent).length, 1)
  assert.ok(harness.call(agent, 'mcp__foo__t1'))

  harness.setCwd('a', '/work/two')
  harness.emit('session/event', agent.session, { type: 'workspace-root/change', cwd: '/work/two' })
  assert.deepEqual(denialsOf(harness, agent), [])
  assert.equal(harness.call(agent, 'mcp__foo__t1'), undefined)

  harness.setCwd('a', '/work/one')
  harness.emit('session/event', agent.session, { type: 'workspace-root/change', cwd: '/work/one' })
  assert.deepEqual(denialsOf(harness, agent), [['mcp__foo__load_tools', 'mcp__foo__t1']])
  assert.ok(harness.call(agent, 'mcp__foo__t1'))
  harness.enforcement.dispose()
})

test('paused workspace overrides do not hide or deny until restored', async () => {
  const store = await memoryStore()
  await store.set('/work/one', mcpOverrideKey('foo'), 'disabled')
  const harness = makeHarness({ store, agents: [{ id: 'a', cwd: '/work/one' }] })
  const agent = harness.agents[0]
  assert.equal(denialsOf(harness, agent).length, 1)

  harness.pause('/work/one')
  harness.emit('domain/changed', { domain: 'workspace' })
  assert.deepEqual(denialsOf(harness, agent), [])
  assert.equal(harness.call(agent, 'mcp__foo__t1'), undefined)

  harness.unpause('/work/one')
  harness.enforcement.syncAll()
  assert.deepEqual(denialsOf(harness, agent), [['mcp__foo__load_tools', 'mcp__foo__t1']])
  assert.ok(harness.call(agent, 'mcp__foo__t1'))
  harness.enforcement.dispose()
})

test('a globally disabled server with no workspace override is hidden and denied everywhere', async () => {
  const store = await memoryStore()
  const harness = makeHarness({
    store,
    officialDisabled: ['foo'],
    agents: [
      { id: 'a1', cwd: '/work/one' },
      { id: 'a2', cwd: '/work/two' },
    ],
  })
  const [a1, a2] = harness.agents
  assert.deepEqual(denialsOf(harness, a1), [['mcp__foo__load_tools', 'mcp__foo__t1']])
  assert.deepEqual(denialsOf(harness, a2), [['mcp__foo__load_tools', 'mcp__foo__t1']])
  assert.ok(harness.call(a1, 'mcp__foo__t1'))
  assert.ok(harness.call(a2, 'mcp__foo__t1'))
  assert.equal(harness.call(a1, 'mcp__bar__t2'), undefined)
  harness.enforcement.dispose()
})

test('a globally disabled server enabled in one workspace is visible and callable only there', async () => {
  const store = await memoryStore()
  await store.set('/work/one', mcpOverrideKey('foo'), 'enabled')
  const harness = makeHarness({
    store,
    officialDisabled: ['foo'],
    agents: [
      { id: 'a1', cwd: '/work/one' },
      { id: 'a2', cwd: '/work/two' },
    ],
  })
  const [a1, a2] = harness.agents
  // W1 enables the server, so it is visible there; W2 has no override and the
  // logical global switch is still off, so it stays hidden there.
  assert.deepEqual(denialsOf(harness, a1), [])
  assert.deepEqual(denialsOf(harness, a2), [['mcp__foo__load_tools', 'mcp__foo__t1']])
  assert.equal(harness.call(a1, 'mcp__foo__t1'), undefined)
  assert.ok(harness.call(a2, 'mcp__foo__t1'))
  assert.ok(harness.call(a2, 'read_mcp_resource', { server: 'foo', uri: 'file://x' }))
  assert.equal(harness.call(a1, 'read_mcp_resource', { server: 'foo', uri: 'file://x' }), undefined)
  const state = harness.visibility.states(['foo']).foo
  assert.equal(state.globalEnabled, false)
  assert.equal(state.mountDesired, true)
  assert.deepEqual(state.enabledWorkspaces.map((root) => path.resolve(root)), [path.resolve('/work/one')])
  assert.deepEqual(state.visibleWorkspaces.map((root) => path.resolve(root)), [path.resolve('/work/one')])
  harness.enforcement.dispose()
})

test('paused workspace ignores an enable override, so a globally disabled server stays hidden there', async () => {
  const store = await memoryStore()
  await store.set('/work/one', mcpOverrideKey('foo'), 'enabled')
  const harness = makeHarness({ store, officialDisabled: ['foo'], agents: [{ id: 'a', cwd: '/work/one' }] })
  const agent = harness.agents[0]
  assert.deepEqual(denialsOf(harness, agent), [])
  harness.pause('/work/one')
  harness.emit('domain/changed', { domain: 'workspace' })
  assert.deepEqual(denialsOf(harness, agent), [['mcp__foo__load_tools', 'mcp__foo__t1']])
  assert.ok(harness.call(agent, 'mcp__foo__t1'))
  // A paused workspace's enable override neither mounts the server nor makes it
  // visible anywhere.
  const state = harness.visibility.states(['foo']).foo
  assert.equal(state.mountDesired, false)
  assert.deepEqual(state.visibleWorkspaces, [])
  harness.unpause('/work/one')
  harness.enforcement.syncAll()
  assert.deepEqual(denialsOf(harness, agent), [])
  assert.equal(harness.call(agent, 'mcp__foo__t1'), undefined)
  harness.enforcement.dispose()
})

test('a workspace-disabled override only hides the server there while the global switch stays on', async () => {
  const store = await memoryStore()
  await store.set('/work/one', mcpOverrideKey('foo'), 'disabled')
  const harness = makeHarness({ store, agents: [{ id: 'a', cwd: '/work/one' }] })
  const agent = harness.agents[0]
  assert.deepEqual(denialsOf(harness, agent), [['mcp__foo__load_tools', 'mcp__foo__t1']])
  await harness.setGlobal('foo', false)
  assert.deepEqual(denialsOf(harness, agent), [['mcp__foo__load_tools', 'mcp__foo__t1']])
  await harness.setGlobal('foo', true)
  // Global on but this workspace disabled: stays hidden here.
  assert.deepEqual(denialsOf(harness, agent), [['mcp__foo__load_tools', 'mcp__foo__t1']])
  harness.enforcement.dispose()
})

test('agent disposal and plugin disposal lift masks and the guard', async () => {
  const store = await memoryStore()
  await store.set('/work/one', mcpOverrideKey('foo'), 'disabled')
  const harness = makeHarness({ store, agents: [{ id: 'a', cwd: '/work/one' }] })
  const agent = harness.agents[0]
  assert.equal(denialsOf(harness, agent).length, 1)

  harness.emit('agent/disposed', { agent })
  assert.deepEqual(denialsOf(harness, agent), [])

  harness.emit('tools/change')
  assert.equal(denialsOf(harness, agent).length, 1)
  harness.enforcement.dispose()
  assert.deepEqual(denialsOf(harness, agent), [])
  assert.equal(harness.guard, undefined)
  assert.equal(harness.guardDisposeCount, 1)
})

test('workspace membership takes precedence over a moved Session directory', async () => {
  const store = await memoryStore()
  await store.set('/work/root', mcpOverrideKey('foo'), 'disabled')
  const workspaceRegistry = {
    resolveBySession: (sessionId) => sessionId === 'a' ? { defaultEnvironmentId: 'env-1' } : undefined,
    environments: { mainDirectory: (id) => id === 'env-1' ? '/work/root' : '' },
  }
  const harness = makeHarness({
    store,
    agents: [{ id: 'a', cwd: '/work/root/packages/sub' }],
    workspaceRegistry,
  })
  const agent = harness.agents[0]
  assert.deepEqual(denialsOf(harness, agent), [['mcp__foo__load_tools', 'mcp__foo__t1']])
  assert.ok(harness.call(agent, 'mcp__foo__t1'))
  harness.enforcement.dispose()
})

test('a subagent working in a subdirectory inherits the nearest workspace override', async () => {
  const store = await memoryStore()
  await store.set('/work/root', mcpOverrideKey('foo'), 'disabled')
  const harness = makeHarness({
    store,
    agents: [{ id: 'child', cwd: '/work/root/packages/sub' }],
  })
  const agent = harness.agents[0]
  assert.deepEqual(denialsOf(harness, agent), [['mcp__foo__load_tools', 'mcp__foo__t1']])
  assert.ok(harness.call(agent, 'mcp__foo__t1'))
  harness.enforcement.dispose()
})

test('shared MCP resource tools are hidden when no known MCP server is visible in the workspace', async () => {
  const store = await memoryStore()
  const resourceTools = ['list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource']
  const harness = makeHarness({
    store,
    servers: ['foo'],
    officialDisabled: ['foo'],
    tools: ['mcp__foo__t1', ...resourceTools],
    agents: [{ id: 'a', cwd: '/work/one' }],
  })
  const agent = harness.agents[0]
  assert.deepEqual(denialsOf(harness, agent), [[...resourceTools, 'mcp__foo__t1'].sort()])
  assert.ok(harness.call(agent, 'read_mcp_resource', { server: 'foo', uri: 'file://x' }))

  // Once the server is visible here (global on), the shared resource tools stay.
  await harness.setGlobal('foo', true)
  assert.deepEqual(denialsOf(harness, agent), [])
  harness.enforcement.dispose()
})

test('a PTC-only tool registry reports degraded visibility while keeping the guard', async () => {
  const store = await memoryStore()
  const harness = makeHarness({
    store,
    onlyRunCode: true,
    servers: ['foo'],
    agents: [{ id: 'a', cwd: '/work/one' }],
  })
  const agent = harness.agents[0]
  assert.equal(harness.enforcement.visibilityDegraded(), true)
  assert.deepEqual(denialsOf(harness, agent), [])
  // Tools loaded into the agent's own scope are still rejected by the guard.
  await harness.setGlobal('foo', false)
  assert.ok(harness.call(agent, 'mcp__foo__t1'))
  harness.enforcement.dispose()
})

// ------------------------------------------------------------ override routes

function routeCaller(routes) {
  return async (routePath, body, method = 'GET', remoteAddress = '127.0.0.1') => {
    const route = routes.find((entry) => entry.path === routePath)
    assert.ok(route, `route ${routePath} is registered`)
    const url = new URL(`http://localhost${routePath}`)
    if (method === 'GET' && body !== undefined) {
      for (const [key, value] of Object.entries(body)) url.searchParams.set(key, String(value))
    }
    const request = Object.assign(
      Readable.from(body === undefined || method === 'GET' ? [] : [Buffer.from(JSON.stringify(body))]),
      {
        method,
        url: url.toString(),
        headers: {
          host: '127.0.0.1:9617',
          ...(method === 'GET' ? {} : { 'content-type': 'application/json' }),
        },
        socket: { remoteAddress },
      },
    )
    const response = {
      status: 0,
      payload: '',
      writeHead(status) { this.status = status },
      end(text) { this.payload = text ?? '' },
    }
    await route.handler(request, response)
    return { status: response.status, body: response.payload === '' ? undefined : JSON.parse(response.payload) }
  }
}

test('MCP override routes read, write, clear, validate, reject while paused and prune only mcp records', async () => {
  const ONE = path.resolve('/work/one')
  const TWO = path.resolve('/work/two')
  const store = await memoryStore()
  const globals = new McpGlobalStore({ filePath: null })
  await globals.load()
  const official = new Map([['foo', true], ['bar', true]])
  let paused = false
  let changed = 0
  const lifecycle = {
    run: async () => {},
    isPaused: () => paused,
    restorable: () => null,
  }
  const visibility = createMcpVisibility({
    overrides: store,
    globals,
    paused: () => paused,
    officialEnabled: (name) => official.get(name),
    serverNames: () => [...official.keys()],
    knownWorkspaces: () => [ONE, TWO],
  })
  const routes = createMcpOverrideRoutes({
    store,
    ready: Promise.resolve(),
    lifecycle,
    defaultWorkspace: () => ONE,
    enforcement: () => ({ available: true, reason: null }),
    visibility,
    onChanged: () => { changed += 1 },
    warn: () => {},
  })
  const call = routeCaller(routes)

  // Seed records from the other modules and the workspace bookkeeping shared
  // by the lifecycle.
  await store.set(ONE, 'alpha', 'disabled')
  await store.set(ONE, 'agent:reviewer', 'disabled')
  await store.set(TWO, mcpOverrideKey('bar'), 'disabled')
  await store.updateRoot(ONE, { registeredAt: 1, title: 'One' })

  let res = await call(ROUTES.mcpOverrides, { workspace: ONE })
  assert.equal(res.status, 200)
  assert.equal(res.body.workspace, ONE)
  assert.deepEqual(res.body.overrides, {})
  assert.deepEqual(res.body.enforcement, { available: true, reason: null })
  assert.equal(res.body.paused, false)
  assert.equal(res.body.restorable, null)
  assert.equal(res.body.states.foo.globalEnabled, true)
  assert.equal(res.body.states.foo.mountDesired, true)
  assert.deepEqual(res.body.states.foo.visibleWorkspaces, [ONE, TWO])

  res = await call(ROUTES.mcpOverrides, { name: 'foo', override: 'disabled', workspace: ONE }, 'POST')
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, { ok: true, name: 'foo', override: 'disabled', workspace: ONE })
  assert.equal(store.get(ONE, mcpOverrideKey('foo')), 'disabled')
  assert.equal(changed, 1)

  res = await call(ROUTES.mcpOverrides, { workspace: ONE })
  assert.deepEqual(res.body.overrides, { foo: 'disabled' })
  assert.deepEqual(readMcpOverrides(store, ONE), { foo: 'disabled' })

  // No workspace names the host default.
  res = await call(ROUTES.mcpOverrides, { name: 'foo', override: 'default' }, 'POST')
  assert.equal(res.status, 200)
  assert.equal(res.body.workspace, ONE)
  assert.equal(store.get(ONE, mcpOverrideKey('foo')), undefined)

  // A workspace enable is accepted; with the global switch on it stays visible
  // in every workspace without a disable override.
  res = await call(ROUTES.mcpOverrides, { name: 'foo', override: 'enabled', workspace: ONE }, 'POST')
  assert.equal(res.status, 200)
  assert.equal(res.body.override, 'enabled')
  res = await call(ROUTES.mcpOverrides, { workspace: ONE })
  assert.deepEqual(res.body.overrides, { foo: 'enabled' })
  assert.deepEqual(res.body.states.foo.enabledWorkspaces, [ONE])
  res = await call(ROUTES.mcpOverrides, { name: 'foo', override: 'default', workspace: ONE }, 'POST')
  assert.equal(res.status, 200)

  res = await call(ROUTES.mcpOverrides, { name: 'bad name', override: 'disabled' }, 'POST')
  assert.equal(res.status, 400)
  res = await call(ROUTES.mcpOverrides, { name: 'foo', override: 'bogus' }, 'POST')
  assert.equal(res.status, 400)

  paused = true
  res = await call(ROUTES.mcpOverrides, { name: 'foo', override: 'disabled' }, 'POST')
  assert.equal(res.status, 409)
  paused = false

  // Logical global switch: global disable hides a server with no enabled
  // workspace override and keeps the official row unmounted.
  res = await call(ROUTES.mcpGlobal, { name: 'bar', enabled: false }, 'POST')
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, { ok: true, name: 'bar', globalEnabled: false, mountDesired: false })
  assert.equal(globals.get('bar'), false)
  res = await call(ROUTES.mcpOverrides, { workspace: ONE })
  assert.equal(res.body.states.bar.globalEnabled, false)
  assert.equal(res.body.states.bar.mountDesired, false)
  assert.deepEqual(res.body.states.bar.visibleWorkspaces, [])
  // Workspace enable keeps a logically disabled server mounted for that workspace.
  res = await call(ROUTES.mcpOverrides, { name: 'bar', override: 'enabled', workspace: ONE }, 'POST')
  assert.equal(res.status, 200)
  res = await call(ROUTES.mcpOverrides, { workspace: ONE })
  assert.equal(res.body.states.bar.globalEnabled, false)
  assert.equal(res.body.states.bar.mountDesired, true)
  assert.deepEqual(res.body.states.bar.enabledWorkspaces, [ONE])
  assert.deepEqual(res.body.states.bar.visibleWorkspaces, [ONE])
  res = await call(ROUTES.mcpGlobal, { name: 'bar', enabled: true }, 'POST')
  assert.equal(res.status, 200)
  assert.equal(res.body.mountDesired, true)
  res = await call(ROUTES.mcpGlobal, { name: 'bar', enabled: 'yes' }, 'POST')
  assert.equal(res.status, 400)
  res = await call(ROUTES.mcpGlobal, { name: 'bar' }, 'GET')
  assert.equal(res.status, 405)
  // Keep bar disabled in TWO for the prune assertions and give foo a global record.
  await call(ROUTES.mcpGlobal, { name: 'foo', enabled: false }, 'POST')

  // Prune keeps the server named by keep and removes only mcp: records for the
  // others; other modules' records and root bookkeeping are untouched.
  await call(ROUTES.mcpOverrides, { name: 'foo', override: 'disabled', workspace: ONE }, 'POST')
  changed = 0
  res = await call(ROUTES.mcpOverridesPrune, { keep: ['bar'] }, 'POST')
  assert.equal(res.status, 200)
  assert.equal(res.body.removed, 1)
  assert.equal(store.get(ONE, mcpOverrideKey('foo')), undefined)
  assert.equal(globals.get('foo'), undefined, 'pruning the last override forgets the logical global state')
  assert.equal(store.get(TWO, mcpOverrideKey('bar')), 'disabled')
  assert.equal(store.get(ONE, 'alpha'), 'disabled')
  assert.equal(store.get(ONE, 'agent:reviewer'), 'disabled')
  assert.ok(store.rootOf(ONE), 'root bookkeeping survives pruning one module record')
  assert.equal(changed, 1)

  // A malformed mcp: key was not written by this module and is not guessed at.
  await store.set(ONE, 'mcp:bad name', 'disabled')
  res = await call(ROUTES.mcpOverridesPrune, { keep: [] }, 'POST')
  assert.equal(res.status, 200)
  assert.equal(res.body.removed, 2)
  assert.equal(store.get(ONE, 'mcp:bad name'), 'disabled')

  res = await call(ROUTES.mcpOverrides, { workspace: ONE }, 'GET', '10.0.0.1')
  assert.equal(res.status, 403)
})

test('adding the first MCP override makes that workspace tracked by the shared lifecycle', async () => {
  const DAY = 86_400_000
  const store = await memoryStore()
  await store.set('/work/one', mcpOverrideKey('foo'), 'disabled')
  const settings = new SettingsStore({ filePath: null })
  await settings.load()
  await settings.update({ retention: { enabled: true, days: 7 } })

  const state = { roots: ['/work/one'], cwds: [], now: 10 * DAY, id: 'w1' }
  const lifecycle = createLifecycle({
    store,
    settings,
    registry: () => state.roots.map((root) => ({ root, title: 'One', id: state.id })),
    sessionCwds: () => state.cwds,
    now: () => state.now,
    warn: () => {},
  })

  await lifecycle.run()
  assert.equal(store.rootOf('/work/one')?.registeredAt, 10 * DAY)

  state.roots = []
  await lifecycle.run()
  assert.equal(store.rootOf('/work/one')?.retiredAt, 10 * DAY)

  state.roots = ['/work/one']
  state.id = 'w2'
  await lifecycle.run()
  assert.equal(lifecycle.isPaused('/work/one'), true)
  assert.ok(lifecycle.restorable('/work/one'))
  assert.equal(store.get('/work/one', mcpOverrideKey('foo')), 'disabled')

  await lifecycle.decide('/work/one', true)
  assert.equal(lifecycle.isPaused('/work/one'), false)
  assert.equal(store.get('/work/one', mcpOverrideKey('foo')), 'disabled')

  state.roots = []
  state.now += 8 * DAY
  await lifecycle.run()
  state.now += 8 * DAY
  await lifecycle.run()
  assert.equal(store.rootOf('/work/one'), undefined)
  assert.equal(store.all().length, 0)
})

test('MCP override route marks orphan overrides and merges mount status only when rows are complete', async () => {
  const ONE = path.resolve('/work/one')
  const store = await memoryStore()
  await store.set(ONE, mcpOverrideKey('foo'), 'disabled')
  await store.set(ONE, mcpOverrideKey('ghost'), 'disabled')
  const globals = new McpGlobalStore({ filePath: null })
  await globals.load()
  const visibility = createMcpVisibility({
    overrides: store,
    globals,
    paused: () => false,
    officialEnabled: (name) => name === 'foo',
    serverNames: () => ['foo'],
    knownWorkspaces: () => [ONE],
  })
  let official = { names: ['foo'], complete: true }
  const routes = createMcpOverrideRoutes({
    store,
    ready: Promise.resolve(),
    lifecycle: { run: async () => {}, isPaused: () => false, restorable: () => null },
    defaultWorkspace: () => ONE,
    enforcement: () => ({ available: true, reason: null }),
    visibility,
    officialServerNames: () => official,
    mountStatus: (name) => name === 'foo'
      ? { mountPending: true, mountError: 'refused', mountNotice: 'official-toggle-reverted' }
      : undefined,
    warn: () => {},
  })
  const call = routeCaller(routes)
  let res = await call(ROUTES.mcpOverrides, { workspace: ONE })
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.orphans, ['ghost'])
  assert.equal(res.body.states.foo.mountPending, true)
  assert.equal(res.body.states.foo.mountError, 'refused')
  assert.equal(res.body.states.foo.mountNotice, 'official-toggle-reverted')
  assert.equal(res.body.states.ghost.mountError, undefined)

  // An unreadable row makes the official name set incomplete: no orphan claim.
  official = { names: ['foo'], complete: false }
  res = await call(ROUTES.mcpOverrides, { workspace: ONE })
  assert.deepEqual(res.body.orphans, [])
})

test('McpGlobalStore persists, clears corrupt or oversized files and serializes concurrent writes', async () => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const base = await mkdtemp(path.join(tmpdir(), 'dsm-mcp-globals-'))
  const file = path.join(base, 'mcp-global.json')
  try {
    const store = new McpGlobalStore({ filePath: file })
    await store.load()
    await store.ensure('foo', false)
    await store.set('bar', true)
    await store.set('baz', false)
    await store.remove('baz')
    assert.deepEqual(store.all(), { foo: false, bar: true })

    const reloaded = new McpGlobalStore({ filePath: file })
    await reloaded.load()
    assert.equal(reloaded.get('foo'), false)
    assert.equal(reloaded.get('bar'), true)
    assert.equal(reloaded.get('baz'), undefined)

    await writeFile(file, '{ not json', 'utf8')
    const corrupt = new McpGlobalStore({ filePath: file })
    await corrupt.load()
    assert.deepEqual(corrupt.all(), {})

    await writeFile(file, 'x'.repeat(300 * 1024), 'utf8')
    const oversized = new McpGlobalStore({ filePath: file })
    await oversized.load()
    assert.deepEqual(oversized.all(), {})
    assert.match(oversized.error ?? '', /too large/)

    const memory = new McpGlobalStore({ filePath: null })
    await Promise.all([
      memory.ensure('race', false),
      memory.set('race', true),
      memory.ensure('race', false),
      memory.set('other', true),
    ])
    assert.equal(memory.get('race'), true)
    assert.equal(memory.get('other'), true)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('skill provider and catalog ignore namespaced module records', async () => {
  const { registerOverrideProvider } = await import('../src/host/enablement/provider.js')
  const { createCatalog } = await import('../src/host/catalog.js')
  const store = await memoryStore()
  await store.set('/work/app', 'alpha', 'disabled', { description: 'Alpha' })
  await store.set('/work/app', mcpOverrideKey('foo'), 'disabled')
  await store.set('/work/app', 'agent:reviewer', 'disabled')
  await store.set('/work/app', 'rule:style', 'disabled')

  let captured
  registerOverrideProvider(
    {
      skills: {
        registerProvider: (create) => {
          captured = create({ signal: new AbortController().signal, invalidate() {} })
          return () => {}
        },
      },
    },
    {
      store,
      readSkill: async () => undefined,
      homes: () => [],
      paused: () => false,
      ready: Promise.resolve(),
      warn: () => {},
    },
  )
  const candidates = await captured.list({ cwd: '/work/app' })
  assert.deepEqual(candidates.map((candidate) => candidate.name), ['alpha'])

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
  assert.deepEqual(payload.groups.flatMap((group) => group.skills.map((skill) => skill.name)), ['alpha'])
})

test('host apply wires MCP override routes, lifecycle sync and Agent enforcement together', async () => {
  const { apply } = await import('../src/host/index.js')
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const base = await mkdtemp(path.join(tmpdir(), 'dsm-mcp-host-'))
  const dshHome = path.join(base, 'dsh')
  const agentsHome = path.join(base, 'agents')
  const workspace = path.join(base, 'workspace')
  await mkdir(workspace, { recursive: true })
  await mkdir(path.join(dshHome, 'dsh-plugin-manager'), { recursive: true })
  await writeFile(path.join(dshHome, 'dsh-plugin-manager', 'overrides.json'), JSON.stringify({
    version: 2,
    overrides: [{ workspaceRoot: workspace, name: 'mcp:foo', value: 'disabled' }],
    roots: [{ root: workspace, registeredAt: 1, title: 'Workspace', workspaceId: 'w1' }],
  }))

  const listeners = new Map()
  const emit = (event, ...args) => {
    for (const listener of [...(listeners.get(event) ?? [])]) listener(...args)
  }
  const on = (event, listener) => {
    const set = listeners.get(event) ?? new Set()
    set.add(listener)
    listeners.set(event, set)
    return () => set.delete(listener)
  }
  const toolDefs = [{ name: 'mcp__foo__t1' }, { name: 'mcp__bar__t2' }]
  let capturedGuard
  const toolsService = {
    register() { return () => {} },
    guard(fn) {
      capturedGuard = fn
      return () => { capturedGuard = undefined }
    },
    getAll() { return toolDefs },
  }
  const agentsList = []
  const makeAgent = (id) => {
    const masks = new Map()
    const agent = {
      id,
      session: { id, header: { cwd: workspace } },
      ctx: {
        tools: {
          restrict(filter) {
            const entry = { deny: [...filter.deny] }
            masks.set(entry, entry)
            return () => masks.delete(entry)
          },
        },
      },
    }
    agent.denies = () => [...masks.values()].map((entry) => [...entry.deny])
    return agent
  }
  const existing = makeAgent('s1')
  agentsList.push(existing)

  const routes = new Map()
  const cleanups = []
  const managerRows = [
    { name: 'foo', status: { state: 'connected' } },
    { name: 'bar', status: { state: 'connected' } },
  ]
  const ctx = {
    logger: { warn() {} },
    get(name) {
      if (name === 'tools') return toolsService
      if (name === 'agents') return { list: () => [...agentsList], get: (id) => agentsList.find((a) => a.id === id) }
      if (name === 'workingDirectory') return { get: () => workspace }
      if (name === 'mcpManager') {
        return { list: () => managerRows }
      }
      return undefined
    },
    skills: {
      registerProvider(create) {
        create({ signal: new AbortController().signal, invalidate() {} })
        return () => {}
      },
      snapshot: async () => ({ skills: [], complete: true }),
    },
    webServer: {
      register(route) {
        routes.set(route.path, route)
        return () => routes.delete(route.path)
      },
    },
    workspaceRegistry: {
      list: () => [{ id: 'w1', title: 'Workspace', defaultEnvironmentId: 'env1' }],
      environments: { mainDirectory: () => workspace },
      resolveBySession: () => ({ defaultEnvironmentId: 'env1' }),
    },
    sessions: { list: () => [] },
    effect(body) {
      const dispose = body()
      if (typeof dispose === 'function') cleanups.push(dispose)
      return dispose
    },
    emit() {},
    on,
    inject(_deps, callback) {
      callback(ctx)
      return () => {}
    },
  }

  apply(ctx, { dshHome, agentsHome })
  assert.ok(routes.has(ROUTES.mcpOverrides))
  assert.ok(routes.has(ROUTES.mcpGlobal))
  assert.ok(routes.has(ROUTES.mcpOverridesPrune))
  const call = routeCaller([...routes.values()])

  // A route read awaits the initial store/lifecycle pass, which syncs existing Agents.
  let res = await call(ROUTES.mcpOverrides, { workspace })
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.overrides, { foo: 'disabled' })
  assert.deepEqual(res.body.enforcement, { available: true, reason: null, visibilityDegraded: false })
  assert.equal(res.body.states.foo.globalEnabled, true)
  assert.equal(res.body.states.bar.globalEnabled, true)
  assert.deepEqual(existing.denies(), [['mcp__foo__t1']])
  assert.equal(capturedGuard({ name: 'mcp__foo__t1', agent: existing })?.info?.code, MCP_DENIED_CODE)
  assert.equal(capturedGuard({ name: 'mcp__bar__t2', agent: existing }), undefined)

  // A new Agent is masked on creation.
  const fresh = makeAgent('s2')
  agentsList.push(fresh)
  emit('agent/created', { agent: fresh })
  assert.deepEqual(fresh.denies(), [['mcp__foo__t1']])

  // Global disable hides a server everywhere; a workspace enable makes it
  // visible and callable in that workspace again even though the logical
  // global switch stays off.
  res = await call(ROUTES.mcpGlobal, { name: 'bar', enabled: false }, 'POST')
  assert.equal(res.status, 200)
  assert.deepEqual(existing.denies(), [['mcp__bar__t2', 'mcp__foo__t1']])
  assert.ok(capturedGuard({ name: 'mcp__bar__t2', agent: existing }))
  res = await call(ROUTES.mcpOverrides, { name: 'bar', override: 'enabled', workspace }, 'POST')
  assert.equal(res.status, 200)
  assert.deepEqual(existing.denies(), [['mcp__foo__t1']])
  assert.equal(capturedGuard({ name: 'mcp__bar__t2', agent: existing }), undefined)
  res = await call(ROUTES.mcpOverrides, { workspace })
  assert.equal(res.body.states.bar.globalEnabled, false)
  assert.equal(res.body.states.bar.mountDesired, true)

  // Clearing foo's override leaves foo globally enabled (visible here); then a
  // global disable hides it, and pruning a vanished server removes the last
  // override plus its logical global record.
  res = await call(ROUTES.mcpOverrides, { name: 'foo', override: 'default', workspace }, 'POST')
  assert.equal(res.status, 200)
  assert.deepEqual(existing.denies(), [])
  res = await call(ROUTES.mcpGlobal, { name: 'foo', enabled: false }, 'POST')
  assert.equal(res.status, 200)
  assert.deepEqual(existing.denies(), [['mcp__foo__t1']])
  res = await call(ROUTES.mcpOverrides, { name: 'foo', override: 'enabled', workspace }, 'POST')
  assert.equal(res.status, 200)
  assert.deepEqual(existing.denies(), [])
  assert.equal(capturedGuard({ name: 'mcp__foo__t1', agent: existing }), undefined)
  // The official row is deleted: both its tool and its manager entry vanish,
  // then pruning removes its last override and logical global record.
  managerRows.splice(0, 1)
  toolDefs.splice(toolDefs.findIndex((tool) => tool.name === 'mcp__foo__t1'), 1)
  res = await call(ROUTES.mcpOverridesPrune, { keep: ['bar'] }, 'POST')
  assert.equal(res.status, 200)
  assert.deepEqual(existing.denies(), [])
  res = await call(ROUTES.mcpOverrides, { workspace })
  assert.equal(res.body.states.foo, undefined)

  for (const dispose of cleanups.reverse()) {
    try {
      dispose()
    } catch {
      // Cleanup is best effort in this synthetic composition.
    }
  }
  await rm(base, { recursive: true, force: true })
})

function makeConnectorsFace(initialRows, options = {}) {
  const rows = initialRows.map((row) => ({ ...row }))
  const calls = []
  let failSwitches = options.failSwitches ?? 0
  let revision = 1
  const watchers = new Set()
  const changed = () => {
    for (const notify of [...watchers]) notify()
  }
  const snapshot = () => ({
    available: true,
    revision: `rev-${revision}`,
    servers: rows.map((row) => ({ ...row })),
  })
  return {
    rows,
    calls,
    connectors: {
      watchServers(signal) {
        return (async function* () {
          let next = Promise.withResolvers()
          const notify = () => next.resolve()
          watchers.add(notify)
          const aborted = new Promise((resolve) => {
            if (signal.aborted) resolve(undefined)
            else signal.addEventListener('abort', () => resolve(undefined), { once: true })
          })
          try {
            yield snapshot()
            for (;;) {
              await Promise.race([next.promise, aborted])
              if (signal.aborted) return
              next = Promise.withResolvers()
              yield snapshot()
            }
          } finally {
            watchers.delete(notify)
          }
        })()
      },
      async setServerEnabled(id, enabled, requestedRevision) {
        calls.push({ id, enabled, revision: requestedRevision })
        if (failSwitches > 0) {
          failSwitches -= 1
          const error = new Error('the server row did not start')
          error.code = 'connectors/refused'
          throw error
        }
        if (requestedRevision !== `rev-${revision}`) {
          const error = new Error('the server rows changed')
          error.code = 'connectors/conflict'
          throw error
        }
        const row = rows.find((entry) => entry.id === id)
        if (row === undefined) throw new Error(`no row ${id}`)
        row.state = enabled ? 'on' : 'off'
        revision += 1
        changed()
      },
    },
    external(id, enabled) {
      const row = rows.find((entry) => entry.id === id)
      row.state = enabled ? 'on' : 'off'
      revision += 1
      changed()
    },
    replaceRows(nextRows) {
      rows.splice(0, rows.length, ...nextRows.map((row) => ({ ...row })))
      revision += 1
      changed()
    },
  }
}

async function waitFor(predicate, label = 'condition') {
  for (let index = 0; index < 200; index += 1) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 2))
  }
  assert.fail(`timed out waiting for ${label}`)
}

function rowOf(id, name, state) {
  return { id, name, state, raw: { serverName: name, transport: 'http-stream' }, inherited: false }
}

test('mount reconciler keeps an official row on for a workspace-enabled globally disabled server', async () => {
  const store = await memoryStore()
  const ONE = path.resolve('/work/one')
  await store.set(ONE, mcpOverrideKey('foo'), 'enabled')
  const globals = new McpGlobalStore({ filePath: null })
  await globals.load()
  await globals.set('foo', false)
  const face = makeConnectorsFace([rowOf('row-foo', 'foo', 'off'), rowOf('row-bar', 'bar', 'on')])
  const visibility = createMcpVisibility({
    overrides: store,
    globals,
    paused: () => false,
    officialEnabled: () => true,
    serverNames: () => ['foo', 'bar'],
    knownWorkspaces: () => [ONE],
  })
  const mounts = createMcpMountReconciler({
    connectors: face.connectors,
    visibility,
    globals,
    removeServers: async () => 0,
    warn: () => {},
  })
  await waitFor(() => face.calls.length === 1, 'official enable')
  assert.deepEqual(face.calls, [{ id: 'row-foo', enabled: true, revision: 'rev-1' }])
  assert.equal(face.rows.find((row) => row.id === 'row-foo').state, 'on')
  assert.equal(globals.get('foo'), false, 'logical global stays disabled')
  assert.equal(visibility.mountDesired('foo'), true)

  // Clearing the last enabled workspace override turns the official row off.
  await store.set(ONE, mcpOverrideKey('foo'), 'default')
  mounts.reconcile()
  await waitFor(() => face.calls.length === 2, 'official disable')
  assert.deepEqual(face.calls[1], { id: 'row-foo', enabled: false, revision: 'rev-2' })
  assert.equal(face.rows.find((row) => row.id === 'row-foo').state, 'off')
  assert.equal(visibility.mountDesired('foo'), false)
  mounts.dispose()
})

test('mount reconciler initializes logical state from the official row and treats external toggles as global changes', async () => {
  const store = await memoryStore()
  const ONE = path.resolve('/work/one')
  const globals = new McpGlobalStore({ filePath: null })
  await globals.load()
  const face = makeConnectorsFace([rowOf('row-foo', 'foo', 'off'), rowOf('row-bar', 'bar', 'on')])
  const visibility = createMcpVisibility({
    overrides: store,
    globals,
    paused: () => false,
    officialEnabled: () => true,
    serverNames: () => ['foo', 'bar'],
    knownWorkspaces: () => [ONE],
  })
  let changed = 0
  const mounts = createMcpMountReconciler({
    connectors: face.connectors,
    visibility,
    globals,
    removeServers: async () => 0,
    onChanged: () => { changed += 1 },
    warn: () => {},
  })
  await waitFor(() => globals.get('foo') === false && globals.get('bar') === true, 'initial logical state')
  assert.deepEqual(face.calls, [])

  // External official switch off becomes a logical global disable; no override
  // needs an instance, so the row stays off.
  face.external('row-bar', false)
  await waitFor(() => globals.get('bar') === false, 'external disable')
  assert.ok(changed >= 1)
  assert.deepEqual(face.calls, [])
  assert.equal(mounts.status('bar')?.mountNotice, 'official-toggle-adopted')

  // External switch on becomes a logical global enable; no switch call needed.
  face.external('row-bar', true)
  await waitFor(() => globals.get('bar') === true, 'external enable')
  assert.deepEqual(face.calls, [])

  // With a workspace enable present, an external off is followed by a mount
  // again because the enabled workspace still needs the instance.
  await store.set(ONE, mcpOverrideKey('foo'), 'enabled')
  face.external('row-foo', true)
  await waitFor(() => globals.get('foo') === true, 'external foo enable processed')
  const before = face.calls.length
  face.external('row-foo', false)
  await waitFor(() => face.calls.length > before, 'row re-enabled for workspace')
  assert.equal(face.calls.at(-1).enabled, true)
  assert.equal(globals.get('foo'), false)
  await waitFor(() => mounts.status('foo')?.mountNotice === 'official-toggle-reverted', 'reverted notice')
  mounts.dispose()
})

test('mount reconciler retries a refused switch with backoff and keeps the error visible', async () => {
  const store = await memoryStore()
  const ONE = path.resolve('/work/one')
  await store.set(ONE, mcpOverrideKey('foo'), 'enabled')
  const globals = new McpGlobalStore({ filePath: null })
  await globals.load()
  await globals.set('foo', false)
  const face = makeConnectorsFace([rowOf('row-foo', 'foo', 'off')], { failSwitches: 2 })
  const visibility = createMcpVisibility({
    overrides: store,
    globals,
    paused: () => false,
    officialEnabled: () => true,
    serverNames: () => ['foo'],
    knownWorkspaces: () => [ONE],
  })
  const warnings = []
  const mounts = createMcpMountReconciler({
    connectors: face.connectors,
    visibility,
    globals,
    removeServers: async () => 0,
    retryDelaysMs: [2, 2],
    warn: (message) => warnings.push(String(message)),
  })
  await waitFor(
    () => face.rows[0].state === 'on' && mounts.status('foo')?.mountError === undefined,
    'retry success',
  )
  assert.equal(face.calls.length, 3)
  assert.equal(mounts.status('foo')?.mountPending, false)
  assert.ok(warnings.some((line) => line.includes('cannot sync official MCP mount state')))
  mounts.dispose()
})

test('mount reconciler stops retrying after the retry budget and reports the last error', async () => {
  const store = await memoryStore()
  const ONE = path.resolve('/work/one')
  await store.set(ONE, mcpOverrideKey('foo'), 'enabled')
  const globals = new McpGlobalStore({ filePath: null })
  await globals.load()
  await globals.set('foo', false)
  const face = makeConnectorsFace([rowOf('row-foo', 'foo', 'off')], { failSwitches: 10 })
  const visibility = createMcpVisibility({
    overrides: store,
    globals,
    paused: () => false,
    officialEnabled: () => true,
    serverNames: () => ['foo'],
    knownWorkspaces: () => [ONE],
  })
  const mounts = createMcpMountReconciler({
    connectors: face.connectors,
    visibility,
    globals,
    removeServers: async () => 0,
    retryDelaysMs: [1],
    warn: () => {},
  })
  await waitFor(() => face.calls.length === 2, 'two attempts')
  await new Promise((resolve) => setTimeout(resolve, 25))
  assert.equal(face.calls.length, 2, 'one retry after the initial failure')
  assert.match(mounts.status('foo')?.mountError ?? '', /did not start/)
  assert.equal(mounts.status('foo')?.mountPending, false)
  mounts.dispose()
})

test('mount reconciler gives up on an unconfirmed switch after the pending timeout and retries within budget', async () => {
  const store = await memoryStore()
  const ONE = path.resolve('/work/one')
  await store.set(ONE, mcpOverrideKey('foo'), 'enabled')
  const globals = new McpGlobalStore({ filePath: null })
  await globals.load()
  await globals.set('foo', false)
  // A face whose switch resolves but whose stream never publishes the result:
  // without a pending timeout the row would wait forever.
  const calls = []
  const connectors = {
    async *watchServers(signal) {
      yield {
        available: true,
        revision: 'rev-1',
        servers: [rowOf('row-foo', 'foo', 'off')],
      }
      await new Promise((resolve) => {
        signal.addEventListener('abort', () => resolve(undefined))
      })
    },
    async setServerEnabled(id, enabled, revision) {
      calls.push({ id, enabled, revision })
    },
  }
  const visibility = createMcpVisibility({
    overrides: store,
    globals,
    paused: () => false,
    officialEnabled: () => true,
    serverNames: () => ['foo'],
    knownWorkspaces: () => [ONE],
  })
  const warnings = []
  const mounts = createMcpMountReconciler({
    connectors,
    visibility,
    globals,
    removeServers: async () => 0,
    retryDelaysMs: [2],
    pendingTimeoutMs: 5,
    warn: (message) => warnings.push(String(message)),
  })
  await waitFor(() => calls.length === 1, 'first switch')
  await waitFor(() => calls.length === 2, 'retry after the pending timeout')
  await waitFor(
    () => (mounts.status('foo')?.mountError ?? '').includes('confirm'),
    'timeout error becomes visible',
  )
  assert.equal(calls.length, 2, 'the unconfirmed switch is retried once within the budget')
  assert.equal(mounts.status('foo')?.mountPending, false)
  assert.ok(warnings.some((line) => line.includes('was not confirmed')))
  // The budget [2] is spent after the second attempt; no further calls follow.
  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.equal(calls.length, 2)
  mounts.dispose()
})

test('mount reconciler switches multiple rows sequentially across revisions', async () => {
  const store = await memoryStore()
  const ONE = path.resolve('/work/one')
  const globals = new McpGlobalStore({ filePath: null })
  await globals.load()
  await globals.set('foo', true)
  await globals.set('bar', true)
  const face = makeConnectorsFace([rowOf('row-foo', 'foo', 'off'), rowOf('row-bar', 'bar', 'off')])
  const visibility = createMcpVisibility({
    overrides: store,
    globals,
    paused: () => false,
    officialEnabled: () => true,
    serverNames: () => ['foo', 'bar'],
    knownWorkspaces: () => [ONE],
  })
  const mounts = createMcpMountReconciler({
    connectors: face.connectors,
    visibility,
    globals,
    removeServers: async () => 0,
    warn: () => {},
  })
  await waitFor(
    () => face.rows.every((row) => row.state === 'on'),
    'both rows enabled',
  )
  assert.deepEqual(face.calls.map((call) => call.id), ['row-foo', 'row-bar'])
  assert.deepEqual(face.calls.map((call) => call.revision), ['rev-1', 'rev-2'])
  mounts.dispose()
})

test('mount reconciler removes only confirmed-deleted rows, keeping unreadable and unknown overrides', async () => {
  const store = await memoryStore()
  const ONE = path.resolve('/work/one')
  for (const name of ['foo', 'bar', 'baz', 'ghost']) {
    await store.set(ONE, mcpOverrideKey(name), 'disabled')
  }
  const globals = new McpGlobalStore({ filePath: null })
  await globals.load()
  await globals.set('foo', true)
  await globals.set('bar', true)
  await globals.set('baz', false)
  await globals.set('ghost', true)
  const face = makeConnectorsFace([
    rowOf('row-foo', 'foo', 'on'),
    rowOf('row-bar', 'bar', 'on'),
    rowOf('row-baz', 'baz', 'off'),
  ])
  const visibility = createMcpVisibility({
    overrides: store,
    globals,
    paused: () => false,
    officialEnabled: (name) => name !== 'baz',
    serverNames: () => ['foo', 'bar', 'baz'],
    knownWorkspaces: () => [ONE],
  })
  const mounts = createMcpMountReconciler({
    connectors: face.connectors,
    visibility,
    globals,
    removeServers: (names) =>
      removeMcpServers({ store, removeGlobal: (name) => globals.remove(name), warn: () => {} }, names),
    warn: () => {},
  })
  await waitFor(() => mounts.officialNames()?.complete === true, 'initial list')

  // foo disappears; bar is still listed but becomes unreadable.
  face.replaceRows([
    { ...rowOf('row-bar', 'bar', 'on'), raw: undefined },
    rowOf('row-baz', 'baz', 'off'),
  ])
  await waitFor(() => store.get(ONE, mcpOverrideKey('foo')) === undefined, 'foo removed')
  assert.equal(globals.get('foo'), undefined)
  assert.equal(store.get(ONE, mcpOverrideKey('bar')), 'disabled', 'unreadable row keeps its override')
  assert.equal(globals.get('bar'), true)
  assert.equal(store.get(ONE, mcpOverrideKey('ghost')), 'disabled', 'unknown server stays as an orphan')
  assert.equal(globals.get('ghost'), true)
  assert.equal(mounts.officialNames()?.complete, false)

  // Now bar really disappears: its records go as well; ghost is still untouched.
  face.replaceRows([rowOf('row-baz', 'baz', 'off')])
  await waitFor(() => store.get(ONE, mcpOverrideKey('bar')) === undefined, 'bar removed')
  assert.equal(globals.get('bar'), undefined)
  assert.equal(store.get(ONE, mcpOverrideKey('ghost')), 'disabled')
  assert.deepEqual(mounts.officialNames(), { names: ['baz'], complete: true })
  mounts.dispose()
})

// ------------------------------------------------------------- client view

test('mcpRowEnablement and mcpRowStateOf report the merged row state', () => {
  const on = { id: 'a', name: 'foo', state: 'on', inherited: false }
  const off = { ...on, state: 'off' }
  const merged = mcpRowEnablement(on, 'disabled')
  assert.equal(merged.globalEnabled, true)
  assert.equal(merged.effectiveEnabled, false)
  assert.equal(mcpRowStateOf(merged.globalEnabled, merged.override), 'workspace-disabled')

  // A workspace enable shows a globally disabled server in that workspace.
  const workspaceEnabled = mcpRowEnablement(off, 'enabled', false)
  assert.equal(workspaceEnabled.effectiveEnabled, true)
  assert.equal(workspaceEnabled.globalEnabled, false)
  assert.equal(mcpRowStateOf(false, 'enabled'), 'workspace-enabled')
})

test('MCP row actions mirror the split control and support workspace-only enable', () => {
  const base = {
    globalEnabled: true,
    override: 'default',
    effectiveEnabled: true,
    canWriteGlobal: true,
    canWriteWorkspace: true,
    paused: false,
  }

  let actions = mcpRowActions(base, tt)
  assert.equal(actions.state, 'global-enabled')
  assert.equal(actions.main.label, '禁用')
  assert.deepEqual(actions.main.command, { global: false, override: 'default' })
  assert.deepEqual(actions.choices.map((choice) => choice.label), ['禁用（工作区）', '禁用'])
  assert.deepEqual(actions.choices[0].command, { override: 'disabled' })
  assert.deepEqual(actions.choices[1].command, { global: false, override: 'default' })

  // Globally disabled: the main action enables globally; the workspace choice
  // enables only this workspace by writing an enabled override.
  actions = mcpRowActions({ ...base, globalEnabled: false, effectiveEnabled: false }, tt)
  assert.equal(actions.state, 'global-disabled')
  assert.equal(actions.main.label, '启用')
  assert.deepEqual(actions.main.command, { global: true, override: 'default' })
  const enableHere = actions.choices.find((choice) => choice.key === 'workspace-on')
  assert.equal(enableHere.disabled, false)
  assert.equal(enableHere.title, tt('mcp.action.enableWorkspaceOnly'))
  assert.deepEqual(enableHere.command, { override: 'enabled' })

  // Workspace-disabled while globally enabled: restoring here clears the
  // override and does not rewrite the official switch.
  actions = mcpRowActions({ ...base, override: 'disabled', effectiveEnabled: false }, tt)
  assert.equal(actions.state, 'workspace-disabled')
  assert.equal(actions.main.label, '启用')
  assert.deepEqual(actions.main.command, { override: 'default' })
  assert.equal(actions.main.disabled, false)
  const restoreHere = actions.choices.find((choice) => choice.key === 'workspace-on')
  assert.equal(restoreHere.disabled, false)
  assert.deepEqual(restoreHere.command, { override: 'default' })
  assert.deepEqual(actions.choices.find((choice) => choice.key === 'global-on').command, {
    global: true,
    override: 'default',
  })

  // Globally disabled but enabled in this workspace: effective on, main button
  // disables globally; the workspace disable is still available in the caret.
  actions = mcpRowActions({
    ...base,
    globalEnabled: false,
    override: 'enabled',
    effectiveEnabled: true,
  }, tt)
  assert.equal(actions.state, 'workspace-enabled')
  assert.equal(actions.main.label, '禁用')
  assert.deepEqual(actions.main.command, { global: false, override: 'default' })
  assert.deepEqual(actions.choices.map((choice) => choice.label), ['禁用（工作区）', '禁用'])
  assert.equal(actions.choices.some((choice) => choice.key === 'workspace-clear'), false)

  // Paused blocks workspace writes but leaves the official switch usable.
  actions = mcpRowActions({ ...base, paused: true }, tt)
  assert.equal(actions.main.disabled, false)
  assert.equal(actions.choices.find((choice) => choice.key === 'workspace-off').disabled, true)

  // Unreadable rows cannot write either layer.
  actions = mcpRowActions({ ...base, canWriteGlobal: false, canWriteWorkspace: false }, tt)
  assert.equal(actions.main.disabled, true)
  assert.equal(actions.choices.find((choice) => choice.key === 'workspace-off').disabled, true)
})
