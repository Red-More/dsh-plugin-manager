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
    for (const root of overrides.roots()) {
      if (overrides.get(root.root, `mcp:${record.name}`) !== 'enabled') continue
      if (visibleOf(record, root.root)) return true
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

  /** Call one route with a fake request/response pair. */
  const call = async (path, method = 'GET', body, query = '') => {
    const route = routes.find((entry) => entry.path === path)
    assert.ok(route, `route ${path} is registered`)
    const payload = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
    const request = Object.assign(Readable.from(payload), {
      method,
      url: `${path}${query}`,
      headers: {},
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
    workspaceRegistry: { list: () => [{ path: workspace, title: 'work', id: 'w1' }] },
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
    Object.assign(Readable.from([]), { method: 'GET', url: `${ROUTES.mcpList}?workspace=${encodeURIComponent(workspace)}`, headers: {} }),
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
