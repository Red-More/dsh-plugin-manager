/**
 * Runtime tests: the part that makes "workspace-scoped" real.
 *
 * The requirement has no official implementation, so its behaviour is pinned here
 * rather than left to whichever code path happens to run. Two mechanisms are
 * exercised against fakes that record what they were asked to do:
 *
 * - `agent.ctx.tools.restrict({ deny })`, which removes a server's tools from that
 *   agent's view entirely: the model does not see them declared, which is stronger
 *   than refusing a call;
 * - `ctx.tools.guard`, which refuses execution as a second line of defence.
 *
 * The guard test exists because of a defect found while reading this code back: a
 * tool execution carries only `{ id }`, not a full agent, so a guard that resolved
 * the workspace from `agent.session` would silently protect nothing. Fakes that
 * model the real call shapes are what catch that.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import nodePath from 'node:path'

import { createMcpRuntime, visibleOf } from '../src/host/mcp/runtime.js'

/** A definition with sensible defaults. */
function record(overrides = {}) {
  return {
    name: 'demo',
    definition: { transport: 'stdio', command: 'npx', args: [], env: [], cwd: '' },
    description: '',
    scope: 'global',
    workspaceRoot: null,
    enabled: true,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  }
}

/**
 * A fake tool registry that records the restrictions and guards installed.
 *
 * It models the two real entry points this plugin uses. `register` is not modelled
 * because MCP tools arrive through the mount, which these tests stub.
 *
 * `restrict` and its disposer both fire `onChange` synchronously, exactly as the
 * real registry does (`ScopedLayers.effect` calls `this.onChange()` before the
 * effect returns and again when it is disposed). That fidelity is the point: this
 * plugin listens for `tools/change` to re-apply visibility, so a registry that
 * omitted the notification would let a re-entrancy defect pass unnoticed.
 */
function fakeTools(options = {}) {
  const installed = []
  const guards = []
  const names = []
  const onChange = options.onChange
  return {
    installed,
    guards,
    /** Pretend a mounted server registered these names. */
    add(name) {
      names.push(name)
    },
    getAll() {
      return names.map((name) => ({ name }))
    },
    restrict(filter) {
      const entry = { filter, active: true }
      installed.push(entry)
      // The real one notifies before returning; that is what re-enters us.
      onChange?.()
      return () => {
        entry.active = false
        onChange?.()
      }
    },
    guard(fn) {
      guards.push(fn)
      return () => {}
    },
  }
}

/** A fake MCP client host that records mounts and hands back a status. */
function fakeHost(status = { state: 'connected', toolCount: 2 }) {
  const mounted = new Map()
  return {
    mounted,
    validate(input) {
      return input
    },
    mount(config) {
      const name = config.serverName
      const instance = {
        ready: Promise.resolve({
          current: () => status,
          onChange: () => () => {},
        }),
        dispose: async () => {
          mounted.delete(name)
        },
      }
      mounted.set(name, instance)
      return instance
    },
    async probe() {
      return { ok: true, toolNames: ['a', 'b'], truncated: false, durationMs: 1, serverInfo: null }
    },
  }
}

/**
 * Build a runtime over a fixed set of definitions and workspaces.
 *
 * `host: null` means "this composition has no MCP client host at all", which is a
 * different thing from "the host is there but unused".
 */
function harness(options) {
  const tools = options.tools ?? fakeTools()
  // `definitions` may be a plain array or a thunk, so a test can change it mid-run.
  const definitions = typeof options.definitions === 'function' ? options.definitions : () => options.definitions
  const host = options.host === null ? undefined : options.host ?? fakeHost()
  const agents = options.agents ?? []
  const runtime = createMcpRuntime({
    clientHost: host,
    tools,
    agents: { list: () => agents, get: (id) => agents.find((agent) => agent.id === id) },
    sessions: { list: () => options.sessions ?? [] },
    workingDirectory: undefined,
    definitions,
    visibleIn: options.visibleIn ?? ((def, root) => visibleOf(def, root, options.overrideFor?.(def, root), false)),
    forcedAnywhere: (def) => options.forcedAnywhere?.(def) ?? def.enabled,
    paused: () => options.paused ?? false,
    warn: () => {},
  })
  return { runtime, tools, host }
}

// ---------------------------------------------------------------- mounting

test('only the definitions that are switched on are mounted', async () => {
  const definitions = [record({ name: 'on' }), record({ name: 'off', enabled: false })]
  const { runtime, host } = harness({ definitions })
  await runtime.reconcile()

  assert.deepEqual([...host.mounted.keys()], ['on'])
  assert.equal(runtime.info('on').state, 'connected')
  // An unmounted definition reports "disabled", which is what the card shows.
  assert.equal(runtime.info('off').state, 'disabled')
})

test('a globally off server is still mounted when a workspace forces it on', async () => {
  // There is no per-workspace mount point, so the process has to exist for the
  // workspace override to have anything to reveal.
  const definitions = [record({ name: 'forced', enabled: false })]
  const { runtime, host } = harness({
    definitions,
    visibleIn: (def, root) => root === '/work/a',
    forcedAnywhere: (def) => !def.enabled,
  })
  await runtime.reconcile()
  assert.deepEqual([...host.mounted.keys()], ['forced'])

  // In the workspace that wants it, its tools are not denied.
  const tools = fakeTools()
  tools.add('mcp__forced__search')
  const second = harness({
    definitions,
    tools,
    visibleIn: (def, root) => root === '/work/a',
    forcedAnywhere: () => true,
    agents: [{ id: 'a1', session: { header: { cwd: '/work/a' } }, ctx: { tools } }],
  })
  await second.runtime.reconcile()
  assert.equal(tools.installed.length, 0, 'nothing is hidden in the workspace that enabled it')

  // In another workspace it is denied.
  const otherTools = fakeTools()
  otherTools.add('mcp__forced__search')
  const third = harness({
    definitions,
    tools: otherTools,
    visibleIn: (def, root) => root === '/work/a',
    forcedAnywhere: () => true,
    agents: [{ id: 'b1', session: { header: { cwd: '/work/b' } }, ctx: { tools: otherTools } }],
  })
  await third.runtime.reconcile()
  assert.deepEqual(otherTools.installed[0].filter, { deny: ['mcp__forced__search'] })
})

test('a definition that was switched off is unmounted on the next pass', async () => {
  let definitions = [record({ name: 'demo' })]
  const { runtime, host } = harness({
    definitions: () => definitions,
    forcedAnywhere: (def) => def.enabled,
  })
  await runtime.reconcile()
  assert.equal(host.mounted.size, 1)

  definitions = [record({ name: 'demo', enabled: false })]
  await runtime.reconcile()
  assert.equal(host.mounted.size, 0)
  assert.equal(runtime.info('demo').state, 'disabled')
})

test('a server that cannot be validated is reported, not thrown', async () => {
  // One broken definition must not stop the rest of the roster from mounting.
  const definitions = [record({ name: 'broken' }), record({ name: 'fine' })]
  const host = fakeHost()
  const validate = host.validate
  host.validate = (input, path_) => {
    if (path_.includes('broken')) throw new Error('bad config')
    return validate(input, path_)
  }
  const { runtime } = harness({ definitions, host })
  await runtime.reconcile()

  assert.equal(runtime.info('broken').state, 'failed')
  assert.match(runtime.info('broken').lastError, /bad config/)
  assert.equal(runtime.info('fine').state, 'connected')
})

test('a composition without a client host reports unavailable and mounts nothing', async () => {
  const { runtime } = harness({ definitions: [record()], host: null })
  assert.equal(runtime.available(), false)
  // Reconcile is a no-op rather than an error.
  await runtime.reconcile()
  assert.equal(runtime.info('demo').state, 'disabled')
})

// -------------------------------------------------------------- visibility

test('an agent that must not see a server has its tools denied', async () => {
  // This is the workspace layer: the mount is global, so the difference has to be
  // expressed by hiding. A denied name is absent from getAll(agent), which means it
  // is never declared to the model at all.
  const tools = fakeTools()
  tools.add('mcp__demo__search')
  tools.add('mcp__demo__fetch')
  const definitions = [record({ name: 'demo' })]
  const { runtime } = harness({
    definitions,
    tools,
    visibleIn: () => false,
    agents: [{ id: 'a1', session: { header: { cwd: '/work/b' } }, ctx: { tools } }],
  })
  await runtime.reconcile()

  assert.equal(tools.installed.length, 1)
  assert.deepEqual(tools.installed[0].filter, { deny: ['mcp__demo__search', 'mcp__demo__fetch'] })
  assert.equal(tools.installed[0].active, true)
})

test('an agent that may see the server is left unconstrained', async () => {
  const tools = fakeTools()
  tools.add('mcp__demo__search')
  const { runtime } = harness({
    definitions: [record()],
    tools,
    visibleIn: () => true,
    agents: [{ id: 'a1', session: { header: { cwd: '/work/a' } }, ctx: { tools } }],
  })
  await runtime.reconcile()
  assert.equal(tools.installed.length, 0)
})

test('a lifted restriction is disposed, not stacked', async () => {
  // Moving back into a workspace that permits the server must restore its tools;
  // leaving the old restriction installed would keep them hidden for ever.
  const tools = fakeTools()
  tools.add('mcp__demo__search')
  let allowed = false
  const agent = { id: 'a1', session: { header: { cwd: '/work/b' } }, ctx: { tools } }
  const { runtime } = harness({
    definitions: [record()],
    tools,
    visibleIn: () => allowed,
    agents: [agent],
  })

  await runtime.reconcile()
  assert.equal(tools.installed.length, 1)
  assert.equal(tools.installed[0].active, true)

  allowed = true
  runtime.refreshVisibility()
  assert.equal(tools.installed[0].active, false, 'the restriction was lifted')
})

test('a restriction is replaced when the set of denied tools grows', async () => {
  // A re-sync can add tools to a mounted server; the old deny list would not cover
  // them, so the restriction has to be rebuilt.
  const tools = fakeTools()
  tools.add('mcp__demo__search')
  const definitions = [record({ name: 'demo' })]
  const agent = { id: 'a1', session: { header: { cwd: '/work/b' } }, ctx: { tools } }
  const { runtime } = harness({ definitions, tools, visibleIn: () => false, agents: [agent] })

  await runtime.reconcile()
  assert.deepEqual(tools.installed[0].filter, { deny: ['mcp__demo__search'] })

  tools.add('mcp__demo__extra')
  runtime.refreshVisibility()
  // The first restriction was disposed and a wider one installed.
  assert.equal(tools.installed[0].active, false)
  assert.deepEqual(tools.installed[1].filter, { deny: ['mcp__demo__search', 'mcp__demo__extra'] })
})

test('an agent that cannot be placed keeps every tool', async () => {
  // Refusing to restrict is the safe direction: hiding tools from an agent we
  // cannot locate would break a session that has every right to them.
  const tools = fakeTools()
  tools.add('mcp__demo__search')
  const { runtime } = harness({
    definitions: [record()],
    tools,
    visibleIn: () => false,
    agents: [{ id: 'a1', ctx: { tools } }],
  })
  await runtime.reconcile()
  assert.equal(tools.installed.length, 0)
})

test('a paused workspace sees nothing from this module', async () => {
  const tools = fakeTools()
  tools.add('mcp__demo__search')
  const { runtime } = harness({
    definitions: [record()],
    tools,
    visibleIn: () => true,
    paused: true,
    agents: [{ id: 'a1', session: { header: { cwd: '/work/a' } }, ctx: { tools } }],
  })
  await runtime.reconcile()
  // Paused short-circuits the whole pass: nothing from this module is visible.
  assert.deepEqual(tools.installed[0].filter, { deny: ['mcp__demo__search'] })
})

// ------------------------------------------------------------ the guard

test('the execution guard resolves a bare agent id through the roster', async () => {
  // The defect this test exists for: a tool execution carries `{ id }` only, so a
  // guard that read `agent.session` would resolve no workspace and protect nothing.
  const tools = fakeTools()
  tools.add('mcp__demo__search')
  const definitions = [record({ name: 'demo' })]
  // The roster knows the full agent, including its directory.
  const agent = { id: 'a1', session: { header: { cwd: '/work/b' } }, ctx: { tools } }
  const { runtime } = harness({ definitions, tools, visibleIn: () => false, agents: [agent] })
  await runtime.reconcile()

  assert.equal(tools.guards.length, 1, 'the guard was installed')
  const guard = tools.guards[0]

  // A call shape that matches the real one: an id, no session.
  const denied = guard({ name: 'mcp__demo__search', agent: { id: 'a1' } })
  assert.equal(typeof denied, 'string')
  assert.match(denied, /not enabled in this workspace/)
})

test('the execution guard resolves an unknown agent through the session store', async () => {
  // A composition without an agent roster still has sessions, which carry the cwd.
  const tools = fakeTools()
  tools.add('mcp__demo__search')
  const definitions = [record({ name: 'demo' })]
  const { runtime } = harness({
    definitions,
    tools,
    visibleIn: () => false,
    agents: [],
    sessions: [{ id: 's9', header: { cwd: '/work/b' } }],
  })
  await runtime.reconcile()

  const guard = tools.guards[0]
  const denied = guard({ name: 'mcp__demo__search', agent: { id: 's9' } })
  assert.match(denied, /not enabled in this workspace/)
})

test('the guard stays out of the way when it has nothing to say', async () => {
  const tools = fakeTools()
  tools.add('mcp__demo__search')
  const { runtime } = harness({
    definitions: [record()],
    tools,
    visibleIn: () => true,
    agents: [{ id: 'a1', session: { header: { cwd: '/work/a' } }, ctx: { tools } }],
  })
  await runtime.reconcile()
  const guard = tools.guards[0]

  // A permitted tool in a permitted workspace.
  assert.equal(guard({ name: 'mcp__demo__search', agent: { id: 'a1' } }), undefined)
  // A tool this module does not own is none of its business.
  assert.equal(guard({ name: 'bash', agent: { id: 'a1' } }), undefined)
  // A call with no agent at all belongs to no workspace.
  assert.equal(guard({ name: 'mcp__demo__search', agent: undefined }), undefined)
  // An agent the guard cannot place is allowed through.
  assert.equal(guard({ name: 'mcp__demo__search', agent: { id: 'unknown' } }), undefined)
})

test('the guard reports a paused workspace instead of guessing', async () => {
  const tools = fakeTools()
  tools.add('mcp__demo__search')
  const agent = { id: 'a1', session: { header: { cwd: '/work/a' } }, ctx: { tools } }
  const { runtime } = harness({
    definitions: [record()],
    tools,
    visibleIn: () => true,
    paused: true,
    agents: [agent],
  })
  await runtime.reconcile()

  const denied = tools.guards[0]({ name: 'mcp__demo__search', agent: { id: 'a1' } })
  assert.match(denied, /waiting for a restore decision/)
})

// -------------------------------------------------------------- lifecycle

test('restarting one server disposes and remounts it', async () => {
  const definitions = [record({ name: 'demo' })]
  const { runtime, host } = harness({ definitions })
  await runtime.reconcile()
  const first = host.mounted.get('demo')
  assert.ok(first)

  const disposed = []
  const originalDispose = first.dispose
  first.dispose = async () => {
    disposed.push('demo')
    await originalDispose()
  }

  await runtime.restart('demo')
  assert.deepEqual(disposed, ['demo'])
  assert.ok(host.mounted.get('demo'))
  assert.notEqual(host.mounted.get('demo'), first)
})

test('dispose lifts every restriction and unmounts everything', async () => {
  const tools = fakeTools()
  tools.add('mcp__demo__search')
  const { runtime, host } = harness({
    definitions: [record()],
    tools,
    visibleIn: () => false,
    agents: [{ id: 'a1', session: { header: { cwd: '/work/b' } }, ctx: { tools } }],
  })
  await runtime.reconcile()
  assert.equal(tools.installed[0].active, true)
  assert.equal(host.mounted.size, 1)

  runtime.dispose()
  assert.equal(tools.installed[0].active, false)
  assert.equal(host.mounted.size, 0)
})

test('an agent that went away has its restriction dropped', async () => {
  const tools = fakeTools()
  tools.add('mcp__demo__search')
  let agents = [{ id: 'a1', session: { header: { cwd: '/work/b' } }, ctx: { tools } }]
  const runtime = createMcpRuntime({
    clientHost: fakeHost(),
    tools,
    agents: { list: () => agents, get: (id) => agents.find((agent) => agent.id === id) },
    sessions: { list: () => [] },
    workingDirectory: undefined,
    definitions: () => [record()],
    visibleIn: () => false,
    forcedAnywhere: () => true,
    paused: () => false,
    warn: () => {},
  })

  await runtime.reconcile()
  assert.equal(tools.installed[0].active, true)

  agents = []
  runtime.refreshVisibility()
  assert.equal(tools.installed[0].active, false)
})

test('re-applying an unchanged restriction installs nothing new', async () => {
  // `tools.restrict` and its disposer both emit `tools/change`, and this plugin
  // listens for `tools/change` to re-apply visibility. Rebuilding an unchanged
  // restriction therefore re-enters itself, and an unbounded pass never settles.
  const tools = fakeTools()
  tools.add('mcp__demo__search')
  const agent = { id: 'a1', session: { header: { cwd: '/work/b' } }, ctx: { tools } }
  const { runtime } = harness({ definitions: [record()], tools, visibleIn: () => false, agents: [agent] })

  await runtime.reconcile()
  assert.equal(tools.installed.length, 1)

  // Ten more passes over an unchanged state must install nothing further.
  for (let i = 0; i < 10; i += 1) runtime.refreshVisibility()
  assert.equal(tools.installed.length, 1, 'an unchanged deny set must not be re-installed')
  assert.equal(tools.installed[0].active, true)
})

test('a listener that re-enters refreshVisibility from restrict settles', async () => {
  // This is the real shape: the restriction notifies synchronously, this plugin
  // listens for the notification, and the listener asks for a fresh pass. Without
  // the unchanged-set guard this recurses until the stack blows.
  const tools = fakeTools()
  tools.add('mcp__demo__search')
  const agent = { id: 'a1', session: { header: { cwd: '/work/b' } }, ctx: { tools } }

  let runtime
  let depth = 0
  let deepest = 0
  tools.restrict = ((original) => (filter) => {
    depth += 1
    deepest = Math.max(deepest, depth)
    const dispose = original(filter)
    // Model the host's `tools/change` subscription re-entering the runtime.
    runtime.refreshVisibility()
    depth -= 1
    return dispose
  })(tools.restrict)

  runtime = createMcpRuntime({
    clientHost: fakeHost(),
    tools,
    agents: { list: () => [agent], get: () => agent },
    sessions: { list: () => [] },
    workingDirectory: undefined,
    definitions: () => [record()],
    visibleIn: () => false,
    forcedAnywhere: () => true,
    paused: () => false,
    warn: () => {},
  })

  // Only a mounted server contributes names to deny, so the pass that mounts is
  // also the pass that installs the first restriction.
  await runtime.reconcile()
  assert.equal(depth, 0, 'the pass unwound')
  // The bookkeeping is recorded before `restrict` runs, so the nested pass entered
  // by the notification runs exactly once, finds the agent already accounted for,
  // and installs nothing. Before that guard it recursed ~80 deep.
  assert.equal(deepest, 1, 're-entry stopped immediately')
  assert.equal(tools.installed.length, 1, 'one install, not one per recursion')
})

// ----------------------------------------------------------------- probe

test('a probe reports what the harness answered', async () => {
  const { runtime } = harness({ definitions: [record()] })
  const result = await runtime.probe('demo', record().definition)
  assert.equal(result.ok, true)
  assert.deepEqual(result.toolNames, ['a', 'b'])
  assert.equal(result.stage, null)
})

test('a probe without a client host explains itself', async () => {
  const { runtime } = harness({ definitions: [record()], host: null })
  const result = await runtime.probe('demo', record().definition)
  assert.equal(result.ok, false)
  assert.equal(result.stage, 'validate')
  assert.match(result.message, /cannot mount/)
})

test('a probe that the harness refuses reports the refusal', async () => {
  const host = fakeHost()
  host.validate = () => {
    throw new Error('serverName is invalid')
  }
  const { runtime } = harness({ definitions: [record()], host })
  const result = await runtime.probe('demo', record().definition)
  assert.equal(result.ok, false)
  assert.equal(result.stage, 'validate')
  assert.match(result.message, /serverName is invalid/)
})

// -------------------------------------------------------------- the rule

test('the visibility rule folds both layers and the pause state', () => {
  // Both the catalog and the runtime call this, so a row can never claim a state
  // the model-facing side disagrees with.
  const here = '/work/a'
  assert.equal(visibleOf(record({ enabled: true }), here, undefined, false), true)
  assert.equal(visibleOf(record({ enabled: false }), here, undefined, false), false)
  assert.equal(visibleOf(record({ enabled: false }), here, 'enabled', false), true)
  assert.equal(visibleOf(record({ enabled: true }), here, 'disabled', false), false)
  assert.equal(visibleOf(record({ enabled: true }), here, undefined, true), false)
})

test('a workspace definition is never visible in another workspace', async () => {
  // The definition belongs to A. An agent working in B must not see its tools,
  // even though its global switch is on and B has no override for it: ownership,
  // not the enablement layers, is what forbids it.
  const tools = fakeTools()
  tools.add('mcp__local__search')
  const local = record({ name: 'local', scope: 'workspace', workspaceRoot: '/work/a' })
  const agentB = { id: 'b1', session: { header: { cwd: '/work/b' } }, ctx: { tools } }

  const { runtime } = harness({
    definitions: [local],
    tools,
    // This mirrors the host's rule: layers + pause, and ownership.
    visibleIn: (def, root) => visibleOf(def, root, undefined, false),
    agents: [agentB],
  })
  await runtime.reconcile()

  assert.equal(tools.installed.length, 1, 'B must be denied the workspace-A server')
  assert.deepEqual(tools.installed[0].filter, { deny: ['mcp__local__search'] })
})
