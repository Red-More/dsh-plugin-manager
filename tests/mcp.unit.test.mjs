/**
 * Unit tests for the official-sync MCP frontend: the local copy of the
 * official server-form conversion, the JSON document validation, and the
 * browser controller that follows the official Remote streams.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  applySecretValues,
  credentialRef,
  draftFromEntry,
  editorJsonForDraft,
  editorJsonForRow,
  emptyDraft,
  entryFromDraft,
  entryRefs,
  formatJsonPath,
  formatMcpJsonText,
  holdsExpression,
  MCP_JSON_EXAMPLES,
  MCP_JSON_NEW_TEMPLATE,
  missingSecretProblems,
  ownedRefs,
  validateDraft,
  validateDraftForSave,
  validateMcpJson,
} from '../src/shared/mcp-json.js'
import { McpSyncController } from '../src/client/mcp-controller.js'
import { bindMcpRemotes } from '../src/client/mcp-remotes.js'

const JSON_CTX = { takenNames: [], otherRaws: [] }

function problemCodes(result) {
  return result.ok ? [] : result.problems.map((problem) => problem.code)
}

// ------------------------------------------------------------ official form

test('credential references normalize like the official form', () => {
  assert.equal(credentialRef('demo', 'TOKEN'), 'MCP_DEMO_TOKEN')
  assert.equal(credentialRef('my-server', 'ENV_x-api'), 'MCP_MY_SERVER_ENV_X_API')
  assert.equal(credentialRef('a-b', ''), credentialRef('a_b', ''))
})

test('draftFromEntry and entryFromDraft round-trip a stdio entry with preserved fields', () => {
  const raw = {
    serverName: 'demo',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', 'demo-mcp'],
    env: { API_KEY: '${credential:MCP_DEMO_ENV_API_KEY}' },
    cwd: '/tmp/work',
    toolLoading: 'on-demand',
    startupTimeoutMs: 30000,
  }
  const draft = draftFromEntry('demo', raw)
  assert.equal(draft.transport, 'stdio')
  assert.deepEqual(draft.env, [{ key: 'API_KEY', value: '', secret: true, ref: 'MCP_DEMO_ENV_API_KEY' }])
  const { entry, secrets } = entryFromDraft(draft, raw)
  assert.deepEqual(entry, raw)
  assert.deepEqual(secrets, [])
  assert.equal(validateDraft(draft, [], raw).length, 0)
})

test('a bearer header becomes token auth and round-trips through the entry', () => {
  const raw = {
    serverName: 'api',
    transport: 'streamable-http',
    url: 'https://mcp.example.com/mcp',
    headers: {
      'X-Trace': 'on',
      Authorization: 'Bearer ${credential:MCP_API_TOKEN}',
    },
  }
  const draft = draftFromEntry('api', raw)
  assert.equal(draft.auth, 'token')
  assert.equal(draft.tokenRef, 'MCP_API_TOKEN')
  assert.deepEqual(draft.headers, [{ key: 'X-Trace', value: 'on', secret: false }])
  const { entry } = entryFromDraft(draft, raw)
  assert.deepEqual(entry, raw)
})

test('an OAuth entry keeps its grant metadata and client fields', () => {
  const raw = {
    serverName: 'demo-oauth',
    transport: 'streamable-http',
    url: 'https://mcp.example.com/mcp',
    headers: { 'X-Trace': 'on' },
    oauth: {
      credentialKey: 'mcp-client/custom',
      clientId: 'old-client',
      scope: 'read',
      requestTimeoutMs: 1000,
    },
  }
  const draft = draftFromEntry('demo-oauth', raw)
  assert.equal(draft.auth, 'oauth')
  assert.equal(draft.clientId, 'old-client')
  assert.equal(draft.scope, 'read')
  const { entry } = entryFromDraft({ ...draft, clientId: 'new-client', scope: 'read write' }, raw)
  assert.deepEqual(entry.oauth, {
    credentialKey: 'mcp-client/custom',
    requestTimeoutMs: 1000,
    clientId: 'new-client',
    scope: 'read write',
  })
})

test('holdsExpression finds a nested __jsExpr and entryRefs scans templates', () => {
  assert.equal(holdsExpression({ a: [{ __jsExpr: '1 + 1' }] }), true)
  assert.equal(holdsExpression({ a: [{ __jsExpr: 1 }] }), false)
  const raw = {
    serverName: 'x',
    transport: 'streamable-http',
    url: 'https://example.com/${credential:URL_KEY}',
    headers: { 'X-Key': '${credential:HEADER_KEY}' },
    toolLoading: 'eager',
  }
  assert.deepEqual(entryRefs(raw).sort(), ['HEADER_KEY', 'URL_KEY'])
  assert.deepEqual(ownedRefs('x', raw), [])
  assert.deepEqual(ownedRefs('x', { env: { A: '${credential:MCP_X_ENV_A}' } }), ['MCP_X_ENV_A'])
})

test('official draft validation mirrors names, keys, URL, and auth conflicts', () => {
  const base = {
    ...emptyDraft(),
    name: 'demo',
    transport: 'streamable-http',
    url: 'https://example.com/mcp',
    auth: 'oauth',
    oauth: undefined,
  }
  assert.deepEqual(validateDraft({ ...base, name: 'bad name' }, []), ['name-invalid'])
  assert.deepEqual(validateDraft({ ...base, name: 'demo' }, ['DEMO']), ['name-taken'])
  assert.deepEqual(validateDraft({ ...base, command: '', transport: 'stdio' }, []), ['command-missing'])
  assert.deepEqual(validateDraft({ ...base, url: 'ftp://example.com' }, []), ['url-invalid'])
  assert.deepEqual(
    validateDraft({ ...base, auth: 'token', token: '', tokenRef: undefined }, []),
    ['token-missing'],
  )
  assert.deepEqual(validateDraft({ ...base, name: 'Demo', auth: 'oauth' }, []), ['name-oauth'])
  assert.deepEqual(
    validateDraft({
      ...base,
      auth: 'oauth',
      headers: [{ key: 'authorization', value: 'x', secret: false }],
    }, []),
    ['authorization-header'],
  )
  assert.deepEqual(
    validateDraft({
      ...base,
      env: [
        { key: 'A', value: '', secret: true, ref: 'EMPTY_REF' },
        { key: 'B', value: '', secret: true },
      ],
      transport: 'stdio',
      command: 'npx',
    }, []),
    ['row-secret-missing'],
  )
  assert.ok(validateDraft({
    ...base,
    headers: [
      { key: 'X-Api-Key', value: '', secret: true },
      { key: 'x_api_key', value: '', secret: true, ref: 'OTHER' },
    ],
  }, []).includes('row-key-duplicate'))
  assert.deepEqual(validateDraft({ ...base, headers: [{ key: '__jsExpr', value: '', secret: false }] }, []), ['row-key-reserved'])
})

// --------------------------------------------------------------- JSON text

test('the new-server JSON template is syntactically valid and reports its empty fields', () => {
  assert.ok(formatMcpJsonText(MCP_JSON_NEW_TEMPLATE) !== undefined)
  const result = validateMcpJson(MCP_JSON_NEW_TEMPLATE, JSON_CTX)
  assert.equal(result.ok, false)
  const codes = problemCodes(result)
  assert.ok(codes.includes('mcp.problem.name-invalid'))
  assert.ok(codes.includes('mcp.problem.url-invalid'))
})

test('JSON syntax errors carry a line and column', () => {
  const trailing = validateMcpJson('{\n  "serverName": "x",\n}', JSON_CTX)
  assert.equal(trailing.ok, false)
  assert.equal(trailing.problems[0].code, 'mcp.problem.syntax-unexpected-token')
  assert.equal(trailing.problems[0].line, 3)
  assert.equal(trailing.problems[0].column, 1)
  assert.equal(trailing.problems[0].args.token, '}')

  const unterminated = validateMcpJson('{"serverName": "x}', JSON_CTX)
  assert.equal(unterminated.problems[0].code, 'mcp.problem.syntax-unterminated-string')

  const duplicate = validateMcpJson('{"serverName":"a","serverName":"b"}', JSON_CTX)
  assert.equal(duplicate.problems[0].code, 'mcp.problem.syntax-duplicate-key')
  assert.equal(duplicate.problems[0].args.key, 'serverName')
  assert.equal(duplicate.problems[0].line, 1)

  const empty = validateMcpJson('   \n', JSON_CTX)
  assert.equal(empty.problems[0].code, 'mcp.problem.json-empty')
  const tooLong = validateMcpJson('x'.repeat(64 * 1024 + 1), JSON_CTX)
  assert.equal(tooLong.problems[0].code, 'mcp.problem.json-too-long')
})

test('a new stdio server requires the derived secret reference and a value for it', () => {
  const text = JSON.stringify({
    serverName: 'demo',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', 'demo-mcp'],
    env: { API_KEY: '${credential:MCP_DEMO_ENV_API_KEY}' },
  })
  const before = validateMcpJson(text, JSON_CTX)
  assert.equal(before.ok, true)
  assert.equal(before.slots.length, 1)
  assert.deepEqual(
    { ...before.slots[0], line: undefined, column: undefined },
    {
      ref: 'MCP_DEMO_ENV_API_KEY',
      kind: 'env',
      key: 'API_KEY',
      stored: false,
      derived: true,
      path: '$.env.API_KEY',
      line: undefined,
      column: undefined,
    },
  )
  assert.equal(before.slots[0].line, 1)
  assert.equal(typeof before.slots[0].column, 'number')
  assert.equal(missingSecretProblems(before.slots, {}).length, 1)
  assert.equal(missingSecretProblems(before.slots, { MCP_DEMO_ENV_API_KEY: 's3cret' }).length, 0)

  const filled = applySecretValues(before.draft, before.slots, { MCP_DEMO_ENV_API_KEY: 's3cret' })
  assert.deepEqual(filled.env, [{ key: 'API_KEY', value: 's3cret', secret: true }])
  const saved = entryFromDraft(filled, {})
  assert.equal(saved.entry.env.API_KEY, '${credential:MCP_DEMO_ENV_API_KEY}')
  assert.deepEqual(saved.secrets, [{ ref: 'MCP_DEMO_ENV_API_KEY', value: 's3cret' }])
  assert.ok(!JSON.stringify(saved.entry).includes('s3cret'))
})

test('a new HTTP server derives its token reference from the name', () => {
  const text = JSON.stringify({
    serverName: 'api',
    transport: 'streamable-http',
    url: 'https://mcp.example.com/mcp',
    headers: { Authorization: 'Bearer ${credential:MCP_API_TOKEN}' },
  })
  const result = validateMcpJson(text, JSON_CTX)
  assert.equal(result.ok, true)
  assert.deepEqual(result.slots.map((slot) => [slot.kind, slot.ref, slot.stored]), [['token', 'MCP_API_TOKEN', false]])
  const filled = applySecretValues(result.draft, result.slots, { MCP_API_TOKEN: 'tok-123' })
  assert.equal(filled.auth, 'token')
  assert.equal(filled.token, 'tok-123')
  assert.equal(filled.tokenRef, undefined)
  const saved = entryFromDraft(filled, {})
  assert.equal(saved.entry.headers.Authorization, 'Bearer ${credential:MCP_API_TOKEN}')
  assert.deepEqual(saved.secrets, [{ ref: 'MCP_API_TOKEN', value: 'tok-123' }])
})

test('an unused arbitrary credential reference is refused; an existing used one is kept', () => {
  const newText = JSON.stringify({
    serverName: 'demo',
    transport: 'stdio',
    command: 'npx',
    env: { API_KEY: '${credential:MY_KEY}' },
  })
  const refused = validateMcpJson(newText, JSON_CTX)
  assert.equal(refused.ok, false)
  assert.ok(problemCodes(refused).includes('mcp.problem.secret-ref-new'))
  const issue = refused.problems.find((problem) => problem.code === 'mcp.problem.secret-ref-new')
  assert.equal(issue.args.ref, 'MY_KEY')
  assert.equal(issue.args.derived, 'MCP_DEMO_ENV_API_KEY')

  const previous = {
    serverName: 'demo',
    transport: 'stdio',
    command: 'npx',
    env: { API_KEY: '${credential:MY_KEY}' },
  }
  const kept = validateMcpJson(JSON.stringify(previous), {
    previous,
    rowName: 'demo',
    takenNames: [],
    otherRaws: [],
  })
  assert.equal(kept.ok, true)
  assert.equal(kept.slots.length, 1)
  assert.equal(kept.slots[0].stored, true)
  assert.equal(kept.slots[0].ref, 'MY_KEY')
  assert.equal(missingSecretProblems(kept.slots, {}).length, 0)
})

test('editing an existing row keeps preserved fields, refuses changes, and refuses renames', () => {
  const previous = {
    serverName: 'demo',
    transport: 'streamable-http',
    url: 'https://mcp.example.com/mcp',
    headers: {},
    toolLoading: 'on-demand',
  }
  const unchanged = validateMcpJson(JSON.stringify(previous), {
    previous,
    rowName: 'demo',
    takenNames: [],
    otherRaws: [],
  })
  assert.equal(unchanged.ok, true)

  const changed = validateMcpJson(JSON.stringify({ ...previous, toolLoading: 'eager' }), {
    previous,
    rowName: 'demo',
    takenNames: [],
    otherRaws: [],
  })
  assert.equal(changed.ok, false)
  assert.ok(problemCodes(changed).includes('mcp.problem.preserved-change'))

  const { toolLoading: _, ...withoutPreserved } = previous
  const missing = validateMcpJson(JSON.stringify(withoutPreserved), {
    previous,
    rowName: 'demo',
    takenNames: [],
    otherRaws: [],
  })
  assert.equal(missing.ok, false)
  assert.ok(problemCodes(missing).includes('mcp.problem.preserved-missing'))

  const renamed = validateMcpJson(JSON.stringify({ ...previous, serverName: 'other' }), {
    previous,
    rowName: 'demo',
    takenNames: [],
    otherRaws: [],
  })
  assert.equal(renamed.ok, false)
  assert.ok(problemCodes(renamed).includes('mcp.problem.rename'))
})

test('a new row cannot set a preserved field or enabled, and has no other-transport fields', () => {
  const preserved = validateMcpJson(JSON.stringify({
    serverName: 'demo',
    transport: 'streamable-http',
    url: 'https://example.com/mcp',
    toolLoading: 'eager',
  }), JSON_CTX)
  assert.equal(preserved.ok, false)
  assert.ok(problemCodes(preserved).includes('mcp.problem.preserved-new'))

  const enabled = validateMcpJson(JSON.stringify({
    serverName: 'demo',
    transport: 'streamable-http',
    url: 'https://example.com/mcp',
    enabled: true,
  }), JSON_CTX)
  assert.equal(enabled.ok, false)
  assert.ok(problemCodes(enabled).includes('mcp.problem.enabled'))

  const mixed = validateMcpJson(JSON.stringify({
    serverName: 'demo',
    transport: 'streamable-http',
    url: 'https://example.com/mcp',
    command: 'npx',
  }), JSON_CTX)
  assert.equal(mixed.ok, false)
  assert.ok(problemCodes(mixed).includes('mcp.problem.other-transport'))

  const expression = validateMcpJson(JSON.stringify({
    serverName: 'demo',
    transport: 'stdio',
    command: 'npx',
    env: { __jsExpr: 'process.env.X' },
  }), JSON_CTX)
  assert.equal(expression.ok, false)
  assert.ok(problemCodes(expression).includes('mcp.problem.expression'))
})

test('OAuth specifics: name rule, grant key rule, preserved metadata, Authorization conflict', () => {
  const base = {
    serverName: 'demo-oauth',
    transport: 'streamable-http',
    url: 'https://mcp.example.com/mcp',
  }
  const okNew = validateMcpJson(JSON.stringify({ ...base, oauth: { clientId: 'client', scope: 'read' } }), JSON_CTX)
  assert.equal(okNew.ok, true)
  const badName = validateMcpJson(JSON.stringify({ ...base, serverName: 'Demo', oauth: {} }), JSON_CTX)
  assert.equal(badName.ok, false)
  assert.ok(problemCodes(badName).includes('mcp.problem.name-oauth'))

  const badKey = validateMcpJson(JSON.stringify({ ...base, oauth: { credentialKey: 'other/key' } }), JSON_CTX)
  assert.equal(badKey.ok, false)
  assert.ok(problemCodes(badKey).includes('mcp.problem.oauth-key'))

  const conflict = validateMcpJson(JSON.stringify({
    ...base,
    oauth: {},
    headers: { Authorization: 'Bearer ${credential:SOMETHING}' },
  }), JSON_CTX)
  assert.equal(conflict.ok, false)
  assert.ok(problemCodes(conflict).includes('mcp.problem.oauth-header-conflict'))

  const previous = {
    ...base,
    headers: { 'X-Trace': 'on' },
    oauth: { credentialKey: 'mcp-client/original', scope: 'read', requestTimeoutMs: 5000 },
  }
  const changed = validateMcpJson(JSON.stringify({
    ...previous,
    oauth: { ...previous.oauth, scope: 'write' },
  }), { previous, rowName: 'demo-oauth', takenNames: [], otherRaws: [] })
  assert.equal(changed.ok, true)
  const changedMeta = validateMcpJson(JSON.stringify({
    ...previous,
    oauth: { ...previous.oauth, requestTimeoutMs: 6000 },
  }), { previous, rowName: 'demo-oauth', takenNames: [], otherRaws: [] })
  assert.equal(changedMeta.ok, false)
  assert.ok(problemCodes(changedMeta).includes('mcp.problem.preserved-change'))
})

test('template syntax, URL, and multiple validation problems are collected with paths', () => {
  const text = JSON.stringify({
    serverName: 'demo',
    transport: 'streamable-http',
    url: 'https://example.com/${bad}',
    headers: { 'X-Key': '${credential:not-valid}' },
  })
  const result = validateMcpJson(text, JSON_CTX)
  assert.equal(result.ok, false)
  const templateProblems = result.problems.filter((problem) => problem.code === 'mcp.problem.template')
  assert.equal(templateProblems.length, 2)
  assert.deepEqual(templateProblems.map((problem) => problem.path).sort(), ['$.headers.X-Key', '$.url'])
  assert.ok(templateProblems.every((problem) => problem.line === 1 && typeof problem.column === 'number'))
})

test('JSON examples are valid starting documents with the expected credential slots', () => {
  const byId = Object.fromEntries(MCP_JSON_EXAMPLES.map((example) => [example.id, example]))
  const stdio = validateMcpJson(byId.stdio.text, JSON_CTX)
  assert.equal(stdio.ok, true)
  assert.equal(stdio.slots[0].ref, 'MCP_EXAMPLE_ENV_API_KEY')
  const http = validateMcpJson(byId.http.text, JSON_CTX)
  assert.equal(http.ok, true)
  assert.equal(http.slots[0].kind, 'token')
  assert.equal(http.slots[0].ref, 'MCP_EXAMPLE_TOKEN')
  const oauth = validateMcpJson(byId.oauth.text, JSON_CTX)
  assert.equal(oauth.ok, true)
  assert.equal(oauth.slots.length, 0)
})

test('shared credential references with another row are reported before the Host refuses', () => {
  const draft = {
    ...emptyDraft(),
    name: 'demo',
    transport: 'stdio',
    command: 'npx',
    env: [{ key: 'API_KEY', value: '', secret: true }],
  }
  const other = {
    serverName: 'other',
    transport: 'stdio',
    command: 'npx',
    env: { X: '${credential:MCP_DEMO_ENV_API_KEY}' },
  }
  const check = validateDraftForSave(draft, {
    previous: undefined,
    rowName: undefined,
    takenNames: ['other'],
    otherRaws: [other],
  })
  assert.equal(check.ok, false)
  assert.ok(check.problems.some((problem) => problem.code === 'mcp.problem.ref-shared'))
})

test('editor JSON output formats and parses to the same draft', () => {
  const raw = {
    serverName: 'demo',
    transport: 'streamable-http',
    url: 'https://mcp.example.com/mcp',
    headers: { Authorization: 'Bearer ${credential:MCP_DEMO_TOKEN}' },
    toolLoading: 'eager',
  }
  const text = editorJsonForRow('demo', raw)
  const reparsed = JSON.parse(text)
  assert.equal(reparsed.serverName, 'demo')
  assert.equal(reparsed.headers.Authorization, 'Bearer ${credential:MCP_DEMO_TOKEN}')
  assert.equal(reparsed.toolLoading, 'eager')
  assert.equal(formatMcpJsonText(text), text)
  const draft = draftFromEntry('demo', reparsed)
  assert.equal(editorJsonForDraft(draft, raw), text)
  assert.equal(formatJsonPath(['headers', 'X-Api-Key']), '$.headers.X-Api-Key')
})

test('a __proto__ header key survives JSON parsing and editor output as an own key', () => {
  const text = JSON.stringify({
    serverName: 'demo',
    transport: 'streamable-http',
    url: 'https://example.com/mcp',
    headers: JSON.parse('{"__proto__":"x-prototype"}'),
  })
  const result = validateMcpJson(text, JSON_CTX)
  assert.equal(result.ok, true)
  assert.equal(result.draft.headers.length, 1)
  assert.equal(result.draft.headers[0].key, '__proto__')
  assert.equal(result.draft.headers[0].value, 'x-prototype')
  const output = JSON.parse(editorJsonForRow('demo', result.entry))
  assert.equal(Object.prototype.hasOwnProperty.call(output.headers, '__proto__'), true)
  assert.equal(output.headers['__proto__'], 'x-prototype')
})

test('a shared OAuth credential key is left to the official manager', () => {
  const other = {
    serverName: 'other',
    transport: 'streamable-http',
    url: 'https://other.example/mcp',
    oauth: { credentialKey: 'mcp-client/demo' },
  }
  const result = validateMcpJson(JSON.stringify({
    serverName: 'demo',
    transport: 'streamable-http',
    url: 'https://example.com/mcp',
    oauth: { credentialKey: 'mcp-client/demo' },
  }), { takenNames: ['other'], otherRaws: [other] })
  assert.equal(result.ok, true)
})

// ------------------------------------------------------------ controller

/** One controllable fake Remote stream. */
function makeStream(name) {
  const queue = []
  let failure
  let closed = false
  let wake = null
  const state = { restarts: 0, disposed: 0 }
  const notify = () => {
    if (wake !== null) {
      const resolve = wake
      wake = null
      resolve()
    }
  }
  const iterator = {
    async next() {
      for (;;) {
        if (queue.length > 0) return queue.shift()
        if (failure !== undefined) {
          const error = failure
          failure = undefined
          throw error
        }
        if (closed) return { value: undefined, done: true }
        await new Promise((resolve) => { wake = resolve })
      }
    },
    async return() {
      closed = true
      notify()
      return { value: undefined, done: true }
    },
  }
  const handle = {
    [Symbol.asyncIterator]: () => iterator,
    restart: () => { state.restarts++ },
    dispose: async () => { state.disposed++; closed = true; notify() },
  }
  return {
    name,
    handle,
    state,
    push: (value) => { queue.push({ value: { value, accept() {} }, done: false }); notify() },
    fail: (error) => { failure = error; notify() },
    end: () => { closed = true; notify() },
  }
}

function makeRemote() {
  const streams = []
  const calls = { save: [], remove: [], setEnabled: [], probe: [], restart: [] }
  let probeImpl = async () => ({ ok: true, value: { ok: true, toolNames: ['a', 'b'], truncated: false, durationMs: 1, closeConfirmed: true } })
  let restartImpl = async () => ({ ok: true, value: undefined })
  let saveImpl = async () => ({ ok: true, value: undefined })
  let removeImpl = async () => ({ ok: true, value: undefined })
  let enabledImpl = async () => ({ ok: true, value: undefined })
  const source = {
    $stream(options) {
      const stream = makeStream(options.name)
      streams.push(stream)
      return stream.handle
    },
  }
  const connectors = {
    watchServers: () => { throw new Error('not called in fake') },
    saveServer: (draft, revision, id) => { calls.save.push({ draft, revision, id }); return saveImpl(draft, revision, id) },
    removeServer: (id, revision) => { calls.remove.push({ id, revision }); return removeImpl(id, revision) },
    setServerEnabled: (id, enabled, revision) => {
      calls.setEnabled.push({ id, enabled, revision })
      return enabledImpl(id, enabled, revision)
    },
  }
  const manager = {
    probe: (name, signal) => { calls.probe.push({ name, signal }); return probeImpl(name, signal) },
    restart: (name) => { calls.restart.push(name); return restartImpl(name) },
    watch: () => { throw new Error('not called in fake') },
  }
  return {
    source, connectors, manager, streams, calls,
    setSave: (fn) => { saveImpl = fn },
    setRemove: (fn) => { removeImpl = fn },
    setEnabled: (fn) => { enabledImpl = fn },
    setProbe: (fn) => { probeImpl = fn },
    setRestart: (fn) => { restartImpl = fn },
    connectorsStream: () => streams.filter((stream) => stream.name === 'Custom MCP servers').at(-1),
    runtimeStream: () => streams.filter((stream) => stream.name === 'MCP runtime').at(-1),
  }
}

const tick = () => new Promise((resolve) => setImmediate(resolve))
const LIST = {
  available: true,
  revision: 'rev-1',
  servers: [
    { id: 'mcp-server-demo', name: 'demo', state: 'on', raw: { serverName: 'demo', transport: 'stdio', command: 'npx' }, inherited: false },
  ],
}
const DRAFT = { ...emptyDraft(), name: 'demo', transport: 'stdio', command: 'npx' }

test('controller reports unavailable before attachment and follows the official streams once attached', async () => {
  const controller = new McpSyncController()
  controller.ensure()
  assert.equal(controller.getSnapshot().status, 'unavailable')

  const fake = makeRemote()
  controller.attachConnectors(fake.connectors, fake.source)
  controller.attachManager(fake.manager, fake.source)
  await tick()
  await tick()
  assert.equal(controller.getSnapshot().status, 'loading')
  assert.equal(controller.getSnapshot().runtimeStatus, 'loading')
  assert.equal(fake.streams.length, 2)

  fake.connectorsStream().push(LIST)
  await tick()
  let snapshot = controller.getSnapshot()
  assert.equal(snapshot.status, 'ready')
  assert.equal(snapshot.revision, 'rev-1')
  assert.deepEqual(snapshot.servers, LIST.servers)

  const runtime = [{ name: 'demo', configured: true, status: { state: 'connected', toolCount: 2, connectedAt: 1 } }]
  fake.runtimeStream().push(runtime)
  await tick()
  snapshot = controller.getSnapshot()
  assert.equal(snapshot.runtimeStatus, 'ready')
  assert.deepEqual(snapshot.runtime, runtime)
  await controller.dispose()
})

test('changes name the latest revision and a conflict reopens the stream', async () => {
  const fake = makeRemote()
  const controller = new McpSyncController()
  controller.attachConnectors(fake.connectors, fake.source)
  controller.ensure()
  await tick()
  fake.connectorsStream().push(LIST)
  await tick()

  const saved = await controller.save(DRAFT)
  assert.deepEqual(saved, { ok: true })
  assert.equal(fake.calls.save[0].revision, 'rev-1')
  assert.equal(fake.calls.save[0].id, undefined)
  assert.equal(controller.getSnapshot().saving, false)
  assert.equal(controller.getSnapshot().busy, false)

  fake.setSave(async () => ({ ok: false, error: { code: 'connectors/conflict', message: 'changed elsewhere' } }))
  const conflict = await controller.save(DRAFT, 'mcp-server-demo')
  assert.equal(conflict.ok, false)
  assert.equal(conflict.kind, 'conflict')
  assert.equal(controller.getSnapshot().failure.kind, 'conflict')
  assert.equal(fake.connectorsStream().state.restarts, 1)

  fake.setRemove(async () => ({ ok: false, error: { code: 'connectors/refused', message: 'no' } }))
  const refused = await controller.remove('mcp-server-demo')
  assert.equal(refused.ok, false)
  assert.equal(refused.kind, 'refused')
  assert.equal(controller.getSnapshot().failure.message, 'no')

  fake.setRemove(async () => ({ ok: true, value: undefined }))
  assert.deepEqual(await controller.remove('mcp-server-demo'), { ok: true })
  assert.deepEqual(fake.calls.remove.at(-1), { id: 'mcp-server-demo', revision: 'rev-1' })

  assert.deepEqual(await controller.setEnabled('mcp-server-demo', false), { ok: true })
  assert.deepEqual(fake.calls.setEnabled.at(-1), { id: 'mcp-server-demo', enabled: false, revision: 'rev-1' })
  await controller.dispose()
})

test('a failed save from a thrown error reports an error and a new list update replaces the snapshot', async () => {
  const fake = makeRemote()
  const controller = new McpSyncController()
  controller.attachConnectors(fake.connectors, fake.source)
  controller.ensure()
  await tick()
  fake.connectorsStream().push(LIST)
  await tick()

  fake.setSave(async () => { throw new Error('socket gone') })
  const result = await controller.save(DRAFT)
  assert.equal(result.ok, false)
  assert.equal(result.kind, 'error')
  assert.equal(controller.getSnapshot().failure.message, 'socket gone')

  const changed = {
    ...LIST,
    revision: 'rev-2',
    servers: [{ ...LIST.servers[0], name: 'renamed-official' }],
  }
  fake.connectorsStream().push(changed)
  await tick()
  assert.equal(controller.getSnapshot().revision, 'rev-2')
  assert.equal(controller.getSnapshot().servers[0].name, 'renamed-official')
  await controller.dispose()
})

test('available:false makes the tab unavailable; stream failure needs retry', async () => {
  const fake = makeRemote()
  const controller = new McpSyncController()
  controller.attachConnectors(fake.connectors, fake.source)
  controller.ensure()
  await tick()
  fake.connectorsStream().push({ available: false })
  await tick()
  assert.equal(controller.getSnapshot().status, 'unavailable')
  assert.deepEqual(controller.getSnapshot().servers, [])

  fake.connectorsStream().fail(new Error('stream broke'))
  await tick()
  assert.equal(controller.getSnapshot().status, 'error')
  assert.equal(controller.getSnapshot().streamError, 'stream broke')
  assert.equal(fake.streams.filter((stream) => stream.name === 'Custom MCP servers').length, 1)

  controller.retry()
  await tick()
  assert.equal(fake.streams.filter((stream) => stream.name === 'Custom MCP servers').length, 2)
  fake.connectorsStream().push(LIST)
  await tick()
  assert.equal(controller.getSnapshot().status, 'ready')
  await controller.dispose()
})

test('probe tracks running, passed, failed, and cancellation', async () => {
  const fake = makeRemote()
  const controller = new McpSyncController()
  controller.attachConnectors(fake.connectors, fake.source)
  controller.attachManager(fake.manager, fake.source)
  controller.ensure()
  await tick()
  fake.connectorsStream().push(LIST)
  await tick()
  fake.runtimeStream().push([])
  await tick()

  await controller.probe('demo')
  assert.deepEqual(controller.getSnapshot().probes.demo, { status: 'passed', tools: 2, truncated: false })

  fake.setProbe(async () => ({ ok: true, value: { ok: false, stage: 'connect', message: 'refused', durationMs: 1, closeConfirmed: true } }))
  await controller.probe('demo')
  assert.deepEqual(controller.getSnapshot().probes.demo, { status: 'failed', message: 'refused' })

  fake.setProbe(async () => ({ ok: false, error: { message: 'rpc denied' } }))
  await controller.probe('demo')
  assert.deepEqual(controller.getSnapshot().probes.demo, { status: 'failed', message: 'rpc denied' })

  let signal
  let resolveProbe
  let probeCalls = 0
  fake.setProbe((_name, probeSignal) => {
    probeCalls++
    if (probeCalls === 1) {
      signal = probeSignal
      return new Promise((resolve) => { resolveProbe = resolve })
    }
    return new Promise(() => {})
  })
  const running = controller.probe('demo')
  await tick()
  assert.deepEqual(controller.getSnapshot().probes.demo, { status: 'running' })
  assert.equal(signal.aborted, false)
  void controller.probe('demo')
  assert.equal(signal.aborted, true)
  resolveProbe({ ok: true, value: { ok: true, toolNames: [], truncated: false, durationMs: 0, closeConfirmed: true } })
  await running
  await controller.dispose()
})

test('restart calls the manager and reports a refusal', async () => {
  const fake = makeRemote()
  const controller = new McpSyncController()
  controller.attachConnectors(fake.connectors, fake.source)
  controller.attachManager(fake.manager, fake.source)
  controller.ensure()
  await tick()
  fake.connectorsStream().push(LIST)
  await tick()
  fake.runtimeStream().push([])
  await tick()

  fake.setRestart(async () => ({ ok: true, value: undefined }))
  assert.deepEqual(await controller.restart('demo'), { ok: true })
  assert.deepEqual(fake.calls.restart, ['demo'])

  fake.setRestart(async () => ({ ok: false, error: { code: 'mcpManager/refused', message: 'not running' } }))
  const failed = await controller.restart('demo')
  assert.equal(failed.ok, false)
  assert.equal(failed.kind, 'refused')
  assert.equal(controller.getSnapshot().failure.message, 'not running')
  assert.equal(controller.getSnapshot().restarting, undefined)
  await controller.dispose()
})

test('without a manager connection tests and restarts report unavailable', async () => {
  const fake = makeRemote()
  const controller = new McpSyncController()
  controller.attachConnectors(fake.connectors, fake.source)
  controller.ensure()
  await tick()
  fake.connectorsStream().push(LIST)
  await tick()
  assert.equal(controller.getSnapshot().runtimeStatus, 'unavailable')
  await controller.probe('demo')
  assert.equal(controller.getSnapshot().probes.demo.status, 'failed')
  const result = await controller.restart('demo')
  assert.equal(result.ok, false)
  assert.equal(result.kind, 'unavailable')
  await controller.dispose()
})

test('refresh restarts a live stream, dispose stops streams and aborts probes', async () => {
  const fake = makeRemote()
  const controller = new McpSyncController()
  controller.attachConnectors(fake.connectors, fake.source)
  controller.attachManager(fake.manager, fake.source)
  controller.ensure()
  await tick()
  fake.connectorsStream().push(LIST)
  await tick()
  fake.runtimeStream().push([])
  await tick()

  controller.refresh()
  assert.equal(fake.connectorsStream().state.restarts, 1)
  assert.equal(fake.runtimeStream().state.restarts, 1)

  let signal
  fake.setProbe((_name, probeSignal) => {
    signal = probeSignal
    return new Promise(() => {})
  })
  void controller.probe('demo')
  await tick()
  assert.equal(signal.aborted, false)
  const stream = fake.connectorsStream()
  await controller.dispose()
  assert.equal(signal.aborted, true)
  assert.equal(stream.state.disposed, 1)
})

test('the client binds both official Remotes through scope.remote and cleans them up', async () => {
  const calls = []
  const connectors = {
    watchServers: () => { throw new Error('not called') },
    saveServer: async () => ({ ok: true, value: undefined }),
    removeServer: async () => ({ ok: true, value: undefined }),
    setServerEnabled: async () => ({ ok: true, value: undefined }),
  }
  const manager = {
    probe: async () => ({ ok: true, value: undefined }),
    restart: async () => ({ ok: true, value: undefined }),
    watch: () => { throw new Error('not called') },
  }
  const remote = { connectors, mcpManager: manager, $stream: () => { throw new Error('not called') } }
  let injectedDeps
  let scopeLabel
  let scopeCleanup
  const scope = {
    remote,
    effect(body, label) {
      scopeLabel = label
      scopeCleanup = body()
      return () => {}
    },
  }
  const ctx = {
    inject(deps, callback) {
      injectedDeps = deps
      callback(scope)
      return () => calls.push('off')
    },
  }
  const controller = {
    attachConnectors(face, source) {
      calls.push(['connectors', face, source])
      return () => calls.push('detachConnectors')
    },
    attachManager(face, source) {
      calls.push(['manager', face, source])
      return () => calls.push('detachManager')
    },
    dispose: async () => { calls.push('dispose') },
  }
  const unbind = bindMcpRemotes(ctx, controller)
  assert.deepEqual(injectedDeps, ['remote:connectors', 'remote:mcpManager'])
  assert.equal(scopeLabel, 'skill-manager: MCP Remotes')
  assert.deepEqual(calls.slice(0, 2), [['connectors', connectors, remote], ['manager', manager, remote]])
  assert.equal(typeof scopeCleanup, 'function')
  await unbind()
  assert.ok(calls.includes('detachConnectors'))
  assert.ok(calls.includes('detachManager'))
  assert.ok(calls.includes('off'))
  assert.ok(calls.includes('dispose'))
})

test('a missing official Remote leaves the controller unattached', () => {
  let effectCalled = false
  const ctx = {
    inject(_deps, callback) {
      callback({ remote: { connectors: {} }, effect() { effectCalled = true } })
      return () => {}
    },
  }
  const controller = {
    attachConnectors: () => { throw new Error('must not attach') },
    attachManager: () => { throw new Error('must not attach') },
    dispose: async () => { throw new Error('must not dispose') },
  }
  const unbind = bindMcpRemotes(ctx, controller)
  assert.equal(effectCalled, false)
  unbind()
})

function makeOverridesFace(initial = {}) {
  const calls = { list: [], set: [], setGlobal: [], prune: [] }
  const state = new Map(Object.entries(initial).map(([workspace, value]) => [workspace, { ...value }]))
  let listImpl = async (workspace) => ({
    workspace,
    overrides: { ...(state.get(workspace) ?? {}) },
    paused: false,
    restorable: null,
    enforcement: { available: true, reason: null },
  })
  let setImpl = async (name, override, workspace) => {
    const map = { ...(state.get(workspace) ?? {}) }
    if (override === 'default') delete map[name]
    else map[name] = override
    state.set(workspace, map)
    return { ok: true }
  }
  let pruneImpl = async () => ({ removed: 0 })
  let setGlobalImpl = async (name, enabled) => ({ ok: true, name, globalEnabled: enabled, mountDesired: enabled })
  const face = {
    list: (workspace) => { calls.list.push(workspace); return listImpl(workspace) },
    set: (name, override, workspace) => {
      calls.set.push({ name, override, workspace })
      return setImpl(name, override, workspace)
    },
    setGlobal: (name, enabled) => {
      calls.setGlobal.push({ name, enabled })
      return setGlobalImpl(name, enabled)
    },
    prune: (keep) => { calls.prune.push([...keep]); return pruneImpl(keep) },
  }
  return {
    face,
    calls,
    state,
    setList: (fn) => { listImpl = fn },
    setSet: (fn) => { setImpl = fn },
    setSetGlobal: (fn) => { setGlobalImpl = fn },
    setPrune: (fn) => { pruneImpl = fn },
  }
}

test('controller loads workspace overrides on setWorkspace and ignores a stale response', async () => {
  const controller = new McpSyncController()
  const overrides = makeOverridesFace({ '/work/one': { demo: 'disabled' } })
  controller.attachOverrides(overrides.face)
  controller.setWorkspace('/work/one')
  await tick()
  let snapshot = controller.getSnapshot()
  assert.equal(snapshot.workspace, '/work/one')
  assert.equal(snapshot.overridesStatus, 'ready')
  assert.deepEqual(snapshot.overrides, { demo: 'disabled' })
  assert.deepEqual(snapshot.enforcement, { available: true, reason: null })
  assert.deepEqual(overrides.calls.list, ['/work/one'])

  // A slow response for the old workspace must not overwrite the new one.
  let release
  const gate = new Promise((resolve) => { release = resolve })
  overrides.setList(async (workspace) => {
    if (workspace === '/work/slow') await gate
    return {
      workspace,
      overrides: { [workspace === '/work/slow' ? 'slow' : 'fast']: 'disabled' },
      paused: false,
      restorable: null,
      enforcement: { available: true, reason: null },
    }
  })
  controller.setWorkspace('/work/slow')
  await tick()
  assert.equal(controller.getSnapshot().overridesStatus, 'loading')
  controller.setWorkspace('/work/two')
  await tick()
  assert.equal(controller.getSnapshot().workspace, '/work/two')
  assert.deepEqual(controller.getSnapshot().overrides, { fast: 'disabled' })
  release()
  await tick()
  await tick()
  snapshot = controller.getSnapshot()
  assert.equal(snapshot.workspace, '/work/two')
  assert.deepEqual(snapshot.overrides, { fast: 'disabled' })
  await controller.dispose()
})

test('controller writes and clears workspace overrides and reports refusals', async () => {
  const controller = new McpSyncController()
  const overrides = makeOverridesFace({ '/work/one': {} })
  controller.attachOverrides(overrides.face)
  controller.setWorkspace('/work/one')
  await tick()

  const ok = await controller.setOverride('demo', 'disabled')
  assert.deepEqual(ok, { ok: true })
  assert.deepEqual(overrides.calls.set, [{ name: 'demo', override: 'disabled', workspace: '/work/one' }])
  assert.equal(controller.getSnapshot().overrides.demo, 'disabled')
  await tick()

  const cleared = await controller.setOverride('demo', 'default', '/work/one')
  assert.deepEqual(cleared, { ok: true })
  assert.equal(controller.getSnapshot().overrides.demo, undefined)

  const global = await controller.setGlobal('demo', false)
  assert.deepEqual(global, { ok: true })
  assert.deepEqual(overrides.calls.setGlobal, [{ name: 'demo', enabled: false }])

  overrides.setSet(async () => { throw new Error('this workspace has a retired configuration') })
  const refused = await controller.setOverride('demo', 'disabled')
  assert.equal(refused.ok, false)
  assert.equal(controller.getSnapshot().failure.kind, 'refused')
  assert.match(controller.getSnapshot().failure.message, /retired configuration/)

  const bare = new McpSyncController()
  bare.setWorkspace('/work/one')
  const unavailable = await bare.setOverride('demo', 'disabled')
  assert.equal(unavailable.ok, false)
  await controller.dispose()
  await bare.dispose()
})

test('controller leaves unknown overrides alone and removes orphans only when asked', async () => {
  const fake = makeRemote()
  const controller = new McpSyncController()
  const overrides = makeOverridesFace({ '/work/one': { demo: 'disabled', ghost: 'disabled' } })
  overrides.setList(async (workspace) => ({
    workspace,
    overrides: { ...(overrides.state.get(workspace) ?? {}) },
    paused: false,
    restorable: null,
    enforcement: { available: true, reason: null },
    states: {},
    orphans: ['ghost'],
  }))
  overrides.setPrune(async (keep) => {
    const map = overrides.state.get('/work/one') ?? {}
    const removed = Object.keys(map).filter((name) => !keep.includes(name)).length
    for (const name of Object.keys(map)) if (!keep.includes(name)) delete map[name]
    return { removed }
  })
  controller.attachOverrides(overrides.face)
  controller.attachConnectors(fake.connectors, fake.source)
  controller.attachManager(fake.manager, fake.source)
  controller.setWorkspace('/work/one')
  controller.ensure()
  await tick()
  await tick()
  assert.deepEqual(controller.getSnapshot().orphans, ['ghost'])

  // A ready list that drops a server does not make the browser delete unknown
  // overrides; the Host removes only server rows it saw disappear.
  fake.connectorsStream().push(LIST)
  await tick()
  await tick()
  fake.connectorsStream().push({ available: true, revision: 'rev-2', servers: [] })
  await tick()
  await tick()
  assert.deepEqual(overrides.calls.prune, [])
  assert.deepEqual(controller.getSnapshot().overrides, { demo: 'disabled', ghost: 'disabled' })

  const result = await controller.pruneOrphans(['demo'])
  assert.deepEqual(result, { ok: true })
  assert.deepEqual(overrides.calls.prune, [['demo']])
  assert.deepEqual(controller.getSnapshot().overrides, { demo: 'disabled' })
  await controller.dispose()
})
