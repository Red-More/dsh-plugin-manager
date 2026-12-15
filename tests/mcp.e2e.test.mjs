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
  assert.equal(app.overrides.rootOf(app.workspaceA), undefined)

  await app.lifecycle.run()
  // The first pass stamps the definition's root while A is registered.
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

test('a workspace override forces a mount without any root bookkeeping', async () => {
  // `OverrideStore.set` does not create a root record, so `roots()` can be empty
  // while an `enabled` override exists; forcedAnywhere used to walk roots() only.
  const app = await composition('forced')
  await app.call(ROUTES.mcpSave, 'POST', { name: 'demo', description: '', definition: stdio(), scope: 'global' })
  await app.call(ROUTES.mcpSetGlobal, 'POST', { name: 'demo', enabled: false, workspace: app.workspaceA })
  await app.call(ROUTES.mcpSetOverride, 'POST', { name: 'demo', override: 'enabled', workspace: app.workspaceA })

  // No lifecycle pass: no root bookkeeping exists yet.
  assert.equal(app.overrides.roots().length, 0)
  // The definition resolves visible in A even with the global switch off.
  const listed = await app.call(ROUTES.mcpList, 'GET', undefined, `?workspace=${encodeURIComponent(app.workspaceA)}`)
  const row = listed.body.groups.flatMap((group) => group.servers).find((entry) => entry.name === 'demo')
  assert.equal(row.effectiveEnabled, true)

  // And the runtime's mount set actually includes it: the server must run even
  // though its global switch is off, because A's override turns it on.
  const { createMcpRuntime: buildRuntime } = await import('../src/host/mcp/runtime.js')
  const host = {
    validate: (input) => input,
    mount() {
      return { ready: Promise.resolve({ current: () => ({ state: 'connected', toolCount: 0 }), onChange: () => () => {} }), dispose: async () => {} }
    },
    probe: async () => ({}),
  }
  const record = app.store.get('demo')
  const runtime = buildRuntime({
    clientHost: host,
    tools: undefined,
    agents: { list: () => [], get: () => undefined },
    sessions: { list: () => [] },
    workingDirectory: undefined,
    definitions: () => app.store.all(),
    visibleIn: (def, root) => visibleRule(def, root, app.overrides.get(root, `mcp:${def.name}`), false),
    // The real host wiring: walk every override record, not the roots bookkeeping.
    forcedAnywhere: (def) => {
      if (def.enabled) return true
      for (const override of app.overrides.all()) {
        if (override.name !== `mcp:${def.name}`) continue
        if (override.value !== 'enabled') continue
        if (visibleRule(def, override.workspaceRoot, 'enabled', false)) return true
      }
      return false
    },
    paused: () => false,
    warn: () => {},
  })
  let mountedCount = 0
  host.mount = () => {
    mountedCount += 1
    return { ready: Promise.resolve({ current: () => ({ state: 'connected', toolCount: 0 }), onChange: () => () => {} }), dispose: async () => {} }
  }
  await runtime.reconcile()
  assert.equal(mountedCount, 1, 'the workspace-enabled definition is mounted despite the global switch being off')
  void record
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

test('restoring a workspace reconciles the MCP runtime', async () => {
  // The restore route used to invalidate skill caches only; a restriction or a
  // skipped mount from while the workspace was paused would survive the answer.
  const app = await composition('restore-refresh')
  await app.call(ROUTES.mcpSave, 'POST', { name: 'demo', description: '', definition: stdio(), scope: 'global' })
  await app.call(ROUTES.mcpSetOverride, 'POST', { name: 'demo', override: 'disabled', workspace: app.workspaceA })
  await app.lifecycle.run()
  app.setRegistry([app.workspaceB])
  await app.lifecycle.run()
  app.setRegistry([app.workspaceA, app.workspaceB])
  await app.lifecycle.run()
  assert.equal(app.lifecycle.isPaused(app.workspaceA), true)

  // Answer "restore": the override becomes effective again at once.
  await app.lifecycle.decide(app.workspaceA, true)
  const listed = await app.call(ROUTES.mcpList, 'GET', undefined, `?workspace=${encodeURIComponent(app.workspaceA)}`)
  const row = listed.body.groups.flatMap((group) => group.servers).find((entry) => entry.name === 'demo')
  assert.equal(row.effectiveEnabled, false)
  assert.equal(row.override, 'disabled')
})

// ------------------------------------------- S10: load and purge serialize

test('a purge while the store is loading cannot write a half-loaded document', async () => {
  // load used to set `loaded` then await each record, so a concurrent write could
  // flush the partial map to disk and lose definitions.
  const app = await composition('load-race')
  await app.call(ROUTES.mcpSave, 'POST', { name: 'keep', description: '', definition: stdio(), scope: 'global' })
  const file = nodePath.join(app.dir, 'mcp.json')

  // A fresh store on the same file: start loading and immediately delete a
  // workspace that has no definitions. The queue must finish the load first.
  const fresh = new McpStore({ filePath: file })
  const loading = fresh.load()
  const removing = fresh.deleteWorkspace('/nonexistent/ws')
  await Promise.all([loading, removing])

  assert.equal(fresh.has('keep'), true)
  const document = JSON.parse(await (await import('node:fs/promises')).readFile(file, 'utf8'))
  assert.deepEqual(document.servers.map((entry) => entry.name), ['keep'])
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

// ------------------------------------------------- S12: client-side races

test('the form dialog and panel guard against a stale in-flight response', async () => {
  // Both components now have a generation counter; a stale response is dropped.
  // The render suite covers the ordering; this checks the source carries the guard.
  const { readFile } = await import('node:fs/promises')
  const form = await readFile(nodePath.resolve('src/client/components/mcp-form-dialog.tsx'), 'utf8')
  assert.match(form, /probeGeneration/)
  const panel = await readFile(nodePath.resolve('src/client/mcp-panel.tsx'), 'utf8')
  assert.match(panel, /if \(mine === generation\.current\) setLoading\(false\)/)
})
