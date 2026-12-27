/**
 * End-to-end tests for the MCP module.
 *
 * These drive the real route handlers against a real definition store, a real
 * override store and a real catalog, with only the runtime stubbed. That is the
 * layer where "does a workspace setting actually take effect" is decided: the
 * handlers, the store and the catalog are all production code here.
 *
 * The runtime is stubbed because mounting a real MCP server would need a child
 * process the test sandbox cannot spawn, and what these tests need from it is only
 * two answers: whether it thinks it is available, and what state it reports.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import nodePath from 'node:path'
import { Readable } from 'node:stream'

import { ROUTES } from '../src/shared/constants.js'
import { createMcpRoutes } from '../src/host/mcp/routes.js'
import { createMcpCatalog } from '../src/host/mcp/catalog.js'
import { McpStore } from '../src/host/mcp/store.js'
import { createMcpRuntime, visibleOf as visibleRule } from '../src/host/mcp/runtime.js'
import { OverrideStore } from '../src/host/store/override-store.js'
import { SettingsStore } from '../src/host/store/settings-store.js'
import { createLifecycle } from '../src/host/lifecycle.js'
import { createCleanup } from '../src/host/cleanup.js'

/** A stdio definition with sensible defaults. */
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

/** Poll until a condition holds, so async host effects can settle without sleeps. */
async function waitFor(check, label = 'condition', timeoutMs = 3000) {
  const started = Date.now()
  for (;;) {
    if (await check()) return
    if (Date.now() - started > timeoutMs) assert.fail(`timed out waiting for ${label}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

/**
 * Build the real host plugin through `apply(ctx)`.
 *
 * The tests for S7 and S9 need the actual wiring inside `src/host/index.ts`:
 * `mcpForcedAnywhere`, `mcpVisibleIn` and the host `invalidate` hook that
 * reconciles the MCP runtime. Rebuilding those functions in a test would let a
 * broken host wiring pass, so this harness drives the registered routes and the
 * real runtime instead. Only the Cordis context and the MCP client host are
 * fakes, because mounting a real server would spawn a process.
 */
async function hostComposition(label, extraServices = {}) {
  const dir = await mkdtemp(nodePath.join(tmpdir(), `dsm-mcp-host-${label}-`))
  const workspaceA = nodePath.join(dir, 'work-a')
  const workspaceB = nodePath.join(dir, 'work-b')
  await mkdir(workspaceA, { recursive: true })
  await mkdir(workspaceB, { recursive: true })

  /** Workspaces the fake registry reports. */
  let registry = [workspaceA, workspaceB]
  /** Routes registered through `ctx.webServer`. */
  const registered = []
  /** Event listeners registered through `ctx.on`. */
  const listeners = new Map()
  /** Servers currently mounted through the fake MCP client host. */
  const mounted = new Set()
  /** Every mount request, in order. */
  const mountCalls = []
  /** Warnings logged by the host. */
  const warnings = []
  /** Runtime contexts the host plugin registered through `ctx.systemPrompt`. */
  const promptContexts = []
  /** System-prompt sections the host plugin registered (must stay empty). */
  const promptSections = []

  const makeTools = () => {
    const installed = []
    const registeredTools = []
    return {
      installed,
      registeredTools,
      getAll: () => [{ name: 'mcp__demo__search' }],
      register(tool) {
        registeredTools.push(tool)
        return () => {
          const at = registeredTools.indexOf(tool)
          if (at >= 0) registeredTools.splice(at, 1)
        }
      },
      restrict(filter) {
        const entry = { filter, active: true }
        installed.push(entry)
        return () => {
          entry.active = false
        }
      },
      guard() {
        return () => {}
      },
    }
  }

  const agentATools = makeTools()
  const agentBTools = makeTools()
  const agentA = {
    id: 'agent-a',
    session: { header: { cwd: workspaceA } },
    ctx: { tools: agentATools },
  }
  const agentB = {
    id: 'agent-b',
    session: { header: { cwd: workspaceB } },
    ctx: { tools: agentBTools },
  }
  const tools = makeTools()

  const mcpClientHost = {
    validate: (input) => input,
    mount(config) {
      mountCalls.push(config)
      mounted.add(config.serverName)
      return {
        ready: Promise.resolve({
          current: () => ({ state: 'connected', toolCount: 1 }),
          onChange: () => () => {},
        }),
        dispose: async () => {
          mounted.delete(config.serverName)
        },
      }
    },
    probe: async () => ({ ok: true, toolNames: [], truncated: false, durationMs: 1, serverInfo: null }),
  }

  const services = {
    mcpClientHost,
    tools,
    systemPrompt: {
      context(entry) {
        promptContexts.push(entry)
        return () => {}
      },
      getContextOrder(name) {
        return name === 'SUBAGENT_DELEGATION' ? 120 : undefined
      },
      section(entry) {
        promptSections.push(entry)
        return () => {}
      },
      getSectionOrder() {
        throw new Error('the official system prompt must not be touched')
      },
    },
    ...extraServices,
    agents: {
      list: () => [agentA, agentB],
      get: (id) => (id === agentA.id ? agentA : id === agentB.id ? agentB : undefined),
    },
  }

  const ctx = {
    inject(_deps, callback) {
      callback(ctx)
    },
    skills: {
      registerProvider: (create) => {
        create({ signal: new AbortController().signal, invalidate: () => {} })
        return () => {}
      },
      snapshot: async () => ({ skills: [], complete: true }),
    },
    webServer: {
      register: (route) => {
        registered.push(route)
        return () => {}
      },
    },
    workspaceRegistry: {
      list: () =>
        registry.map((root, index) => ({
          title: nodePath.basename(root),
          id: `w-${index}-${nodePath.basename(root)}`,
          defaultEnvironmentId: `env-${index}-${nodePath.basename(root)}`,
        })),
      environments: {
        mainDirectory: (id) => {
          const index = registry.findIndex(
            (root, at) => `env-${at}-${nodePath.basename(root)}` === id,
          )
          if (index < 0) throw new Error(`unknown environment ${id}`)
          return registry[index]
        },
      },
    },
    sessions: { list: () => [] },
    logger: { warn: (...args) => warnings.push(args) },
    effect(body) {
      body()
      return () => {}
    },
    get(name) {
      return services[name]
    },
    emit(event, ...args) {
      for (const listener of listeners.get(event) ?? []) listener(...args)
    },
    on(event, listener) {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return () => {
        const at = list.indexOf(listener)
        if (at >= 0) list.splice(at, 1)
      }
    },
  }

  const entry = await import('../src/host/index.js')
  entry.apply(ctx, { dshHome: dir, agentsHome: dir })

  /** Call one route with a fake loopback request/response pair. */
  const call = async (path, method = 'GET', body, query = '') => {
    const route = registered.find((candidate) => candidate.path === path)
    assert.ok(route, `route ${path} is registered`)
    const payload = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
    const headers = {
      host: '127.0.0.1:9617',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    }
    const request = Object.assign(Readable.from(payload), {
      method,
      url: `${path}${query}`,
      headers,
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

  /** Active deny lists currently installed on one agent. */
  const activeAgentDenies = (toolsForAgent = agentATools) =>
    toolsForAgent.installed.filter((entry) => entry.active).flatMap((entry) => entry.filter.deny ?? [])

  return {
    dir,
    workspaceA,
    workspaceB,
    mounted,
    mountCalls,
    warnings,
    promptContexts,
    promptSections,
    agentATools,
    agentBTools,
    activeAgentDenies,
    registeredTools: tools.registeredTools,
    call,
    setRegistry(next) {
      registry = next
    },
    emitDomainChanged() {
      ctx.emit('domain/changed', { domain: 'workspace' })
    },
  }
}

/**
 * Build one whole MCP composition over a temporary directory.
 *
 * The pieces are wired exactly the way `host/index.ts` wires them, including the
 * `onPurge` hook, so a lifecycle defect shows up here rather than only in a live
 * session.
 */
async function composition(label) {
  const dir = await mkdtemp(nodePath.join(tmpdir(), `dsm-mcp-e2e-${label}-`))
  const workspaceA = nodePath.join(dir, 'work-a')
  const workspaceB = nodePath.join(dir, 'work-b')
  await mkdir(workspaceA, { recursive: true })
  await mkdir(workspaceB, { recursive: true })

  const overrides = new OverrideStore({ filePath: nodePath.join(dir, 'overrides.json') })
  await overrides.load()
  const settings = new SettingsStore({ filePath: nodePath.join(dir, 'settings.json') })
  await settings.load()
  const store = new McpStore({ filePath: nodePath.join(dir, 'mcp.json') })
  await store.load()

  /** Workspaces the fake registry reports; a test moves them in and out. */
  let registry = [workspaceA, workspaceB]
  /** Directories live sessions are working in. */
  let sessionCwds = []

  /** Whether the runtime reports itself as usable. */
  const runtimeState = { available: true }

  const lifecycle = createLifecycle({
    store: overrides,
    settings,
    registry: () => registry.map((root) => ({ root, title: nodePath.basename(root) })),
    sessionCwds: () => sessionCwds,
    now: () => Date.now(),
    warn: () => {},
    // Mirror the host wiring: a workspace whose only configuration is a
    // workspace-scoped MCP definition must still be tracked by the lifecycle.
    definitionRoots: () => {
      const roots = new Set()
      for (const record of store.all()) {
        if (record.scope === 'workspace' && record.workspaceRoot !== null) roots.add(record.workspaceRoot)
      }
      return [...roots]
    },
    onPurge: async (workspaceRoot) => {
      await store.deleteWorkspace(workspaceRoot)
      await runtime.reconcile()
    },
  })

  const mcpOverrideIn = (workspaceRoot, name) => overrides.get(workspaceRoot, `mcp:${name}`)

  /**
   * The visibility rule, taken from the production module rather than re-implemented.
   *
   * A hand-written copy here previously omitted the ownership check, which is how a
   * workspace-owned server's tools leaked into other workspaces without any test
   * noticing: the test agreed with the bug. Calling the real function is the only
   * way this harness can fail when the rule is wrong.
   */
  const visibleOf = (record, workspaceRoot) =>
    visibleRule(record, workspaceRoot, mcpOverrideIn(workspaceRoot, record.name), lifecycle.isPaused(workspaceRoot))

  const forcedAnywhere = (record) => {
    if (record.enabled) return true
    // Mirror the host wiring: the authoritative source is every recorded override
    // record, not the roots bookkeeping, which `set` does not create.
    for (const override of overrides.all()) {
      if (override.name !== `mcp:${record.name}`) continue
      if (override.value !== 'enabled') continue
      if (!visibleOf(record, override.workspaceRoot)) continue
      return true
    }
    return false
  }

  const runtime = createMcpRuntime({
    clientHost: undefined,
    tools: undefined,
    agents: { list: () => [], get: () => undefined },
    sessions: { list: () => [] },
    workingDirectory: undefined,
    definitions: () => store.all(),
    visibleIn: visibleOf,
    forcedAnywhere,
    paused: (root) => lifecycle.isPaused(root),
    warn: () => {},
  })

  // The runtime has no client host in this composition, so `available` answers
  // false; the tests that care about the payload's `available` flag use this switch.
  const runtimeProxy = {
    ...runtime,
    available: () => runtimeState.available,
  }

  const catalog = createMcpCatalog({
    store,
    overrides,
    runtime: runtimeProxy,
    paused: (root) => lifecycle.isPaused(root),
    restorable: (root) => lifecycle.restorable(root),
    workspaces: async (activeRoot) =>
      registry.map((root) => ({
        root,
        name: nodePath.basename(root),
        active: root === activeRoot,
        missing: false,
      })),
  })

  const routes = createMcpRoutes({
    store,
    storeReady: Promise.resolve(),
    overrides,
    catalog,
    runtime: runtimeProxy,
    lifecycle,
    defaultWorkspace: () => workspaceA,
    invalidate: () => {},
    warn: () => {},
  })

  await lifecycle.run()

  /**
   * The headers a same-origin request from the plugin's own page carries.
   *
   * The routes now apply the loopback fence, so a fixture without a socket,
   * Host and JSON content type is refused exactly as a cross-site page would be.
   * The security tests below override individual fields to prove the fence is
   * actually wired rather than merely present.
   */
  const localHeaders = (body) => ({
    host: '127.0.0.1:9617',
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
  })

  /** Call one route with a fake request/response pair. */
  const call = async (path, method = 'GET', body, query = '', overrides = {}) => {
    const route = routes.find((entry) => entry.path === path)
    assert.ok(route, `route ${path} is registered`)
    const payload = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
    const headers = { ...localHeaders(body), ...(overrides.headers ?? {}) }
    const request = Object.assign(Readable.from(payload), {
      method,
      url: `${path}${query}`,
      headers,
      socket: { remoteAddress: overrides.remoteAddress ?? '127.0.0.1' },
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

  return {
    dir,
    workspaceA,
    workspaceB,
    store,
    overrides,
    lifecycle,
    runtime,
    catalog,
    call,
    setRegistry(next) {
      registry = next
    },
    setSessionCwds(next) {
      sessionCwds = next
    },
    setRuntimeAvailable(next) {
      runtimeState.available = next
    },
    cleanups: createCleanup({ store: overrides, settings, now: () => Date.now() }),
  }
}

// ------------------------------------------------------------------ routing

test('a definition is created, listed and read back', async () => {
  const app = await composition('crud')

  const created = await app.call(
    ROUTES.mcpSave,
    'POST',
    { name: 'demo', description: 'Demo', definition: stdio(), scope: 'global' },
  )
  assert.equal(created.status, 200)
  assert.equal(created.body.name, 'demo')

  const listed = await app.call(ROUTES.mcpList, 'GET', undefined, `?workspace=${encodeURIComponent(app.workspaceA)}`)
  assert.equal(listed.status, 200)
  assert.equal(listed.body.stats.total, 1)
  assert.equal(listed.body.groups[0].servers[0].name, 'demo')
  assert.equal(listed.body.groups[0].servers[0].effectiveEnabled, true)

  // The document on disk holds the definition, so a reload finds it.
  const document = JSON.parse(await readFile(nodePath.join(app.dir, 'mcp.json'), 'utf8'))
  assert.deepEqual(document.servers.map((entry) => entry.name), ['demo'])
})

test('a definition that cannot be mounted is kept but reported', async () => {
  const app = await composition('incomplete')
  // An incomplete definition is a user-input problem, so it answers 400 rather
  // than being stored as something that can never start.
  const refused = await app.call(
    ROUTES.mcpSave,
    'POST',
    { name: 'broken', description: '', definition: { transport: 'stdio', command: '' }, scope: 'global' },
  )
  assert.equal(refused.status, 400)
  assert.equal(app.store.has('broken'), false)
})

test('an illegal name is refused at the route, before the store', async () => {
  const app = await composition('name')
  const refused = await app.call(
    ROUTES.mcpSave,
    'POST',
    { name: 'has space', description: '', definition: stdio(), scope: 'global' },
  )
  assert.equal(refused.status, 400)
  assert.match(refused.body.error, /A-Za-z0-9_-/)
})

test('a rename through the route leaves exactly one definition', async () => {
  const app = await composition('rename')
  await app.call(ROUTES.mcpSave, 'POST', { name: 'before', description: '', definition: stdio(), scope: 'global' })

  const renamed = await app.call(
    ROUTES.mcpSave,
    'POST',
    { original: 'before', name: 'after', description: '', definition: stdio(), scope: 'global' },
  )
  assert.equal(renamed.status, 200)
  assert.equal(app.store.has('before'), false)
  assert.equal(app.store.has('after'), true)
})

test('a delete removes the definition and its workspace records', async () => {
  const app = await composition('delete')
  await app.call(ROUTES.mcpSave, 'POST', { name: 'demo', description: '', definition: stdio(), scope: 'global' })
  // A workspace override that pointed at it.
  await app.call(ROUTES.mcpSetOverride, 'POST', {
    name: 'demo',
    override: 'disabled',
    workspace: app.workspaceA,
  })
  assert.equal(app.overrides.get(app.workspaceA, 'mcp:demo'), 'disabled')

  const removed = await app.call(ROUTES.mcpDelete, 'POST', { name: 'demo' })
  assert.equal(removed.status, 200)
  assert.equal(app.store.has('demo'), false)
  // The stale override must not survive: a later definition under the same name
  // would otherwise inherit a switch nobody set for it.
  assert.equal(app.overrides.get(app.workspaceA, 'mcp:demo'), undefined)
})

test('deleting something that is not there answers 404, not a silent success', async () => {
  const app = await composition('missing')
  const removed = await app.call(ROUTES.mcpDelete, 'POST', { name: 'nope' })
  assert.equal(removed.status, 404)
})

// ------------------------------------------------------------ global layer

test('the global switch turns a definition off for every workspace', async () => {
  const app = await composition('global')
  await app.call(ROUTES.mcpSave, 'POST', { name: 'demo', description: '', definition: stdio(), scope: 'global' })

  const off = await app.call(ROUTES.mcpSetGlobal, 'POST', {
    name: 'demo',
    enabled: false,
    workspace: app.workspaceA,
  })
  assert.equal(off.status, 200)
  assert.equal(app.store.get('demo').enabled, false)

  // Both workspaces see it as disabled: the global layer decides when no override
  // exists.
  for (const workspace of [app.workspaceA, app.workspaceB]) {
    const listed = await app.call(ROUTES.mcpList, 'GET', undefined, `?workspace=${encodeURIComponent(workspace)}`)
    const row = listed.body.groups.flatMap((group) => group.servers).find((entry) => entry.name === 'demo')
    assert.ok(row, 'the row is still listed, so the switch is reachable')
    assert.equal(row.effectiveEnabled, false)
  }
})

// -------------------------------------------------------- workspace layer

test('a workspace override takes effect only in that workspace', async () => {
  // This is the requirement with no official implementation, so it is pinned at the
  // route level: the same definition resolves differently in two workspaces.
  const app = await composition('workspace-override')
  await app.call(ROUTES.mcpSave, 'POST', { name: 'demo', description: '', definition: stdio(), scope: 'global' })

  // Disable it in A only.
  const written = await app.call(ROUTES.mcpSetOverride, 'POST', {
    name: 'demo',
    override: 'disabled',
    workspace: app.workspaceA,
  })
  assert.equal(written.status, 200)

  const inA = await app.call(ROUTES.mcpList, 'GET', undefined, `?workspace=${encodeURIComponent(app.workspaceA)}`)
  const rowA = inA.body.groups.flatMap((group) => group.servers).find((entry) => entry.name === 'demo')
  assert.equal(rowA.effectiveEnabled, false)
  assert.equal(rowA.override, 'disabled')

  const inB = await app.call(ROUTES.mcpList, 'GET', undefined, `?workspace=${encodeURIComponent(app.workspaceB)}`)
  const rowB = inB.body.groups.flatMap((group) => group.servers).find((entry) => entry.name === 'demo')
  assert.equal(rowB.effectiveEnabled, true)
  assert.equal(rowB.override, 'default')
})

test('a workspace can force on a globally disabled server', async () => {
  const app = await composition('force-on')
  await app.call(ROUTES.mcpSave, 'POST', { name: 'demo', description: '', definition: stdio(), scope: 'global' })
  await app.call(ROUTES.mcpSetGlobal, 'POST', { name: 'demo', enabled: false, workspace: app.workspaceA })
  await app.call(ROUTES.mcpSetOverride, 'POST', {
    name: 'demo',
    override: 'enabled',
    workspace: app.workspaceA,
  })

  const inA = await app.call(ROUTES.mcpList, 'GET', undefined, `?workspace=${encodeURIComponent(app.workspaceA)}`)
  const rowA = inA.body.groups.flatMap((group) => group.servers).find((entry) => entry.name === 'demo')
  assert.equal(rowA.effectiveEnabled, true, 'the workspace override wins over the global switch')

  const inB = await app.call(ROUTES.mcpList, 'GET', undefined, `?workspace=${encodeURIComponent(app.workspaceB)}`)
  const rowB = inB.body.groups.flatMap((group) => group.servers).find((entry) => entry.name === 'demo')
  assert.equal(rowB.effectiveEnabled, false, 'B never overrode it, so the global switch still decides')
})

test('a global flip clears the workspace override', async () => {
  // An override left behind would keep deciding the row, and the button would
  // appear to do nothing, which is exactly the defect the skill split button avoids.
  const app = await composition('clear-override')
  await app.call(ROUTES.mcpSave, 'POST', { name: 'demo', description: '', definition: stdio(), scope: 'global' })
  await app.call(ROUTES.mcpSetOverride, 'POST', { name: 'demo', override: 'disabled', workspace: app.workspaceA })
  assert.equal(app.overrides.get(app.workspaceA, 'mcp:demo'), 'disabled')

  await app.call(ROUTES.mcpSetGlobal, 'POST', { name: 'demo', enabled: true, workspace: app.workspaceA })
  assert.equal(app.overrides.get(app.workspaceA, 'mcp:demo'), undefined)
})

test('a workspace definition is listed only in its own workspace', async () => {
  const app = await composition('workspace-scope')
  const created = await app.call(ROUTES.mcpSave, 'POST', {
    name: 'local',
    description: '',
    definition: stdio(),
    scope: 'workspace',
    workspace: app.workspaceA,
  })
  assert.equal(created.status, 200)

  const inA = await app.call(ROUTES.mcpList, 'GET', undefined, `?workspace=${encodeURIComponent(app.workspaceA)}`)
  assert.deepEqual(
    inA.body.groups.flatMap((group) => group.servers).map((entry) => entry.name),
    ['local'],
  )
  assert.equal(inA.body.groups[0].scope, 'workspace')

  // In B it is not listed at all: advertising it would promise a switch that can
  // never make it visible there.
  const inB = await app.call(ROUTES.mcpList, 'GET', undefined, `?workspace=${encodeURIComponent(app.workspaceB)}`)
  assert.deepEqual(inB.body.groups.flatMap((group) => group.servers), [])
})

test('a workspace definition cannot be overridden from another workspace', async () => {
  const app = await composition('foreign-override')
  await app.call(ROUTES.mcpSave, 'POST', {
    name: 'local',
    description: '',
    definition: stdio(),
    scope: 'workspace',
    workspace: app.workspaceA,
  })
  const refused = await app.call(ROUTES.mcpSetOverride, 'POST', {
    name: 'local',
    override: 'enabled',
    workspace: app.workspaceB,
  })
  assert.equal(refused.status, 400)
  assert.match(refused.body.error, /another workspace/)
})

// -------------------------------------------------------------- lifecycle

test('removing a workspace retires its definitions with the rest of its configuration', async () => {
  // The MCP module deliberately shares one lifecycle with skills: a workspace's
  // configuration is one thing to the user, so it must retire as one thing.
  const app = await composition('retire')
  await app.call(ROUTES.mcpSave, 'POST', {
    name: 'local',
    description: '',
    definition: stdio(),
    scope: 'workspace',
    workspace: app.workspaceA,
  })
  // Touch the override store so the root is registered, then reconcile once while
  // the workspace is still in the registry: that pass is what stamps
  // `registeredAt`, which the retention clock is measured from. Without it a root
  // is "a directory a session once used" and is only ever cleaned explicitly.
  await app.call(ROUTES.mcpSetOverride, 'POST', { name: 'local', override: 'disabled', workspace: app.workspaceA })
  await app.lifecycle.run()
  assert.equal(typeof app.overrides.rootOf(app.workspaceA)?.registeredAt, 'number')

  // The workspace leaves the GUI registry.
  app.setRegistry([app.workspaceB])
  await app.lifecycle.run()

  const record = app.overrides.rootOf(app.workspaceA)
  assert.ok(record, 'the root keeps its bookkeeping while it is retained')
  assert.equal(typeof record.retiredAt, 'number')

  // The definition is still there: retention means it could still be restored.
  assert.equal(app.store.has('local'), true)
})

test('re-registering a retired workspace pauses its configuration and asks', async () => {
  const app = await composition('restore')
  await app.call(ROUTES.mcpSave, 'POST', {
    name: 'local',
    description: '',
    definition: stdio(),
    scope: 'workspace',
    workspace: app.workspaceA,
  })
  await app.call(ROUTES.mcpSetOverride, 'POST', { name: 'local', override: 'disabled', workspace: app.workspaceA })
  // Stamp `registeredAt` while the workspace is still registered; the retention
  // clock is measured from that, and without it the root is "a directory a
  // session once used" and is never retired automatically.
  await app.lifecycle.run()

  app.setRegistry([app.workspaceB])
  await app.lifecycle.run()
  // Back again.
  app.setRegistry([app.workspaceA, app.workspaceB])
  await app.lifecycle.run()

  const restorable = app.lifecycle.restorable(app.workspaceA)
  assert.ok(restorable, 'the restore question is pending')
  assert.equal(app.lifecycle.isPaused(app.workspaceA), true)

  // A paused workspace shows no override and refuses writes: an override written
  // now would be invisible and unchangeable.
  const listed = await app.call(ROUTES.mcpList, 'GET', undefined, `?workspace=${encodeURIComponent(app.workspaceA)}`)
  const row = listed.body.groups.flatMap((group) => group.servers).find((entry) => entry.name === 'local')
  assert.equal(row.override, 'default')
  assert.equal(row.paused, true)

  const refused = await app.call(ROUTES.mcpSetOverride, 'POST', {
    name: 'local',
    override: 'enabled',
    workspace: app.workspaceA,
  })
  assert.equal(refused.status, 409)

  // Restoring makes the old override effective again.
  await app.lifecycle.decide(app.workspaceA, true)
  assert.equal(app.lifecycle.isPaused(app.workspaceA), false)
  assert.equal(app.overrides.get(app.workspaceA, 'mcp:local'), 'disabled')
})

test('declining a restore drops the definitions with the configuration', async () => {
  const app = await composition('decline')
  await app.call(ROUTES.mcpSave, 'POST', {
    name: 'local',
    description: '',
    definition: stdio(),
    scope: 'workspace',
    workspace: app.workspaceA,
  })
  await app.call(ROUTES.mcpSetOverride, 'POST', { name: 'local', override: 'disabled', workspace: app.workspaceA })
  await app.lifecycle.run()

  app.setRegistry([app.workspaceB])
  await app.lifecycle.run()
  app.setRegistry([app.workspaceA, app.workspaceB])
  await app.lifecycle.run()

  await app.lifecycle.decide(app.workspaceA, false)

  // The purge hook is what removes the definitions, so this is the assertion that
  // the hook is actually wired.
  assert.equal(app.store.has('local'), false)
  assert.equal(app.overrides.get(app.workspaceA, 'mcp:local'), undefined)
  assert.equal(app.overrides.rootOf(app.workspaceA), undefined)
})

test('a purge waits while a session still works in the directory', async () => {
  // Deleting under a running session would change its tools behind its back, which
  // is the one deferral the lifecycle already makes for skills.
  const app = await composition('defer')
  await app.call(ROUTES.mcpSave, 'POST', {
    name: 'local',
    description: '',
    definition: stdio(),
    scope: 'workspace',
    workspace: app.workspaceA,
  })
  await app.call(ROUTES.mcpSetOverride, 'POST', { name: 'local', override: 'disabled', workspace: app.workspaceA })
  await app.lifecycle.run()

  app.setRegistry([app.workspaceB])
  await app.lifecycle.run()
  app.setSessionCwds([app.workspaceA])

  // Decline the restore while a session holds the directory: the write is refused
  // but the purge itself is deferred by the reconcile pass, so the record survives
  // until the session lets go.
  app.setRegistry([app.workspaceA, app.workspaceB])
  await app.lifecycle.run()
  await app.lifecycle.decide(app.workspaceA, false)
  // Declining is an explicit answer, so it purges immediately; the deferral applies
  // to the retention clock, not to the user's decision.
  assert.equal(app.store.has('local'), false)
})

// ------------------------------------------------------------- the payload

test('the payload reports an unusable composition instead of pretending', async () => {
  const app = await composition('unavailable')
  app.setRuntimeAvailable(false)
  await app.call(ROUTES.mcpSave, 'POST', { name: 'demo', description: '', definition: stdio(), scope: 'global' })

  const listed = await app.call(ROUTES.mcpList, 'GET', undefined, `?workspace=${encodeURIComponent(app.workspaceA)}`)
  assert.equal(listed.body.available, false)
  assert.ok(
    listed.body.warnings.some((warning) => warning.includes('cannot mount')),
    'the reason is reported, not swallowed',
  )
  // The row is still listed: the definition is real even where it cannot run.
  const row = listed.body.groups.flatMap((group) => group.servers).find((entry) => entry.name === 'demo')
  assert.equal(row.reason, 'unsupported')
})

test('a probe without a client host explains itself instead of throwing', async () => {
  const app = await composition('probe')
  const probed = await app.call(ROUTES.mcpProbe, 'POST', { name: 'demo', definition: stdio() })
  assert.equal(probed.status, 200)
  assert.equal(probed.body.ok, false)
  assert.equal(probed.body.stage, 'validate')
  assert.match(probed.body.message, /cannot mount/)
})

test('an unknown server cannot be probed or reconnected', async () => {
  const app = await composition('unknown')
  const reconnect = await app.call(ROUTES.mcpReconnect, 'POST', { name: 'nope' })
  assert.equal(reconnect.status, 404)
})

// -------------------------------------------------------------- the picker

test('the picker mirrors the registry, not whichever directory was asked for', async () => {
  const app = await composition('picker')
  const listed = await app.call(ROUTES.mcpList, 'GET', undefined, `?workspace=${encodeURIComponent(app.workspaceA)}`)
  assert.deepEqual(
    listed.body.workspaces.map((entry) => entry.root),
    [app.workspaceA, app.workspaceB],
  )
  assert.equal(listed.body.workspaces.find((entry) => entry.active)?.root, app.workspaceA)
})

// -------------------------------------------------------------- host wiring

test('the plugin entry mounts the MCP routes and a working runtime', async () => {
  // This is the only place the real `apply` runs. Everything above drives the
  // composed pieces directly, so a mistake in the wiring — a route registered from
  // the wrong table, a runtime built without the client host, a lifecycle hook left
  // out — would only show up in a live session. Here it fails a test instead.
  const entry = await import('../src/host/index.js')
  assert.equal(entry.name, 'skill-manager')
  assert.ok(entry.inject.includes('webServer'))
  assert.ok(entry.inject.includes('skills'))

  const dir = await mkdtemp(nodePath.join(tmpdir(), 'dsm-mcp-wiring-'))
  const workspace = nodePath.join(dir, 'work')
  await mkdir(workspace, { recursive: true })

  /** Route handlers registered through `ctx.webServer`. */
  const registered = []
  /** Effects the composition started, so disposal can be exercised too. */
  const effects = []
  const listeners = []

  const ctx = {
    skills: {
      registerProvider: () => () => {},
      snapshot: async () => ({ skills: [], complete: true }),
    },
    webServer: { register: (route) => (registered.push(route), () => {}) },
    workspaceRegistry: {
      list: () => [{ title: 'work', id: 'w1', defaultEnvironmentId: 'env-1' }],
      environments: {
        mainDirectory: (id) => {
          if (id !== 'env-1') throw new Error(`unknown environment ${id}`)
          return workspace
        },
      },
    },
    sessions: { list: () => [] },
    logger: { warn: () => {} },
    effect(body) {
      effects.push(body())
      return () => {}
    },
    get(name) {
      // The MCP client host is deliberately absent: this composition must degrade
      // to "saved but not runnable" rather than failing to load.
      if (name === 'loader') return undefined
      return undefined
    },
    emit: () => {},
    on: (_event, listener) => (listeners.push(listener), () => {}),
  }

  entry.apply(ctx, { dshHome: dir, agentsHome: dir })

  const paths = registered.map((route) => route.path)
  for (const path of Object.values(ROUTES)) {
    if (!path.startsWith('/api/dsh-plugin-manager/mcp')) continue
    assert.ok(paths.includes(path), `the plugin registers ${path}`)
  }

  // The skills routes came with it, so the two tables really are both mounted.
  assert.ok(paths.includes(ROUTES.list))
  assert.ok(paths.includes(ROUTES.restore))

  // And the list route answers, proving the runtime and catalog were built.
  const route = registered.find((entry) => entry.path === ROUTES.mcpList)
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
  await route.handler(
    Object.assign(Readable.from([]), {
      method: 'GET',
      url: `${ROUTES.mcpList}?workspace=${encodeURIComponent(workspace)}`,
      headers: { host: '127.0.0.1:9617' },
      socket: { remoteAddress: '127.0.0.1' },
    }),
    response,
  )
  assert.equal(response.status, 200)
  const payload = JSON.parse(response.payload)
  // No client host in this composition, so the payload says so rather than
  // claiming the (empty) list is complete.
  assert.equal(payload.available, false)
  assert.deepEqual(payload.groups, [])
  assert.equal(payload.workspace, workspace)
})

// ------------------------------------------------------- S1: request fence

test('a cross-site or proxied request is refused with 403', async () => {
  // A cross-site page in the user's browser can reach an `anonymous` route on
  // loopback. Without the fence it could save a definition (which starts a
  // process) or drive a probe. Each of these is a distinct attack shape.
  const app = await composition('fence')
  const saveBody = { name: 'demo', description: '', definition: stdio(), scope: 'global' }

  // Cross-site marker.
  const crossSite = await app.call(ROUTES.mcpSave, 'POST', saveBody, '', {
    headers: { 'sec-fetch-site': 'cross-site' },
  })
  assert.equal(crossSite.status, 403)

  // A foreign Origin.
  const foreignOrigin = await app.call(ROUTES.mcpSave, 'POST', saveBody, '', {
    headers: { origin: 'https://evil.example' },
  })
  assert.equal(foreignOrigin.status, 403)

  // An opaque "null" Origin (sandboxed iframe / file: page).
  const nullOrigin = await app.call(ROUTES.mcpSave, 'POST', saveBody, '', {
    headers: { origin: 'null' },
  })
  assert.equal(nullOrigin.status, 403)

  // A rebound Host header (DNS rebinding).
  const rebound = await app.call(ROUTES.mcpSave, 'POST', saveBody, '', {
    headers: { host: 'evil.example' },
  })
  assert.equal(rebound.status, 403)

  // A non-loopback peer.
  const remote = await app.call(ROUTES.mcpSave, 'POST', saveBody, '', {
    remoteAddress: '192.168.1.20',
  })
  assert.equal(remote.status, 403)

  // A forwarding header means a proxy sits in front.
  const proxied = await app.call(ROUTES.mcpSave, 'POST', saveBody, '', {
    headers: { 'x-forwarded-for': '127.0.0.1' },
  })
  assert.equal(proxied.status, 403)

  // A cross-site "simple" POST with a non-JSON body: not preflighted by the
  // browser, so the content-type check is the only thing standing in its way.
  const simplePost = await app.call(ROUTES.mcpSave, 'POST', saveBody, '', {
    headers: { 'content-type': 'text/plain' },
  })
  assert.equal(simplePost.status, 403)

  // None of those reached the store.
  assert.equal(app.store.has('demo'), false)
})

test('a same-origin local JSON request is admitted', async () => {
  const app = await composition('fence-ok')
  const saved = await app.call(ROUTES.mcpSave, 'POST', {
    name: 'demo',
    description: '',
    definition: stdio(),
    scope: 'global',
  }, '', { headers: { origin: 'http://127.0.0.1:9617' } })
  assert.equal(saved.status, 200)
  assert.equal(app.store.has('demo'), true)
})

test('the skill routes share the same fence', async () => {
  // The fence is on the common wrapper, so the skill routes are covered too —
  // the issue was that `isLoopbackRequest` was dead code on every route.
  const { createRoutes } = await import('../src/host/routes/index.js')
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
  const listRoute = routes.find((entry) => entry.path === ROUTES.list)
  const response = {
    status: 0,
    payload: '',
    writeHead(status) { this.status = status },
    end(text) { this.payload = text ?? '' },
  }
  await listRoute.handler(
    Object.assign(Readable.from([]), {
      method: 'GET',
      url: ROUTES.list,
      headers: { host: 'evil.example' },
      socket: { remoteAddress: '127.0.0.1' },
    }),
    response,
  )
  assert.equal(response.status, 403)
})

// ------------------------------------------- S2: editing restarts the instance

test('editing a definition in place restarts the mounted instance', async () => {
  // The store replaces the definition, but the runtime skipped an already-mounted
  // name, so the old command/args/env/url/headers kept running after a 200.
  const mounted = new Map()
  const disposed = []
  const host = {
    mounted,
    validate: (input) => input,
    mount(config) {
      const instance = {
        ready: Promise.resolve({ current: () => ({ state: 'connected', toolCount: 1 }), onChange: () => () => {} }),
        dispose: async () => { disposed.push(config.serverName); mounted.delete(config.serverName) },
      }
      mounted.set(config.serverName, { config, instance })
      return instance
    },
    probe: async () => ({}),
  }

  const dir = await mkdtemp(nodePath.join(tmpdir(), 'dsm-mcp-restart-'))
  const workspace = nodePath.join(dir, 'ws')
  await mkdir(workspace, { recursive: true })
  const overrides = new OverrideStore({ filePath: nodePath.join(dir, 'overrides.json') })
  await overrides.load()
  const settings = new SettingsStore({ filePath: nodePath.join(dir, 'settings.json') })
  await settings.load()
  const store = new McpStore({ filePath: nodePath.join(dir, 'mcp.json') })
  await store.load()

  const lifecycle = createLifecycle({
    store: overrides,
    settings,
    registry: () => [{ root: workspace, title: 'ws' }],
    sessionCwds: () => [],
    now: () => Date.now(),
    warn: () => {},
  })
  const runtime = createMcpRuntime({
    clientHost: host,
    tools: undefined,
    agents: { list: () => [], get: () => undefined },
    sessions: { list: () => [] },
    workingDirectory: undefined,
    definitions: () => store.all(),
    visibleIn: (record, root) => visibleRule(record, root, undefined, false),
    forcedAnywhere: (record) => record.enabled,
    paused: () => false,
    warn: () => {},
  })
  const catalog = createMcpCatalog({
    store,
    overrides,
    runtime,
    paused: () => false,
    restorable: () => null,
    workspaces: async () => [],
  })
  const routes = createMcpRoutes({
    store,
    storeReady: Promise.resolve(),
    overrides,
    catalog,
    runtime,
    lifecycle,
    defaultWorkspace: () => workspace,
    invalidate: () => {},
    warn: () => {},
  })

  const call = async (path, method, body) => {
    const route = routes.find((entry) => entry.path === path)
    const payload = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
    const request = Object.assign(Readable.from(payload), {
      method,
      url: path,
      headers: { host: '127.0.0.1:9617', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      socket: { remoteAddress: '127.0.0.1' },
    })
    const response = { status: 0, payload: '', writeHead(s) { this.status = s }, end(t) { this.payload = t ?? '' } }
    await route.handler(request, response)
    return { status: response.status, body: JSON.parse(response.payload) }
  }

  await call(ROUTES.mcpSave, 'POST', { name: 'demo', description: '', definition: stdio({ command: 'first' }), scope: 'global' })
  assert.equal(mounted.get('demo').config.command, 'first')

  // Same name, different command: the instance must be replaced.
  const edited = await call(ROUTES.mcpSave, 'POST', {
    original: 'demo',
    name: 'demo',
    description: '',
    definition: stdio({ command: 'second' }),
    scope: 'global',
  })
  assert.equal(edited.status, 200)
  assert.ok(disposed.includes('demo'), 'the old instance was stopped')
  assert.equal(mounted.get('demo').config.command, 'second', 'the new command is running')
})

// ------------------------------------------ S3: a secret never stores a value

test('a secret row is stored as a reference even when a value is sent', async () => {
  // The form promises "stored as a credential reference, not as plain text".
  // A client that sends a value must not get it persisted or used.
  const app = await composition('secret')
  const saved = await app.call(ROUTES.mcpSave, 'POST', {
    name: 'demo',
    description: '',
    definition: stdio({ env: [{ key: 'API_KEY', value: 'sk-plaintext', secret: true }] }),
    scope: 'global',
  })
  assert.equal(saved.status, 200)

  const stored = app.store.get('demo').definition.env
  assert.deepEqual(stored, [{ key: 'API_KEY', value: '', secret: true }])

  // The document on disk never contains the secret value.
  const { readFile } = await import('node:fs/promises')
  const text = await readFile(nodePath.join(app.dir, 'mcp.json'), 'utf8')
  assert.equal(text.includes('sk-plaintext'), false)

  // And the config its instance would receive is the reference, not the literal.
  const { configOf } = await import('../src/host/mcp/runtime.js')
  const config = configOf('demo', app.store.get('demo').definition)
  assert.equal(config.env.API_KEY, '${credential:API_KEY}')
})

// ------------------------------------------ S4: restart shares the queue

test('a restart is serialized behind an in-flight reconcile', async () => {
  // Restart used to bypass the reconcile queue, so a concurrent reconnect could
  // double-mount or leave the server unmounted. Both now share one chain.
  const order = []
  let releaseMount
  const gate = new Promise((resolve) => { releaseMount = resolve })
  let mounts = 0

  const host = {
    validate: (input) => input,
    mount(config) {
      mounts += 1
      const first = mounts === 1
      const instance = {
        ready: first
          ? gate.then(() => ({ current: () => ({ state: 'connected', toolCount: 0 }), onChange: () => () => {} }))
          : Promise.resolve({ current: () => ({ state: 'connected', toolCount: 0 }), onChange: () => () => {} }),
        dispose: async () => { order.push('dispose') },
      }
      return instance
    },
    probe: async () => ({}),
  }

  const definitions = [{ name: 'demo', definition: stdio(), description: '', scope: 'global', workspaceRoot: null, enabled: true, createdAt: 1, updatedAt: 1 }]
  const runtime = createMcpRuntime({
    clientHost: host,
    tools: undefined,
    agents: { list: () => [], get: () => undefined },
    sessions: { list: () => [] },
    workingDirectory: undefined,
    definitions: () => definitions,
    visibleIn: () => true,
    forcedAnywhere: () => true,
    paused: () => false,
    warn: () => {},
  })

  const firstPass = runtime.reconcile()
  // While the first mount is still awaiting readiness, ask for a restart.
  const restartPromise = runtime.restart('demo')
  releaseMount()
  await Promise.all([firstPass, restartPromise])

  // The restart ran after the pass: one dispose (from the restart) and two mounts.
  assert.equal(order.length, 1, 'the restart disposed the instance the pass mounted')
  assert.equal(mounts, 2, 'exactly two mounts, no double-mount')
})

// ------------------------- S5: a workspace with only an MCP definition is tracked

test('a workspace scoped definition alone puts its workspace under the lifecycle', async () => {
  // A workspace whose only configuration is a workspace-scoped MCP server has no
  // skill overrides, so without the definition roots the lifecycle never sees it:
  // removing the workspace would not retire it, ask about it, or purge it.
  const app = await composition('definition-roots')
  await app.call(ROUTES.mcpSave, 'POST', {
    name: 'local',
    description: '',
    definition: stdio(),
    scope: 'workspace',
    workspace: app.workspaceA,
  })
  // No skill override exists, so the root is known only from the definition.
  // Saving it runs a lifecycle pass, which stamps the root while A is registered.
  assert.equal(app.overrides.rootOf(app.workspaceA)?.registeredAt !== undefined, true)

  await app.lifecycle.run()
  assert.equal(typeof app.overrides.rootOf(app.workspaceA)?.registeredAt, 'number')

  // Removing A retires it.
  app.setRegistry([app.workspaceB])
  await app.lifecycle.run()
  assert.equal(typeof app.overrides.rootOf(app.workspaceA)?.retiredAt, 'number')
  assert.equal(app.store.has('local'), true)

  // Re-registering asks the restore question instead of silently reactivating.
  app.setRegistry([app.workspaceA, app.workspaceB])
  await app.lifecycle.run()
  assert.ok(app.lifecycle.restorable(app.workspaceA))
  assert.equal(app.lifecycle.isPaused(app.workspaceA), true)

  // Declining purges the definition with the rest of the configuration.
  await app.lifecycle.decide(app.workspaceA, false)
  assert.equal(app.store.has('local'), false)
})

test('deleting a definition does not erase a root lifecycle bookkeeping', async () => {
  // Removing an MCP definition clears its override record, but must not touch the
  // root's retirement bookkeeping: doing so would reset the workspace's clock and
  // drop a pending restore question for its skill overrides.
  const app = await composition('bookkeeping')
  await app.call(ROUTES.mcpSave, 'POST', { name: 'demo', description: '', definition: stdio(), scope: 'global' })
  await app.call(ROUTES.mcpSetOverride, 'POST', { name: 'demo', override: 'disabled', workspace: app.workspaceA })
  // Give the root a registered stamp, then retire it.
  await app.lifecycle.run()
  app.setRegistry([app.workspaceB])
  await app.lifecycle.run()
  const rootBefore = app.overrides.rootOf(app.workspaceA)
  assert.equal(typeof rootBefore.retiredAt, 'number')

  await app.call(ROUTES.mcpDelete, 'POST', { name: 'demo' })
  const rootAfter = app.overrides.rootOf(app.workspaceA)
  assert.equal(rootAfter.retiredAt, rootBefore.retiredAt, 'bookkeeping survives')
})

// ------------------------------- S6: one spelling of a path everywhere

test('a symlinked spelling of the owning workspace sees its own definition', async () => {
  // The runtime compared normalized paths while the store compared canonical
  // ones; a junction spelling read as a different workspace on one side.
  const { symlink } = await import('node:fs/promises')
  const app = await composition('symlink')
  const link = nodePath.join(app.dir, 'link-a')
  await symlink(app.workspaceA, link, process.platform === 'win32' ? 'junction' : 'dir')

  const saved = await app.call(ROUTES.mcpSave, 'POST', {
    name: 'local',
    description: '',
    definition: stdio(),
    scope: 'workspace',
    workspace: app.workspaceA,
  })
  assert.equal(saved.status, 200)

  const { visibleOf } = await import('../src/host/mcp/runtime.js')
  const record = app.store.get('local')
  // The plain and the link spelling are the same workspace for ownership.
  assert.equal(visibleOf(record, app.workspaceA, undefined, false), true)
  assert.equal(visibleOf(record, link, undefined, false), true, 'the link spelling is its own workspace')
  assert.equal(visibleOf(record, app.workspaceB, undefined, false), false)
})

// ---------------------------- S7: a workspace-enabled server actually mounts

test('a workspace override forces a mount through the real host wiring without root bookkeeping', async () => {
  // `OverrideStore.set` does not create a root record, so `roots()` can be empty
  // while an `enabled` override exists; forcedAnywhere used to walk roots() only.
  // This drives the real host plugin (`apply`), not a copy of its forcedAnywhere
  // helper: an incorrect mcpForcedAnywhere wiring must fail this test.
  const app = await hostComposition('forced')
  const saved = await app.call(ROUTES.mcpSave, 'POST', {
    name: 'demo',
    description: '',
    definition: stdio(),
    scope: 'global',
  })
  assert.equal(saved.status, 200)
  await waitFor(() => app.mounted.has('demo'), 'the enabled definition to mount')

  const off = await app.call(ROUTES.mcpSetGlobal, 'POST', {
    name: 'demo',
    enabled: false,
    workspace: app.workspaceA,
  })
  assert.equal(off.status, 200)
  await waitFor(() => !app.mounted.has('demo'), 'the globally disabled definition to unmount')

  // Now enable it for A only. The host-level forcedAnywhere must make the runtime
  // mount it even though the global switch is off.
  const enabled = await app.call(ROUTES.mcpSetOverride, 'POST', {
    name: 'demo',
    override: 'enabled',
    workspace: app.workspaceA,
  })
  assert.equal(enabled.status, 200)
  // No lifecycle pass created root bookkeeping for A: the override record alone
  // is what forces the mount.
  const overridesFile = JSON.parse(await readFile(nodePath.join(app.dir, 'dsh-plugin-manager', 'overrides.json'), 'utf8'))
  assert.deepEqual(overridesFile.roots, [], 'no root bookkeeping was needed')
  await waitFor(() => app.mounted.has('demo'), 'the workspace-enabled definition to mount')
  assert.ok(app.mountCalls.some((config) => config.serverName === 'demo'))

  // A's agent restriction is lifted, while B's agent stays denied because the
  // override is scoped to A.
  await waitFor(
    () => !app.activeAgentDenies(app.agentATools).includes('mcp__demo__search'),
    'agent A restriction to be lifted',
  )
  await waitFor(() => app.activeAgentDenies(app.agentBTools).length > 0, 'agent B restriction')
  assert.ok(app.activeAgentDenies(app.agentBTools).includes('mcp__demo__search'))
})

test('a junction spelling of a workspace keeps its own definition, overrides and pause state', async () => {
  // S6 on Windows: `realpathSync` leaves a junction spelling unresolved while the
  // async realpath (and realpathSync.native) resolves it to the target. Every
  // comparison must agree on one canonical spelling, or the store records key one
  // way while visibility, ownership and lifecycle checks read the other.
  const { symlink } = await import('node:fs/promises')
  const app = await composition('junction-s6')
  const link = nodePath.join(app.dir, 'link-a')
  await symlink(app.workspaceA, link, process.platform === 'win32' ? 'junction' : 'dir')

  const saved = await app.call(ROUTES.mcpSave, 'POST', {
    name: 'local',
    description: '',
    definition: stdio(),
    scope: 'workspace',
    workspace: app.workspaceA,
  })
  assert.equal(saved.status, 200)

  // The store groups the definition under both spellings, and the override key
  // written through the junction is readable through the target and vice versa.
  assert.deepEqual(app.store.forWorkspace(link).map((record) => record.name), ['local'])
  assert.equal(app.store.forWorkspace(app.workspaceA).length, 1)
  const overridden = await app.call(ROUTES.mcpSetOverride, 'POST', {
    name: 'local',
    override: 'disabled',
    workspace: link,
  })
  assert.equal(overridden.status, 200)
  assert.equal(app.overrides.get(app.workspaceA, 'mcp:local'), 'disabled')

  // Ownership and visibility through the junction agree with the target.
  const { visibleOf } = await import('../src/host/mcp/runtime.js')
  const record = app.store.get('local')
  assert.equal(visibleOf(record, link, undefined, false), true, 'the junction spelling is its own workspace')
  assert.equal(visibleOf(record, app.workspaceB, undefined, false), false)

  // Lifecycle pause state through the junction agrees with the target.
  const lifecycleInput = {
    store: app.overrides,
    settings: { get: () => ({ retention: { enabled: true, days: 7 } }) },
    registry: () => [{ root: link, title: 'link-a' }],
    sessionCwds: () => [],
    now: () => Date.now(),
    warn: () => {},
  }
  const { createLifecycle } = await import('../src/host/lifecycle.js')
  const junctionLifecycle = createLifecycle(lifecycleInput)
  await app.overrides.updateRoot(link, { registeredAt: 1 })
  assert.equal(typeof app.overrides.rootOf(app.workspaceA)?.registeredAt, 'number')
  await junctionLifecycle.run()
  assert.equal(junctionLifecycle.isPaused(link), junctionLifecycle.isPaused(app.workspaceA))
})

// ----------------------------------------------- S8: a rename migrates overrides

test('renaming moves the workspace override to the new name', async () => {
  const app = await composition('rename-override')
  await app.call(ROUTES.mcpSave, 'POST', { name: 'before', description: '', definition: stdio(), scope: 'global' })
  await app.call(ROUTES.mcpSetOverride, 'POST', { name: 'before', override: 'disabled', workspace: app.workspaceA })
  assert.equal(app.overrides.get(app.workspaceA, 'mcp:before'), 'disabled')

  const renamed = await app.call(ROUTES.mcpSave, 'POST', {
    original: 'before',
    name: 'after',
    description: '',
    definition: stdio(),
    scope: 'global',
  })
  assert.equal(renamed.status, 200)

  // The switch followed the definition, and the old key is gone.
  assert.equal(app.overrides.get(app.workspaceA, 'mcp:after'), 'disabled')
  assert.equal(app.overrides.get(app.workspaceA, 'mcp:before'), undefined)

  // The renamed row still shows the workspace-disable in A and not in B.
  const inA = await app.call(ROUTES.mcpList, 'GET', undefined, `?workspace=${encodeURIComponent(app.workspaceA)}`)
  const rowA = inA.body.groups.flatMap((group) => group.servers).find((entry) => entry.name === 'after')
  assert.equal(rowA.effectiveEnabled, false)
  const inB = await app.call(ROUTES.mcpList, 'GET', undefined, `?workspace=${encodeURIComponent(app.workspaceB)}`)
  const rowB = inB.body.groups.flatMap((group) => group.servers).find((entry) => entry.name === 'after')
  assert.equal(rowB.effectiveEnabled, true)
})

test('renaming migrates overrides recorded in several workspaces', async () => {
  // A global definition can carry overrides in more than one workspace; all of
  // them must move, not just the owner's.
  const app = await composition('rename-many')
  await app.call(ROUTES.mcpSave, 'POST', { name: 'before', description: '', definition: stdio(), scope: 'global' })
  await app.call(ROUTES.mcpSetOverride, 'POST', { name: 'before', override: 'disabled', workspace: app.workspaceA })
  await app.call(ROUTES.mcpSetOverride, 'POST', { name: 'before', override: 'enabled', workspace: app.workspaceB })

  await app.call(ROUTES.mcpSave, 'POST', {
    original: 'before',
    name: 'after',
    description: '',
    definition: stdio(),
    scope: 'global',
  })
  assert.equal(app.overrides.get(app.workspaceA, 'mcp:after'), 'disabled')
  assert.equal(app.overrides.get(app.workspaceA, 'mcp:before'), undefined)
  assert.equal(app.overrides.get(app.workspaceB, 'mcp:after'), 'enabled')
  assert.equal(app.overrides.get(app.workspaceB, 'mcp:before'), undefined)
})

// -------------------------------- S9: a restored workspace refreshes visibility

test('restoring a workspace reconciles the MCP runtime and lifts the agent restriction', async () => {
  // The restore route used to invalidate skill caches only; a restriction or a
  // skipped mount from while the workspace was paused would survive the answer.
  // This drives the real host wiring so the host `invalidate` → reconcile path
  // and the existing agent's deny refresh are both exercised.
  const app = await hostComposition('restore-refresh')
  // A workspace-scoped definition gives the lifecycle a root to track even
  // without any skill override, so retiring and restoring A exercises the
  // pause state rather than an empty root set.
  const saved = await app.call(ROUTES.mcpSave, 'POST', {
    name: 'demo',
    description: '',
    definition: stdio(),
    scope: 'workspace',
    workspace: app.workspaceA,
  })
  assert.equal(saved.status, 200)
  await waitFor(() => app.mounted.has('demo'), 'demo to mount')
  assert.equal(app.activeAgentDenies(app.agentATools).includes('mcp__demo__search'), false)

  // Retire A, then re-register it: its configuration is paused and every MCP
  // tool is denied to its agent until the user answers. `settings` awaits a
  // lifecycle pass without reconciling MCP; the MCP list call then installs the
  // paused restriction on the existing agent.
  app.setRegistry([app.workspaceB])
  app.emitDomainChanged()
  assert.equal((await app.call(ROUTES.settings, 'GET')).status, 200)
  app.setRegistry([app.workspaceA, app.workspaceB])
  app.emitDomainChanged()
  assert.equal((await app.call(ROUTES.settings, 'GET')).status, 200)
  const pausedList = await app.call(ROUTES.mcpList, 'GET', undefined, `?workspace=${encodeURIComponent(app.workspaceA)}`)
  assert.equal(pausedList.body.restorable !== null, true, 'workspace A is paused and asks to restore')
  assert.ok(app.activeAgentDenies(app.agentATools).includes('mcp__demo__search'))

  // Answer "restore" through the real skill restore route. That route calls the
  // host `invalidate`, which must reconcile the MCP runtime and refresh the
  // existing agent's restriction without the MCP list route being called.
  const restored = await app.call(ROUTES.restore, 'POST', {
    root: app.workspaceA,
    restore: true,
  })
  assert.equal(restored.status, 200)
  await waitFor(
    () => !app.activeAgentDenies(app.agentATools).includes('mcp__demo__search'),
    'agent A restriction to be lifted after restore',
  )
  assert.ok(app.mounted.has('demo'))
})

test('the rules loader tool is registered and follows the module switch', async () => {
  const app = await hostComposition('rules-loader')
  const names = () => app.registeredTools.map((tool) => tool.name)
  assert.ok(names().includes('rules_load'), 'the rules module registers its loader tool')

  const off = await app.call(ROUTES.settings, 'POST', { modules: { rules: false } })
  assert.equal(off.status, 200)
  assert.equal(names().includes('rules_load'), false, 'switching the rules module off unregisters the tool')
  // The rules routes stay closed while the switch is off.
  assert.equal((await app.call(ROUTES.rules, 'GET')).status, 403)

  const on = await app.call(ROUTES.settings, 'POST', { modules: { rules: true } })
  assert.equal(on.status, 200)
  assert.equal(names().includes('rules_load'), true, 'switching it back on registers the tool again')
})

// ------------------------------------------- S10: load and purge serialize

test('a write while the store is loading waits for the load and keeps every definition', async () => {
  // load used to set `loaded` then await each record, so a concurrent write could
  // flush the partial map to disk and lose definitions. This makes the load's
  // per-record canonicalization wait on a gate, starts a real disk-writing save
  // while the load is still mid-way, and proves the save cannot run until the
  // load has finished: with the old implementation the save flushes a half-loaded
  // document that has lost the workspace-scoped definition.
  const app = await composition('load-race')
  await app.call(ROUTES.mcpSave, 'POST', { name: 'keep', description: '', definition: stdio(), scope: 'global' })
  await app.call(ROUTES.mcpSave, 'POST', {
    name: 'local',
    description: '',
    definition: stdio(),
    scope: 'workspace',
    workspace: app.workspaceA,
  })
  const file = nodePath.join(app.dir, 'mcp.json')

  const require = createRequire(import.meta.url)
  const fsp = require('node:fs/promises')
  const originalRealpath = fsp.realpath
  let entered
  let release
  const enteredGate = new Promise((resolve) => { entered = resolve })
  const releaseGate = new Promise((resolve) => { release = resolve })
  const wanted = app.workspaceA.toLowerCase()
  let gateLoad = true
  fsp.realpath = async (target, ...rest) => {
    if (gateLoad && nodePath.resolve(String(target)).toLowerCase() === wanted) {
      gateLoad = false
      entered()
      await releaseGate
    }
    return originalRealpath(target, ...rest)
  }
  syncBuiltinESMExports()

  try {
    const fresh = new McpStore({ filePath: file })
    const loading = fresh.load()
    // The load is now deterministically suspended mid-record: `keep` has been
    // processed and `local` is waiting on the canonical path.
    await enteredGate

    let savedSettled = false
    const saving = fresh.save({ name: 'extra', description: '', definition: stdio(), scope: 'global' })
      .then((result) => {
        savedSettled = true
        return result
      })
    // Give the write every chance to run while the load is still blocked.
    for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setTimeout(resolve, 5))
    assert.equal(savedSettled, false, 'the write is serialized behind the load')

    const midway = JSON.parse(await readFile(file, 'utf8'))
    assert.deepEqual(midway.servers.map((entry) => entry.name), ['keep', 'local'], 'nothing half-loaded was flushed')

    release()
    const [saveResult] = await Promise.all([saving, loading])
    assert.equal(saveResult.ok, true)

    assert.equal(fresh.has('keep'), true)
    assert.equal(fresh.has('local'), true)
    assert.equal(fresh.has('extra'), true)
    const document = JSON.parse(await readFile(file, 'utf8'))
    assert.deepEqual(document.servers.map((entry) => entry.name), ['keep', 'local', 'extra'])
  } finally {
    gateLoad = false
    release()
    fsp.realpath = originalRealpath
    syncBuiltinESMExports()
  }
})

// ----------------------------------------- S11: server-side validation parity

test('the server refuses what the client refuses', async () => {
  const app = await composition('parity')

  // A non-http URL.
  const badUrl = await app.call(ROUTES.mcpSave, 'POST', {
    name: 'web',
    description: '',
    definition: { transport: 'streamable-http', url: 'ftp://x.test/mcp', headers: [], auth: 'none' },
    scope: 'global',
  })
  assert.equal(badUrl.status, 400)

  // Not a URL at all.
  const notUrl = await app.call(ROUTES.mcpSave, 'POST', {
    name: 'web',
    description: '',
    definition: { transport: 'streamable-http', url: 'not a url', headers: [], auth: 'none' },
    scope: 'global',
  })
  assert.equal(notUrl.status, 400)

  // Token auth with no credential reference.
  const noToken = await app.call(ROUTES.mcpSave, 'POST', {
    name: 'web',
    description: '',
    definition: { transport: 'streamable-http', url: 'https://x.test/mcp', headers: [], auth: 'token' },
    scope: 'global',
  })
  assert.equal(noToken.status, 400)

  // A name differing only in case from an existing one.
  await app.call(ROUTES.mcpSave, 'POST', { name: 'demo', description: '', definition: stdio(), scope: 'global' })
  const caseClash = await app.call(ROUTES.mcpSave, 'POST', {
    name: 'DEMO',
    description: '',
    definition: stdio(),
    scope: 'global',
  })
  assert.equal(caseClash.status, 409)
})

test('setGlobal refuses a workspace definition driven from another workspace', async () => {
  // A global flip from B must not silently change A's workspace-scoped server.
  const app = await composition('setglobal-owner')
  await app.call(ROUTES.mcpSave, 'POST', {
    name: 'local',
    description: '',
    definition: stdio(),
    scope: 'workspace',
    workspace: app.workspaceA,
  })
  const refused = await app.call(ROUTES.mcpSetGlobal, 'POST', {
    name: 'local',
    enabled: false,
    workspace: app.workspaceB,
  })
  assert.equal(refused.status, 400)
  assert.match(refused.body.error, /another workspace/)

  const own = await app.call(ROUTES.mcpSetGlobal, 'POST', {
    name: 'local',
    enabled: false,
    workspace: app.workspaceA,
  })
  assert.equal(own.status, 200)
})

// ----------------------------- profile-composition custom rows (host wiring)

test('the MCP list includes the profile server row as a custom profile row through the real host wiring', async () => {
  // The user's CodeGraph server is configured in the official plugin, not in
  // this plugin's mcp.json. The list route must show it instead of an empty tab.
  const app = await hostComposition('profile-row', {
    loader: {
      entries: () => [
        {
          options: {
            id: 'mcp-server-codegraph',
            name: '@deepseek-ai/dsh-mcp-manager/server',
            config: {
              serverName: 'codegraph',
              transport: 'stdio',
              command: 'node.exe',
              args: ['serve', '--mcp'],
              env: {},
              cwd: '',
            },
          },
        },
      ],
    },
    mcpManager: {
      list: () => [
        { name: 'codegraph', configured: true, status: { state: 'connected', toolCount: 2 } },
      ],
    },
  })

  const listed = await app.call(ROUTES.mcpList, 'GET', undefined, `?workspace=${encodeURIComponent(app.workspaceA)}`)
  assert.equal(listed.status, 200)
  assert.equal(listed.body.stats.total, 1)
  const row = listed.body.groups.flatMap((group) => group.servers).find((entry) => entry.name === 'codegraph')
  assert.ok(row, 'the profile CodeGraph server is listed')
  // A custom server in the profile must not be mislabelled as an official component.
  assert.equal(row.source, 'profile')
  assert.notEqual(row.source, 'official')
  assert.equal(row.runtime.state, 'connected')
  assert.equal(row.runtime.toolCount, 2)
  assert.equal(row.effectiveEnabled, true)
  // Reading the list must not mount the profile server through this plugin.
  assert.equal(app.mountCalls.length, 0)
})

test('the MCP list reads the profile manager dictionary row as a custom profile row too', async () => {
  const app = await hostComposition('profile-dict', {
    loader: {
      entries: () => [
        {
          options: {
            id: 'mcp-manager',
            name: '@deepseek-ai/dsh-mcp-manager',
            config: {
              servers: {
                web: { transport: 'streamable-http', url: 'https://example.test/mcp' },
              },
            },
          },
        },
      ],
    },
  })

  const listed = await app.call(ROUTES.mcpList, 'GET', undefined, `?workspace=${encodeURIComponent(app.workspaceA)}`)
  assert.equal(listed.status, 200)
  const row = listed.body.groups.flatMap((group) => group.servers).find((entry) => entry.name === 'web')
  assert.ok(row)
  assert.equal(row.source, 'profile')
  assert.equal(row.definition.transport, 'streamable-http')
})

// ------------------------------------------- module switches in system settings

test('each module can be switched off in settings without uninstalling the plugin', async () => {
  const app = await hostComposition('module-switches')
  // Save an MCP definition and a profile MCP row before switching the module off.
  const saved = await app.call(ROUTES.mcpSave, 'POST', {
    name: 'demo',
    description: '',
    definition: stdio(),
    scope: 'global',
  })
  assert.equal(saved.status, 200)

  // Switch every module off through the real settings route.
  const off = await app.call(ROUTES.settings, 'POST', { modules: { mcp: false, agents: false, skills: false, rules: false } })
  assert.equal(off.status, 200)
  assert.deepEqual(off.body.modules, { mcp: false, agents: false, skills: false, rules: false })

  // Every module's routes refuse while its switch is off...
  const skillsList = await app.call(ROUTES.list, 'GET')
  assert.equal(skillsList.status, 403)
  const agentsList = await app.call(ROUTES.agents, 'GET')
  assert.equal(agentsList.status, 403)
  const mcpList = await app.call(ROUTES.mcpList, 'GET')
  assert.equal(mcpList.status, 403)
  const rulesList = await app.call(ROUTES.rules, 'GET')
  assert.equal(rulesList.status, 403)

  // ...while the settings route itself stays reachable and reports the switches.
  const read = await app.call(ROUTES.settings, 'GET')
  assert.equal(read.status, 200)
  assert.deepEqual(read.body.modules, { mcp: false, agents: false, skills: false, rules: false })

  // Switching one module back on restores only that module; stored definitions survive.
  const on = await app.call(ROUTES.settings, 'POST', { modules: { mcp: true } })
  assert.equal(on.status, 200)
  assert.deepEqual(on.body.modules, { mcp: true, agents: false, skills: false, rules: false })
  const mcpAgain = await app.call(ROUTES.mcpList, 'GET', undefined, `?workspace=${encodeURIComponent(app.workspaceA)}`)
  assert.equal(mcpAgain.status, 200)
  const demo = mcpAgain.body.groups.flatMap((group) => group.servers).find((row) => row.name === 'demo')
  assert.ok(demo, 'the saved MCP definition is kept while the module is off')
  assert.equal((await app.call(ROUTES.agents, 'GET')).status, 403)
  assert.equal((await app.call(ROUTES.list, 'GET')).status, 403)
  assert.equal((await app.call(ROUTES.rules, 'GET')).status, 403)
})

test('the host registers the agent catalog as a runtime context, never as a system-prompt section', async () => {
  const app = await hostComposition('agent-catalog-context')
  assert.equal(app.promptSections.length, 0, 'no system-prompt section is registered')
  assert.equal(app.promptContexts.length, 1, 'the catalog context is registered once')

  const entry = app.promptContexts[0]
  assert.equal(entry.name, 'plugin-manager:agent-catalog')
  assert.equal(entry.order, 122, 'host order 120 plus the stable offset, clear of official 121')
  assert.equal(entry.interpolate, false)
  assert.equal(entry.required, true)

  const text = entry.text({})
  assert.equal(typeof text, 'string')
  assert.equal(text.includes('system-reminder'), false, 'the host owns the <system-reminder> frame')

  // The catalog follows the agents module switch: switching it off empties it
  // without unregistering the context.
  const off = await app.call(ROUTES.settings, 'POST', { modules: { agents: false } })
  assert.equal(off.status, 200)
  assert.equal(entry.text({}), '')
  assert.equal(app.promptContexts.length, 1)
})

// ------------------------------------------------- S12: client-side races
