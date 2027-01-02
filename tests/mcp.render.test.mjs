/**
 * Render tests for the self-owned MCP tab: config-file status banners, global
 * enable/disable (including confirmation before deleting mcp.json), workspace
 * per-row toggles, clearing a workspace config, dialogs, and compact module
 * list entries.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import TestRenderer from 'react-test-renderer'

import { McpPanel } from '../src/client/mcp-panel.js'
import { McpDeleteDialog } from '../src/client/components/mcp-form-dialog.js'
import { entriesFromMcp } from '../src/client/components/module-settings.js'
import { dictionaryFor, format } from '../src/client/hooks.js'
import { zh, en } from '../src/client/i18n.js'

const tt = (key, values) => format(key, values, dictionaryFor('zh'))
const { act } = TestRenderer
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

function textOf(node) {
  if (node === null || node === undefined || node === false || node === true) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'object' && node.children !== undefined) return textOf(node.children)
  if (typeof node === 'object' && node.props !== undefined) return textOf(node.props.children)
  return ''
}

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

function row(overrides) {
  return {
    name: 'alpha',
    description: 'Alpha server',
    definition: { transport: 'stdio', command: 'npx', args: ['-y', 'alpha-mcp'] },
    source: 'repo',
    scope: 'global',
    workspaceRoot: null,
    globalEnabled: false,
    workspaceEnabled: false,
    override: 'default',
    effectiveEnabled: false,
    runtime: { state: 'disabled', toolCount: 0, lastError: null, tools: [] },
    reason: null,
    ...overrides,
  }
}

function payload(overrides = {}) {
  const alpha = row({
    name: 'alpha',
    workspaceEnabled: true,
    override: 'enabled',
    effectiveEnabled: true,
    runtime: { state: 'connected', toolCount: 2, lastError: null, tools: ['mcp__alpha__t'] },
  })
  const beta = row({
    name: 'beta',
    description: 'Beta server',
    definition: { transport: 'streamable-http', url: 'https://beta.example.com/mcp' },
  })
  return {
    available: true,
    workspace: '/work/app',
    workspaces: [],
    stats: { total: 2, enabled: 1, disabled: 1 },
    groups: [
      { scope: 'global', label: { zh: '自有仓库', en: 'Repository' }, servers: [alpha, beta] },
    ],
    warnings: [],
    globalEnabled: false,
    workspaceEnabled: true,
    profile: {
      repoFile: '/home/u/.dsh/dsh-plugin-manager/mcp-repo.json',
      globalFile: '/home/u/.dsh/dsh-plugin-manager/mcp.json',
      globalFileExists: false,
      workspaceFile: '/work/app/.agent/mcp.json',
      workspaceFileExists: true,
      workspaceEntryCount: 1,
    },
    ...overrides,
  }
}

function fakeApi(initial = payload()) {
  let state = initial
  const calls = { list: [], save: [], remove: [], setGlobal: [], setWorkspace: [], clearWorkspace: [], probe: [], reconnect: [] }
  const api = {
    calls,
    async list(workspace) {
      calls.list.push(workspace)
      return JSON.parse(JSON.stringify(state))
    },
    async save(body) {
      calls.save.push(body)
      return { name: body.name }
    },
    async remove(name, workspace) {
      calls.remove.push({ name, workspace })
      return { ok: true, name }
    },
    async setGlobal(enabled) {
      calls.setGlobal.push(enabled)
      state = { ...state, globalEnabled: enabled, profile: { ...state.profile, globalFileExists: enabled } }
      return { ok: true }
    },
    async setWorkspace(name, enabled, workspace) {
      calls.setWorkspace.push({ name, enabled, workspace })
      return { ok: true }
    },
    async clearWorkspace(workspace) {
      calls.clearWorkspace.push(workspace)
      return { ok: true }
    },
    async probe(name, definition) {
      calls.probe.push({ name, definition })
      return { ok: true, stage: null, message: '', durationMs: 1, toolNames: ['t'], truncated: false, serverInfo: null }
    },
    async reconnect(name, workspace) {
      calls.reconnect.push({ name, workspace })
      return { ok: true }
    },
    setPayload(next) { state = next },
  }
  return api
}

function buttons(root) {
  return root.findAllByType('button')
}

function buttonByText(root, label) {
  return buttons(root).find((button) => textOf(button.props.children).trim() === label)
}

async function mount(props) {
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(createElement(McpPanel, props))
    await flush()
  })
  return renderer
}

test('the static panel renders its header and empty loading state without any official controller', () => {
  const html = renderToStaticMarkup(createElement(McpPanel, {
    api: fakeApi(),
    tt,
    locale: 'zh',
    workspace: '/work/app',
  }))
  assert.ok(html.includes('MCP'))
  assert.ok(html.includes('新建 MCP'))
  assert.ok(html.includes('加载中'))
  assert.ok(!html.includes('官方连接器'))
})

test('the list reflects the global file, workspace file and union state', async () => {
  await withDom(async () => {
    const api = fakeApi()
    const renderer = await mount({ api, tt, locale: 'zh', workspace: '/work/app' })
    const text = textOf(renderer.toJSON())
    assert.ok(text.includes('alpha'))
    assert.ok(text.includes('beta'))
    assert.ok(text.includes('npx -y alpha-mcp'))
    assert.ok(text.includes('https://beta.example.com/mcp'))
    assert.ok(text.includes('MCP 总数 2 · 本工作区生效 1 · 未生效 1'))
    assert.ok(text.includes('全局未启用'))
    assert.ok(text.includes('工作区已启用'))
    assert.ok(text.includes('/work/app/.agent/mcp.json'))
    assert.ok(text.includes('全局启用（全部服务器）'))
    assert.ok(text.includes('清空本工作区 MCP'))
    assert.deepEqual(api.calls.list, ['/work/app'])
    renderer.unmount()
  })
})

test('workspace row actions call setWorkspace for this workspace only', async () => {
  await withDom(async () => {
    const api = fakeApi()
    const renderer = await mount({ api, tt, locale: 'zh', workspace: '/work/app' })
    const enableHere = buttonByText(renderer.root, '启用（工作区）')
    assert.ok(enableHere, 'the disabled row offers enabling in this workspace')
    assert.equal(enableHere.props.disabled, false)
    await act(async () => {
      enableHere.props.onClick()
      await flush()
    })
    assert.deepEqual(api.calls.setWorkspace, [{ name: 'beta', enabled: true, workspace: '/work/app' }])
    assert.equal(api.calls.setGlobal.length, 0)
    renderer.unmount()
  })
})

test('global enable writes the whole repository and global disable asks for confirmation before deleting the file', async () => {
  await withDom(async () => {
    const api = fakeApi()
    const renderer = await mount({ api, tt, locale: 'zh', workspace: '/work/app' })
    const enable = buttons(renderer.root).find((button) => textOf(button.props.children).includes('全局启用（全部服务器）'))
    assert.ok(enable)
    await act(async () => {
      enable.props.onClick()
      await flush()
    })
    assert.deepEqual(api.calls.setGlobal, [true])

    // After reload the payload now has the global file. Clicking disable opens a confirmation.
    const disable = buttons(renderer.root).find((button) => textOf(button.props.children).includes('全局禁用（删除 mcp.json）'))
    assert.ok(disable, 'the global file is reflected after reload')
    await act(async () => {
      disable.props.onClick()
      await flush()
    })
    assert.equal(api.calls.setGlobal.length, 1, 'no write happens until confirmation')
    const confirm = buttonByText(renderer.root, '确定')
    assert.ok(confirm, 'confirmation dialog is visible')
    const dialogText = textOf(renderer.toJSON())
    assert.ok(dialogText.includes('将删除全局配置文件 mcp.json'))
    await act(async () => {
      confirm.props.onClick()
      await flush()
    })
    assert.deepEqual(api.calls.setGlobal, [true, false])
    renderer.unmount()
  })
})

test('clearing the workspace config asks for confirmation and calls clearWorkspace', async () => {
  await withDom(async () => {
    const api = fakeApi()
    const renderer = await mount({ api, tt, locale: 'zh', workspace: '/work/app' })
    const clear = buttons(renderer.root).find((button) => textOf(button.props.children).includes('清空本工作区 MCP'))
    assert.ok(clear)
    await act(async () => {
      clear.props.onClick()
      await flush()
    })
    assert.equal(api.calls.clearWorkspace.length, 0)
    const dialogText = textOf(renderer.toJSON())
    assert.ok(dialogText.includes('将删除当前工作区的 .agent/mcp.json'))
    const confirm = buttonByText(renderer.root, '确定')
    assert.ok(confirm)
    await act(async () => {
      confirm.props.onClick()
      await flush()
    })
    assert.deepEqual(api.calls.clearWorkspace, ['/work/app'])
    renderer.unmount()
  })
})

test('the add button opens the create dialog and cancel closes it', async () => {
  await withDom(async () => {
    const api = fakeApi()
    const renderer = await mount({ api, tt, locale: 'zh', workspace: '/work/app' })
    const add = buttonByText(renderer.root, '新建 MCP')
    assert.ok(add)
    await act(async () => {
      add.props.onClick()
      await flush()
    })
    const dialog = renderer.root.findAllByProps({ role: 'dialog' })
    assert.equal(dialog.length, 1)
    const cancel = buttonByText(renderer.root, '取消')
    assert.ok(cancel)
    await act(async () => {
      cancel.props.onClick()
      await flush()
    })
    assert.equal(renderer.root.findAllByProps({ role: 'dialog' }).length, 0)
    assert.equal(api.calls.save.length, 0)
    renderer.unmount()
  })
})

test('deleting a workspace-only row passes its workspace to the route', async () => {
  await withDom(async () => {
    const api = fakeApi()
    let deleted = 0
    const workspaceRow = row({
      name: 'manual',
      source: 'workspace',
      scope: 'workspace',
      workspaceRoot: '/work/app',
      workspaceEnabled: true,
      override: 'enabled',
      effectiveEnabled: true,
    })
    let renderer
    await act(async () => {
      renderer = TestRenderer.create(createElement(McpDeleteDialog, {
        api,
        tt,
        row: workspaceRow,
        onClose: () => {},
        onDeleted: () => { deleted += 1 },
      }))
      await flush()
    })
    const confirm = buttonByText(renderer.root, '确定')
    assert.ok(confirm)
    await act(async () => {
      confirm.props.onClick()
      await flush()
    })
    assert.deepEqual(api.calls.remove, [{ name: 'manual', workspace: '/work/app' }])
    assert.equal(deleted, 1)
    renderer.unmount()
  })
})

test('warnings and runtime availability are surfaced in banners', async () => {
  await withDom(async () => {
    const api = fakeApi(payload({ available: false, warnings: ['workspace mcp.json: invalid JSON'] }))
    const renderer = await mount({ api, tt, locale: 'zh', workspace: '/work/app' })
    const text = textOf(renderer.toJSON())
    assert.ok(text.includes('当前运行环境没有 MCP 客户端服务'))
    assert.ok(text.includes('workspace mcp.json: invalid JSON'))
    renderer.unmount()
  })
})

test('compact module entries are built from the self-owned catalog payload', () => {
  const entries = entriesFromMcp(payload())
  assert.deepEqual(entries, [
    { key: 'repo:alpha', name: 'alpha', description: 'npx -y alpha-mcp', enabled: true },
    { key: 'repo:beta', name: 'beta', description: 'https://beta.example.com/mcp', enabled: false },
  ])
})

test('the Chinese and English dictionaries define exactly the same keys', () => {
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  for (const key of Object.keys(zh)) assert.equal(typeof en[key], 'string', `missing English value for ${key}`)
})
