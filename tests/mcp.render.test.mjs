/**
 * Render tests for the official-sync MCP tab: the list follows the official
 * state shapes, the editor defaults to the JSON view, the form and JSON views
 * convert through the same draft, and a local command needs an explicit risk
 * acknowledgement before save or enable.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import TestRenderer from 'react-test-renderer'

import { McpPanel } from '../src/client/mcp-panel.js'
import { McpEditor, McpProblemList } from '../src/client/components/mcp-editor.js'
import { McpDeleteDialog, McpRiskDialog } from '../src/client/components/mcp-dialogs.js'
import { EMPTY_MCP_SYNC_STATE } from '../src/client/mcp-controller.js'
import { preservedFieldNames } from '../src/client/mcp-view.js'
import { dictionaryFor, format } from '../src/client/hooks.js'
import { entriesFromMcp, ModuleSettingsPage } from '../src/client/components/module-settings.js'
import { DEFAULT_SETTINGS } from '../src/shared/settings.js'

const tt = (key, values) => format(key, values, dictionaryFor('zh'))
const { act } = TestRenderer

/** Wait for a resolved promise chain started by a UI handler. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

function textOf(node) {
  if (node === null || node === undefined || node === false || node === true) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'object' && node.children !== undefined) return textOf(node.children)
  if (typeof node === 'object' && node.props !== undefined) return textOf(node.props.children)
  return ''
}

/** A minimal browser-shaped global for Dialogs and act(). */
async function withDom(run) {
  const previous = {
    document: globalThis.document,
    window: globalThis.window,
    actEnvironment: globalThis.IS_REACT_ACT_ENVIRONMENT,
  }
  const target = { addEventListener() {}, removeEventListener() {} }
  globalThis.document = {
    ...target,
    visibilityState: 'visible',
    documentElement: { lang: 'zh-CN' },
    querySelector: () => null,
  }
  globalThis.window = { ...target, innerHeight: 800, innerWidth: 1200 }
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  try {
    await run()
  } finally {
    for (const [key, value] of [
      ['document', previous.document],
      ['window', previous.window],
      ['IS_REACT_ACT_ENVIRONMENT', previous.actEnvironment],
    ]) {
      if (value === undefined) delete globalThis[key]
      else globalThis[key] = value
    }
  }
}

function buttonTagWith(html, marker) {
  const match = html.match(new RegExp(`<button[^>]*${marker}[^>]*>`))
  return match?.[0] ?? ''
}

function buttonByText(root, label) {
  return root.findAllByType('button').find((button) => textOf(button.props.children).trim() === label)
}

function fakeController(snapshot, overrides = {}) {
  const calls = { save: [], remove: [], setEnabled: [], setGlobal: [], probe: [], restart: [], setOverride: [], setWorkspace: [], pruneOrphans: [] }
  const controller = {
    calls,
    ensure() {},
    refresh() {},
    retry() {},
    dismissFailure() {},
    setWorkspace(workspace) { calls.setWorkspace.push(workspace) },
    reloadOverrides: async () => {},
    attachOverrides() { return () => {} },
    subscribe() { return () => {} },
    getSnapshot() { return snapshot },
    save: async (draft, id) => { calls.save.push({ draft, id }); return { ok: true } },
    remove: async (id) => { calls.remove.push(id); return { ok: true } },
    setEnabled: async (id, enabled) => { calls.setEnabled.push({ id, enabled }); return { ok: true } },
    setGlobal: async (name, enabled) => { calls.setGlobal.push({ name, enabled }); return { ok: true } },
    pruneOrphans: async (keep) => { calls.pruneOrphans.push([...keep]); return { ok: true } },
    setOverride: async (name, override, workspace) => {
      calls.setOverride.push({ name, override, workspace })
      return { ok: true }
    },
    probe: async (name) => { calls.probe.push(name) },
    restart: async (name) => { calls.restart.push(name); return { ok: true } },
    ...overrides,
  }
  return controller
}

async function mount(element) {
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(element)
  })
  return renderer
}

function readyState(overrides = {}) {
  return {
    ...EMPTY_MCP_SYNC_STATE,
    status: 'ready',
    connectorsAttached: true,
    managerAttached: true,
    runtimeStatus: 'ready',
    revision: 'rev-1',
    ...overrides,
  }
}

function server(overrides = {}) {
  return {
    id: 'mcp-server-demo',
    name: 'demo',
    state: 'on',
    raw: { serverName: 'demo', transport: 'stdio', command: 'npx', args: ['-y', 'demo-mcp'] },
    inherited: false,
    ...overrides,
  }
}

const CONNECTED_RUNTIME = [
  { name: 'demo', configured: true, status: { state: 'connected', toolCount: 3, connectedAt: 1 } },
  { name: 'api', configured: true, status: { state: 'failed', reason: 'gave-up', lastError: 'connect refused' } },
  { name: 'unreadable', configured: true, status: { state: 'waiting-credentials', lastError: 'credential not configured' } },
]

// ------------------------------------------------------------------ panel

test('the MCP panel shows an unavailable notice without the official Connectors service', () => {
  const html = renderToStaticMarkup(createElement(McpPanel, { tt }))
  assert.ok(html.includes('data-mcp-panel'))
  assert.ok(html.includes('官方连接器服务不可用'))
  assert.ok(html.includes('请启用官方 Connectors 插件'))
  assert.ok(buttonTagWith(html, 'data-mcp-add').includes('disabled'))
  assert.ok(!html.includes('data-mcp-server'))
})

test('the MCP panel reports a profile that cannot hold custom servers', () => {
  const snapshot = readyState({ status: 'unavailable', connectorsAttached: true })
  const controller = fakeController(snapshot)
  const html = renderToStaticMarkup(createElement(McpPanel, { controller, tt }))
  assert.ok(html.includes('当前 profile 不支持自定义 MCP 服务器'))
})

test('the MCP panel lists official rows with targets, states, runtime status and tags', () => {
  const snapshot = readyState({
    servers: [
      server({ id: 'mcp-server-demo', name: 'demo', raw: { serverName: 'demo', transport: 'stdio', command: 'npx', args: ['-y', 'demo-mcp'] } }),
      server({
        id: 'mcp-server-api',
        name: 'api',
        inherited: true,
        raw: { serverName: 'api', transport: 'streamable-http', url: 'https://mcp.example.com/mcp' },
      }),
      server({
        id: 'mcp-server-broken',
        name: 'broken',
        state: 'failed',
        error: 'spawn failed',
        raw: { serverName: 'broken', transport: 'stdio', command: 'bad' },
      }),
      server({ id: 'mcp-server-unreadable', name: 'unreadable', state: 'off', raw: undefined }),
    ],
    runtime: CONNECTED_RUNTIME,
  })
  const html = renderToStaticMarkup(createElement(McpPanel, { controller: fakeController(snapshot), tt }))
  assert.ok(html.includes('data-mcp-server="demo"'))
  assert.ok(html.includes('data-mcp-server="api"'))
  assert.ok(html.includes('data-mcp-server="broken"'))
  assert.ok(html.includes('data-mcp-server="unreadable"'))
  assert.ok(html.includes('MCP 总数 4 · 本工作区生效 3 · 未生效 1'))
  assert.ok(html.includes('npx -y demo-mcp'))
  assert.ok(html.includes('https://mcp.example.com/mcp'))
  assert.ok(html.includes('继承行'))
  assert.ok(html.includes('无法识别'))
  assert.ok(html.includes('启动失败：spawn failed'))
  assert.ok(html.includes('已连接'))
  assert.ok(html.includes('3 个工具'))
  assert.ok(html.includes('连接失败'))
  assert.ok(html.includes('connect refused'))
  assert.ok(html.includes('等待凭据'))
  assert.ok((html.match(/data-mcp-actions/g) ?? []).length === 4)
  assert.ok(html.includes('data-mcp-pill="global"'))
  assert.ok(html.includes('data-mcp-pill="effective"'))
})

test('the empty list points at both entry points and stays in sync', () => {
  const html = renderToStaticMarkup(createElement(McpPanel, {
    controller: fakeController(readyState({ servers: [] })),
    tt,
  }))
  assert.ok(html.includes('还没有自定义 MCP 服务器'))
  assert.ok(html.includes('两边会实时同步'))
})

test('stream and change failures are shown with retry/close controls', () => {
  const error = renderToStaticMarkup(createElement(McpPanel, {
    controller: fakeController(readyState({ status: 'error', streamError: 'socket gone', servers: [] })),
    tt,
  }))
  assert.ok(error.includes('读取服务器列表失败：socket gone'))
  assert.ok(error.includes('重试'))

  const refused = renderToStaticMarkup(createElement(McpPanel, {
    controller: fakeController(readyState({
      servers: [server()],
      runtime: CONNECTED_RUNTIME,
      failure: { kind: 'refused', message: 'the server would not start' },
    })),
    tt,
  }))
  assert.ok(refused.includes('操作未完成：the server would not start'))

  const conflict = renderToStaticMarkup(createElement(McpPanel, {
    controller: fakeController(readyState({ servers: [], failure: { kind: 'conflict', message: 'stale' } })),
    tt,
  }))
  assert.ok(conflict.includes('配置已在别处修改，列表已重新加载'))

  const managerMissing = renderToStaticMarkup(createElement(McpPanel, {
    controller: fakeController(readyState({ managerAttached: false, runtimeStatus: 'unavailable', servers: [server()] })),
    tt,
  }))
  assert.ok(managerMissing.includes('官方 MCP 管理器不可用'))
})

// ----------------------------------------------------------------- editor

function renderEditor(props) {
  const snapshot = props.state ?? readyState()
  const controller = props.controller ?? fakeController(snapshot)
  return {
    controller,
    html: renderToStaticMarkup(createElement(McpEditor, {
      controller,
      state: snapshot,
      tt,
      row: undefined,
      editingId: undefined,
      servers: [],
      onClose: () => {},
      ...props,
    })),
  }
}

test('the editor opens in JSON mode by default with hints, examples and disabled save', () => {
  const { html } = renderEditor({})
  assert.ok(html.includes('data-mcp-mode="json"'))
  assert.ok(html.includes('data-mcp-json'))
  assert.ok(html.includes('JSON'))
  assert.ok(html.includes('表单'))
  assert.ok(html.includes('服务器配置（JSON）'))
  assert.ok(html.includes('${credential:引用名}'))
  assert.ok(html.includes('data-mcp-example="stdio"'))
  assert.ok(html.includes('data-mcp-example="http"'))
  assert.ok(html.includes('data-mcp-example="oauth"'))
  assert.ok(html.includes('格式化'))
  assert.ok(html.includes('保存后可测试连接'))
  assert.ok(buttonTagWith(html, 'data-mcp-save').includes('disabled'))
  assert.ok(!html.includes('data-mcp-probe'))
  assert.ok(!html.includes('data-mcp-delete'))
})

test('editing an existing row keeps its stored secret reference without requiring a value', () => {
  const row = server({
    raw: {
      serverName: 'demo',
      transport: 'stdio',
      command: 'npx',
      env: { API_KEY: '${credential:MCP_DEMO_ENV_API_KEY}' },
    },
  })
  const snapshot = readyState({ servers: [row] })
  const { html } = renderEditor({ row, editingId: row.id, servers: [row], state: snapshot })
  assert.ok(html.includes('data-mcp-mode="json"'))
  assert.ok(html.includes('MCP_DEMO_ENV_API_KEY'))
  assert.ok(html.includes('data-secret-ref="MCP_DEMO_ENV_API_KEY"'))
  assert.ok(html.includes('已保存'))
  assert.ok(html.includes('data-mcp-probe'))
  assert.ok(html.includes('data-mcp-delete'))
  assert.ok(buttonTagWith(html, 'data-mcp-save').includes('disabled') === false)
  assert.ok(html.includes('MCP_DEMO_ENV_API_KEY'))
})

test('an external change reloads a clean editor and blocks a dirty one until reload', async () => {
  await withDom(async () => {
    const base = server({
      raw: { serverName: 'demo', transport: 'streamable-http', url: 'https://one.example/mcp' },
    })
    const controller = fakeController(readyState({ servers: [base] }))
    const props = (row) => ({
      controller,
      state: readyState({ servers: [row] }),
      tt,
      row,
      editingId: row.id,
      servers: [row],
      onClose: () => {},
    })
    const rendered = await mount(createElement(McpEditor, props(base)))
    let root = rendered.root
    assert.ok(root.findByType('textarea').props.value.includes('https://one.example/mcp'))

    // A clean editor follows the official row automatically.
    const cleanChange = server({
      raw: { ...base.raw, url: 'https://two.example/mcp' },
    })
    await act(async () => {
      rendered.update(createElement(McpEditor, props(cleanChange)))
      await flush()
    })
    root = rendered.root
    assert.ok(root.findByType('textarea').props.value.includes('https://two.example/mcp'))
    assert.ok(!textOf(rendered.toJSON()).includes('已在别处更新'))

    // A dirty editor keeps local edits, disables saving, and reloads explicitly.
    await act(async () => {
      root.findByType('textarea').props.onChange({
        target: {
          value: JSON.stringify({
            serverName: 'demo',
            transport: 'streamable-http',
            url: 'https://local.example/mcp',
          }),
        },
      })
      await flush()
    })
    const dirtyChange = server({
      raw: { ...base.raw, url: 'https://three.example/mcp' },
    })
    await act(async () => {
      rendered.update(createElement(McpEditor, props(dirtyChange)))
      await flush()
    })
    root = rendered.root
    assert.ok(textOf(rendered.toJSON()).includes('已在别处更新'))
    assert.equal(root.findByProps({ 'data-mcp-save': true }).props.disabled, true)
    assert.ok(root.findByType('textarea').props.value.includes('https://local.example/mcp'))

    await act(async () => {
      root.findByProps({ 'data-mcp-reload': true }).props.onClick()
      await flush()
    })
    root = rendered.root
    assert.ok(root.findByType('textarea').props.value.includes('https://three.example/mcp'))
    assert.ok(!textOf(rendered.toJSON()).includes('已在别处更新'))
    assert.equal(root.findByProps({ 'data-mcp-save': true }).props.disabled, false)
    await act(async () => { rendered.unmount() })
  })
})

test('the editor explains missing and unreadable rows and stops editing them', () => {
  const gone = renderToStaticMarkup(createElement(McpEditor, {
    controller: fakeController(readyState()),
    state: readyState(),
    tt,
    row: undefined,
    editingId: 'mcp-server-gone',
    servers: [],
    onClose: () => {},
  }))
  assert.ok(gone.includes('data-mcp-state="gone"'))
  assert.ok(gone.includes('已在别处删除'))

  const unreadable = server({ raw: undefined })
  const snapshot = readyState({ servers: [unreadable] })
  const html = renderEditor({ row: unreadable, editingId: unreadable.id, servers: [unreadable], state: snapshot }).html
  assert.ok(html.includes('data-mcp-state="unreadable"'))
  assert.ok(html.includes('无法由官方表单读取'))
})

test('the problem list shows line/column, JSON path and translated message', () => {
  const html = renderToStaticMarkup(createElement(McpProblemList, {
    tt,
    problems: [
      { code: 'mcp.problem.name-invalid', messageKey: 'mcp.problem.name-invalid', path: '$.serverName', line: 2, column: 5 },
      { code: 'mcp.problem.syntax-unexpected-token', messageKey: 'mcp.problem.syntax-unexpected-token', args: { token: '}' } },
    ],
  }))
  assert.ok(html.includes('第 2 行第 5 列'))
  assert.ok(html.includes('$.serverName'))
  assert.ok(html.includes('名称只能包含字母、数字、- 和 _'))
  assert.ok(html.includes('意外的字符：}'))
  assert.ok(html.includes('data-problem-code="mcp.problem.name-invalid"'))
})

test('preserved field names include OAuth metadata for the form note', () => {
  assert.deepEqual(
    preservedFieldNames({
      serverName: 'demo',
      transport: 'streamable-http',
      url: 'https://example.com',
      toolLoading: 'eager',
      oauth: { credentialKey: 'mcp-client/demo', clientId: 'c', requestTimeoutMs: 1000 },
    }),
    ['toolLoading', 'oauth.credentialKey', 'oauth.requestTimeoutMs'],
  )
})

// ---------------------------------------------------------------- dialogs

test('the local-command confirmation cannot be confirmed before acknowledging', () => {
  const html = renderToStaticMarkup(createElement(McpRiskDialog, {
    tt,
    title: '运行本地命令？',
    body: '保存后，DSH 会以你的权限运行“npx demo”。',
    confirmLabel: '保存并运行',
    onCancel: () => {},
    onConfirm: () => {},
  }))
  assert.ok(html.includes('npx demo'))
  assert.ok(html.includes('type="checkbox"'))
  const confirm = html.match(/<button[^>]*>保存并运行<\/button>/)?.[0] ?? ''
  assert.ok(confirm.includes('disabled'))
})

test('the delete confirmation names the server and mentions secrets', () => {
  const html = renderToStaticMarkup(createElement(McpDeleteDialog, {
    tt,
    name: 'demo',
    onCancel: () => {},
    onConfirm: () => {},
  }))
  assert.ok(html.includes('demo'))
  assert.ok(html.includes('密钥和授权'))
})

// ------------------------------------------------------------ interactions

test('a new HTTP server can be saved from the JSON view with a secret value', async () => {
  await withDom(async () => {
    const snapshot = readyState({ servers: [] })
    const controller = fakeController(snapshot)
    let saved = 0
    const rendered = await mount(createElement(McpEditor, {
      controller,
      state: snapshot,
      tt,
      row: undefined,
      editingId: undefined,
      servers: [],
      onClose: () => {},
      onSaved: () => { saved += 1 },
    }))
    await act(async () => {
      rendered.root.findByProps({ 'data-mcp-example': 'http' }).props.onClick()
      await flush()
    })
    const root = rendered.root
    assert.ok(buttonByText(root, '格式化'))
    assert.ok(root.findByProps({ 'data-secret-ref': 'MCP_EXAMPLE_TOKEN' }))
    assert.ok(textOf(rendered.toJSON()).includes('请填写凭据'))
    assert.equal(root.findByProps({ 'data-mcp-save': true }).props.disabled, true)

    const secretInput = root.findAllByType('input').find((input) => input.props.type === 'password')
    assert.ok(secretInput)
    await act(async () => {
      secretInput.props.onChange({ target: { value: 'tok-123' } })
      await flush()
    })
    const saveButton = root.findByProps({ 'data-mcp-save': true })
    assert.equal(saveButton.props.disabled, false)
    await act(async () => {
      saveButton.props.onClick()
      await flush()
    })
    assert.equal(controller.calls.save.length, 1)
    assert.equal(controller.calls.save[0].draft.name, 'example')
    assert.equal(controller.calls.save[0].draft.auth, 'token')
    assert.equal(controller.calls.save[0].draft.token, 'tok-123')
    assert.equal(controller.calls.save[0].draft.tokenRef, undefined)
    assert.equal(controller.calls.save[0].id, undefined)
    assert.equal(saved, 1)
    await act(async () => { rendered.unmount() })
  })
})

test('JSON and form views convert through the same draft and save the form values', async () => {
  await withDom(async () => {
    const snapshot = readyState({ servers: [] })
    const controller = fakeController(snapshot)
    let saved = 0
    const rendered = await mount(createElement(McpEditor, {
      controller,
      state: snapshot,
      tt,
      row: undefined,
      editingId: undefined,
      servers: [],
      onClose: () => {},
      onSaved: () => { saved += 1 },
    }))
    const root = rendered.root
    const textarea = root.findByType('textarea')
    const json = JSON.stringify({
      serverName: 'plain',
      transport: 'streamable-http',
      url: 'https://example.com/mcp',
    })
    await act(async () => {
      textarea.props.onChange({ target: { value: json } })
      await flush()
    })
    assert.equal(root.findByProps({ 'data-mcp-save': true }).props.disabled, false)
    await act(async () => {
      buttonByText(root, '表单').props.onClick()
      await flush()
    })
    assert.ok(root.findByProps({ 'data-mcp-mode': 'form' }))
    const nameInput = root.findByProps({ 'data-mcp-field': 'name' })
    assert.equal(nameInput.props.value, 'plain')
    assert.equal(nameInput.props.disabled, false)
    const urlInput = root.findByProps({ 'data-mcp-field': 'url' })
    assert.equal(urlInput.props.value, 'https://example.com/mcp')

    await act(async () => {
      buttonByText(root, 'JSON').props.onClick()
      await flush()
    })
    assert.ok(root.findByProps({ 'data-mcp-mode': 'json' }))
    const after = root.findByType('textarea').props.value
    assert.ok(after.includes('"serverName": "plain"'))
    assert.ok(after.includes('"url": "https://example.com/mcp"'))

    await act(async () => {
      root.findByProps({ 'data-mcp-save': true }).props.onClick()
      await flush()
    })
    assert.equal(controller.calls.save.length, 1)
    assert.equal(controller.calls.save[0].draft.name, 'plain')
    assert.equal(controller.calls.save[0].draft.transport, 'streamable-http')
    assert.equal(saved, 1)
    await act(async () => { rendered.unmount() })
  })
})

test('switching to the form view is blocked while the JSON has an unfilled new credential', async () => {
  await withDom(async () => {
    const snapshot = readyState({ servers: [] })
    const controller = fakeController(snapshot)
    const rendered = await mount(createElement(McpEditor, {
      controller,
      state: snapshot,
      tt,
      row: undefined,
      editingId: undefined,
      servers: [],
      onClose: () => {},
    }))
    const root = rendered.root
    await act(async () => {
      root.findByProps({ 'data-mcp-example': 'stdio' }).props.onClick()
      await flush()
    })
    await act(async () => {
      buttonByText(root, '表单').props.onClick()
      await flush()
    })
    assert.ok(root.findByProps({ 'data-mcp-mode': 'json' }))
    assert.ok(textOf(rendered.toJSON()).includes('请先修正 JSON 的问题'))
    await act(async () => { rendered.unmount() })
  })
})

test('a new local command asks for risk acknowledgement before saving', async () => {
  await withDom(async () => {
    const snapshot = readyState({ servers: [] })
    const controller = fakeController(snapshot)
    let saved = 0
    const rendered = await mount(createElement(McpEditor, {
      controller,
      state: snapshot,
      tt,
      row: undefined,
      editingId: undefined,
      servers: [],
      onClose: () => {},
      onSaved: () => { saved += 1 },
    }))
    const root = rendered.root
    await act(async () => {
      root.findByType('textarea').props.onChange({
        target: {
          value: JSON.stringify({
            serverName: 'local',
            transport: 'stdio',
            command: 'echo',
          }),
        },
      })
      await flush()
    })
    await act(async () => {
      root.findByProps({ 'data-mcp-save': true }).props.onClick()
      await flush()
    })
    assert.equal(controller.calls.save.length, 0)
    const confirm = buttonByText(root, '保存并运行')
    assert.ok(confirm)
    assert.equal(confirm.props.disabled, true)
    const checkbox = root.findAllByType('input').find((input) => input.props.type === 'checkbox')
    assert.ok(checkbox)
    await act(async () => {
      checkbox.props.onChange({ target: { checked: true } })
      await flush()
    })
    const readyConfirm = buttonByText(root, '保存并运行')
    assert.equal(readyConfirm.props.disabled, false)
    await act(async () => {
      readyConfirm.props.onClick()
      await flush()
    })
    assert.equal(controller.calls.save.length, 1)
    assert.equal(controller.calls.save[0].draft.name, 'local')
    assert.equal(controller.calls.save[0].draft.transport, 'stdio')
    assert.equal(saved, 1)
    await act(async () => { rendered.unmount() })
  })
})

test('editing an existing HTTP row with preserved fields shows the read-only note in the form view', async () => {
  await withDom(async () => {
    const row = server({
      raw: {
        serverName: 'demo',
        transport: 'streamable-http',
        url: 'https://example.com/mcp',
        toolLoading: 'on-demand',
      },
    })
    const snapshot = readyState({ servers: [row] })
    const controller = fakeController(snapshot)
    const rendered = await mount(createElement(McpEditor, {
      controller,
      state: snapshot,
      tt,
      row,
      editingId: row.id,
      servers: [row],
      onClose: () => {},
    }))
    const root = rendered.root
    assert.ok(root.findByType('textarea').props.value.includes('"toolLoading": "on-demand"'))
    await act(async () => {
      buttonByText(root, '表单').props.onClick()
      await flush()
    })
    assert.ok(root.findByProps({ 'data-mcp-mode': 'form' }))
    assert.ok(textOf(rendered.toJSON()).includes('toolLoading'))
    assert.ok(textOf(rendered.toJSON()).includes('不能在此修改'))
    assert.ok(root.findByProps({ 'data-mcp-field': 'name' }).props.disabled)
    await act(async () => { rendered.unmount() })
  })
})

test('enabling a stopped local command from the list asks for acknowledgement first', async () => {
  await withDom(async () => {
    const row = server({ state: 'off' })
    const snapshot = readyState({ servers: [row] })
    const controller = fakeController(snapshot)
    const rendered = await mount(createElement(McpPanel, { controller, tt }))
    const root = rendered.root
    const toggle = buttonByText(root, '启用')
    await act(async () => {
      toggle.props.onClick()
      await flush()
    })
    assert.equal(controller.calls.setGlobal.length, 0)
    const confirm = buttonByText(root, '启用并运行')
    assert.ok(confirm)
    assert.equal(confirm.props.disabled, true)
    const checkbox = root.findAllByType('input').find((input) => input.props.type === 'checkbox')
    await act(async () => {
      checkbox.props.onChange({ target: { checked: true } })
      await flush()
    })
    await act(async () => {
      buttonByText(root, '启用并运行').props.onClick()
      await flush()
    })
    assert.deepEqual(controller.calls.setGlobal, [{ name: 'demo', enabled: true }])
    assert.deepEqual(controller.calls.setEnabled, [])
    await act(async () => { rendered.unmount() })
  })
})

test('the MCP panel shows global state, workspace override and effective state on each row', () => {
  const snapshot = readyState({
    workspace: '/work/one',
    servers: [
      server({ id: 'mcp-server-demo', name: 'demo' }),
      server({
        id: 'mcp-server-api',
        name: 'api',
        raw: { serverName: 'api', transport: 'streamable-http', url: 'https://mcp.example.com/mcp' },
      }),
    ],
    overrides: { demo: 'disabled' },
    enforcement: { available: true, reason: null },
  })
  const html = renderToStaticMarkup(createElement(McpPanel, {
    controller: fakeController(snapshot),
    workspace: '/work/one',
    tt,
  }))
  const demoRow = html.match(/<li[^>]*data-mcp-server="demo"[^>]*>/)?.[0] ?? ''
  assert.match(demoRow, /data-mcp-global="on"/)
  assert.match(demoRow, /data-mcp-override="disabled"/)
  assert.match(demoRow, /data-mcp-effective="off"/)
  const apiRow = html.match(/<li[^>]*data-mcp-server="api"[^>]*>/)?.[0] ?? ''
  assert.match(apiRow, /data-mcp-override="default"/)
  assert.match(apiRow, /data-mcp-effective="on"/)
  assert.ok(html.includes('全局启用'))
  assert.ok(html.includes('工作区覆盖：禁用'))
  assert.ok(html.includes('本工作区生效：禁用'))
  assert.ok(html.includes('本工作区生效：启用'))
  assert.ok(html.includes('MCP 总数 2 · 本工作区生效 1 · 未生效 1'))
  assert.ok(html.includes('aria-label="MCP 工作区规则说明"'))
})

test('a paused workspace ignores its MCP override in the list and explains why', () => {
  const snapshot = readyState({
    workspace: '/work/one',
    servers: [server()],
    overrides: { demo: 'disabled' },
    overridesPaused: true,
    enforcement: { available: true, reason: null },
  })
  const html = renderToStaticMarkup(createElement(McpPanel, {
    controller: fakeController(snapshot),
    workspace: '/work/one',
    tt,
  }))
  const row = html.match(/<li[^>]*data-mcp-server="demo"[^>]*>/)?.[0] ?? ''
  // Overrides are paused, so the row shows the global layer as if no override existed.
  assert.match(row, /data-mcp-override="default"/)
  assert.match(row, /data-mcp-effective="on"/)
  assert.ok(html.includes('该工作区的旧配置正在等待恢复确认'))
})

test('an unavailable enforcement seam is reported honestly', () => {
  const unavailable = readyState({
    workspace: '/work/one',
    servers: [server()],
    overridesStatus: 'ready',
    enforcement: { available: false, reason: 'no-tools' },
  })
  const html = renderToStaticMarkup(createElement(McpPanel, {
    controller: fakeController(unavailable),
    workspace: '/work/one',
    tt,
  }))
  assert.ok(html.includes('当前运行环境无法在会话中执行工作区覆盖'))
})

test('a globally disabled server enabled in this workspace shows as effective here', () => {
  const legacy = readyState({
    workspace: '/work/one',
    servers: [server({ state: 'off' })],
    overrides: { demo: 'enabled' },
    serverStates: {
      demo: {
        name: 'demo',
        globalEnabled: false,
        mountDesired: true,
        enabledWorkspaces: ['/work/one'],
        visibleWorkspaces: ['/work/one'],
      },
    },
    enforcement: { available: true, reason: null },
  })
  const legacyHtml = renderToStaticMarkup(createElement(McpPanel, {
    controller: fakeController(legacy),
    workspace: '/work/one',
    tt,
  }))
  const row = legacyHtml.match(/<li[^>]*data-mcp-server="demo"[^>]*>/)?.[0] ?? ''
  assert.match(row, /data-mcp-global="off"/)
  assert.match(row, /data-mcp-override="enabled"/)
  assert.match(row, /data-mcp-effective="on"/)
  assert.ok(legacyHtml.includes('全局禁用'))
  assert.ok(legacyHtml.includes('工作区覆盖：启用'))
  assert.ok(legacyHtml.includes('本工作区生效：启用'))
  assert.equal(legacyHtml.includes('工作区覆盖未生效'), false)
})

test('degraded enforcement, held-for-workspace and mount status tags are visible', () => {
  const snapshot = readyState({
    workspace: '/work/one',
    servers: [server({ state: 'off' })],
    overrides: { demo: 'enabled' },
    enforcement: { available: true, reason: null, visibilityDegraded: true },
    serverStates: {
      demo: {
        name: 'demo',
        globalEnabled: false,
        mountDesired: true,
        enabledWorkspaces: ['/work/one'],
        visibleWorkspaces: ['/work/one'],
        mountPending: true,
        mountError: 'the row did not start',
        mountNotice: 'official-toggle-reverted',
      },
    },
  })
  const html = renderToStaticMarkup(createElement(McpPanel, {
    controller: fakeController(snapshot),
    workspace: '/work/one',
    tt,
  }))
  assert.ok(html.includes('调用仍会被拦截，但工具可能仍出现在模型清单中'))
  assert.ok(html.includes('data-mcp-held="true"'))
  assert.ok(html.includes('为工作区保持运行'))
  assert.ok(html.includes('正在同步挂载状态'))
  assert.ok(html.includes('挂载状态同步失败：the row did not start'))
  assert.ok(html.includes('官方开关已按插件规则重新对齐'))
  assert.ok(html.includes('data-mcp-mount-error'))
})

test('orphan overrides are listed and can be cleared explicitly', async () => {
  await withDom(async () => {
    const snapshot = readyState({
      workspace: '/work/one',
      servers: [server()],
      orphans: ['ghost'],
      enforcement: { available: true, reason: null },
    })
    const controller = fakeController(snapshot)
    const rendered = await mount(createElement(McpPanel, {
      controller,
      workspace: '/work/one',
      tt,
    }))
    const root = rendered.root
    assert.ok(textOf(rendered.toJSON()).includes('发现已不存在服务器的孤立覆盖：ghost'))
    const clear = buttonByText(root, '清除孤立覆盖')
    assert.ok(clear)
    await act(async () => {
      clear.props.onClick()
      await flush()
    })
    assert.deepEqual(controller.calls.pruneOrphans, [['demo']])
    await act(async () => { rendered.unmount() })
  })
})

test('restoring a workspace-disabled row clears only the workspace override', async () => {
  await withDom(async () => {
    const snapshot = readyState({
      workspace: '/work/one',
      servers: [server()],
      overrides: { demo: 'disabled' },
      enforcement: { available: true, reason: null },
    })
    const controller = fakeController(snapshot)
    const rendered = await mount(createElement(McpPanel, {
      controller,
      workspace: '/work/one',
      tt,
    }))
    const root = rendered.root
    assert.deepEqual(controller.calls.setWorkspace, ['/work/one'])
    const main = buttonByText(root, '启用')
    assert.ok(main)
    await act(async () => {
      main.props.onClick()
      await flush()
    })
    assert.deepEqual(controller.calls.setOverride, [{ name: 'demo', override: 'default', workspace: '/work/one' }])
    assert.deepEqual(controller.calls.setEnabled, [])
    assert.equal(buttonByText(root, '启用并运行'), undefined)
    await act(async () => { rendered.unmount() })
  })
})

test('the caret disables a globally enabled server only in the current workspace', async () => {
  await withDom(async () => {
    const snapshot = readyState({
      workspace: '/work/one',
      servers: [server()],
      enforcement: { available: true, reason: null },
    })
    const controller = fakeController(snapshot)
    const rendered = await mount(createElement(McpPanel, {
      controller,
      workspace: '/work/one',
      tt,
    }))
    const root = rendered.root
    const caret = root.findAllByType('button').find((button) => button.props['aria-label'] === tt('switch.submenu'))
    assert.ok(caret)
    await act(async () => {
      caret.props.onClick()
      await flush()
    })
    const choice = buttonByText(root, '禁用（工作区）')
    assert.ok(choice)
    await act(async () => {
      choice.props.onClick()
      await flush()
    })
    assert.deepEqual(controller.calls.setOverride, [{ name: 'demo', override: 'disabled', workspace: '/work/one' }])
    assert.deepEqual(controller.calls.setEnabled, [])
    await act(async () => { rendered.unmount() })
  })
})

test('the caret enables a globally disabled HTTP server only in the current workspace', async () => {
  await withDom(async () => {
    const row = server({
      state: 'off',
      raw: { serverName: 'demo', transport: 'streamable-http', url: 'https://mcp.example.com/mcp' },
    })
    const snapshot = readyState({
      workspace: '/work/one',
      servers: [row],
      enforcement: { available: true, reason: null },
      serverStates: {
        demo: { name: 'demo', globalEnabled: false, mountDesired: false, enabledWorkspaces: [], visibleWorkspaces: [] },
      },
    })
    const controller = fakeController(snapshot)
    const rendered = await mount(createElement(McpPanel, {
      controller,
      workspace: '/work/one',
      tt,
    }))
    const root = rendered.root
    assert.ok(textOf(rendered.toJSON()).includes('全局禁用'))
    const caret = root.findAllByType('button').find((button) => button.props['aria-label'] === tt('switch.submenu'))
    assert.ok(caret)
    await act(async () => {
      caret.props.onClick()
      await flush()
    })
    const choice = buttonByText(root, '启用（工作区）')
    assert.ok(choice)
    assert.equal(choice.props.disabled, false)
    await act(async () => {
      choice.props.onClick()
      await flush()
    })
    assert.deepEqual(controller.calls.setOverride, [{ name: 'demo', override: 'enabled', workspace: '/work/one' }])
    assert.deepEqual(controller.calls.setGlobal, [])
    await act(async () => { rendered.unmount() })
  })
})

test('entriesFromMcp reports the merged workspace state for the compact module list', () => {
  const rows = entriesFromMcp([server()], { demo: 'disabled' })
  assert.equal(rows[0].enabled, false)
  // A paused workspace ignores its override.
  assert.equal(entriesFromMcp([server()], { demo: 'disabled' }, true)[0].enabled, true)
  assert.equal(entriesFromMcp([server()])[0].enabled, true)
  // A workspace enable shows a globally disabled server in that workspace.
  assert.equal(entriesFromMcp([server({ state: 'off' })], { demo: 'enabled' })[0].enabled, true)
  // No override + logical global off stays disabled even if the official mount
  // bit happens to be on for another workspace.
  const offState = { demo: { name: 'demo', globalEnabled: false, mountDesired: false, enabledWorkspaces: [], visibleWorkspaces: [] } }
  assert.equal(entriesFromMcp([server({ state: 'on' })], {}, false, offState)[0].enabled, false)
})

test('the module settings page reads MCP overrides directly and never rebinds the shared controller', async () => {
  await withDom(async () => {
    const overridesPayload = {
      workspace: '/work/default',
      overrides: { demo: 'disabled' },
      paused: false,
      restorable: null,
      enforcement: { available: true, reason: null },
      states: {
        demo: { name: 'demo', globalEnabled: true, mountDesired: true, enabledWorkspaces: [], visibleWorkspaces: ['/work/default'] },
      },
      orphans: [],
    }
    const apiCalls = { overrides: [], workspaces: 0 }
    const api = {
      settings: async () => DEFAULT_SETTINGS,
      workspaces: async () => {
        apiCalls.workspaces += 1
        return { workspace: '/work/default' }
      },
      mcpOverrides: async (workspace) => {
        apiCalls.overrides.push(workspace)
        return overridesPayload
      },
      list: async () => ({ groups: [] }),
      agents: async () => ({ cards: [] }),
      saveSettings: async () => DEFAULT_SETTINGS,
    }
    // The controller is scoped to the panel picker's workspace; the settings
    // page must leave that scope alone.
    const controller = fakeController(readyState({ workspace: '/work/one', servers: [server()] }))
    const rendered = await mount(createElement(ModuleSettingsPage, {
      api,
      mcpController: controller,
      rulesApi: { list: async () => ({ rules: [] }) },
      tt,
    }))
    await act(async () => { await flush() })
    await act(async () => { await flush() })
    assert.deepEqual(controller.calls.setWorkspace, [], 'the settings page must not rebind the shared controller scope')
    assert.deepEqual(apiCalls.overrides, ['/work/default'])
    const items = rendered.root.findAllByType('li').map((li) => textOf(li))
    const demoItem = items.find((text) => text.includes('npx -y demo-mcp'))
    assert.ok(demoItem, 'the MCP compact list renders the server row')
    assert.ok(demoItem.includes(tt('modules.status.disabled')), 'the compact list reports the merged state of the fetched payload')
    await act(async () => { rendered.unmount() })
  })
})
