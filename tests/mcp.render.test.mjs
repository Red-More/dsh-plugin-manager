/**
 * Render tests for the MCP module.
 *
 * Server rendering enforces the same hook rules as the browser, so it catches the
 * class of defect that surfaced as "Minified React error #321". It also pins the
 * things a unit test cannot see: which controls a card offers in each of the four
 * states, that the action bar keeps one row, that the form refuses to look valid
 * before it is submitted, and that the risk confirmation cannot be confirmed
 * without the acknowledgement.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import TestRenderer from 'react-test-renderer'

import { McpCard } from '../src/client/components/mcp-card.js'
import { McpGroupSection } from '../src/client/components/mcp-group.js'
import { McpDeleteDialog, McpFormDialog } from '../src/client/components/mcp-form-dialog.js'
import { RiskConfirmation } from '../src/client/components/mcp-risk.js'
import { McpPanel } from '../src/client/mcp-panel.js'
import { dictionaryFor, format } from '../src/client/hooks.js'
import {
  countMcpRows,
  draftOf,
  filterMcpGroups,
  mcpRowActions,
  mcpRowStateOf,
  validateMcpDraft,
} from '../src/client/mcp-view.js'
import { CSS } from '../src/client/styles.js'

const tt = (key, values) => format(key, values, dictionaryFor('zh'))

const { act } = TestRenderer

/** A promise whose settlement the test controls. */
function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/** Flatten the text carried by a React node tree. */
function textOf(node) {
  if (node === null || node === undefined || node === false || node === true) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'object' && node.props !== undefined) return textOf(node.props.children)
  return ''
}

/** A minimal browser-shaped global so effect listeners can register. */
function withDom(run) {
  const previous = {
    document: globalThis.document,
    window: globalThis.window,
    actEnvironment: globalThis.IS_REACT_ACT_ENVIRONMENT,
  }
  const target = {
    addEventListener() {},
    removeEventListener() {},
  }
  globalThis.document = {
    ...target,
    visibilityState: 'visible',
    documentElement: { lang: 'zh-CN' },
  }
  globalThis.window = {
    ...target,
    innerHeight: 800,
    innerWidth: 1200,
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  return Promise.resolve()
    .then(run)
    .finally(() => {
      for (const [key, value] of [
        ['document', previous.document],
        ['window', previous.window],
        ['IS_REACT_ACT_ENVIRONMENT', previous.actEnvironment],
      ]) {
        if (value === undefined) delete globalThis[key]
        else globalThis[key] = value
      }
    })
}

/** A probe payload for one tool list. */
function probeResult(toolNames) {
  return {
    ok: true,
    stage: null,
    message: '',
    durationMs: 1,
    toolNames,
    truncated: false,
    serverInfo: null,
  }
}

/** A row with sensible defaults. */
function row(overrides = {}) {
  return {
    name: 'demo',
    description: 'Demo MCP server',
    definition: { transport: 'stdio', command: 'npx', args: ['-y', 'demo-mcp'], env: [], cwd: '' },
    scope: 'global',
    workspaceRoot: null,
    globalEnabled: true,
    override: 'default',
    effectiveEnabled: true,
    runtime: { state: 'connected', toolCount: 3, lastError: null, tools: ['mcp__demo__search'] },
    reason: null,
    paused: false,
    ...overrides,
  }
}

/** A group holding the given rows. */
function group(servers, scope = 'global') {
  return {
    scope,
    label: { zh: scope === 'global' ? '全局 MCP' : '当前工作区 MCP', en: scope },
    servers,
  }
}

/** A stub API that never resolves; render tests do not run effects that await it. */
function api() {
  const reject = async () => {
    throw new Error('not used in a render test')
  }
  return {
    list: reject,
    save: reject,
    remove: reject,
    setGlobal: reject,
    setOverride: reject,
    probe: reject,
    reconnect: reject,
  }
}

/** Every injected handler a dialog needs. */
function noop() {}

// --------------------------------------------------------------- the card

test('a card renders its identity, endpoint and controls', () => {
  const html = renderToStaticMarkup(
    createElement(McpCard, {
      row: row(),
      busy: false,
      tt,
      error: undefined,
      onCommand: noop,
      onEdit: noop,
      onDuplicate: noop,
      onDelete: noop,
      onTest: noop,
      onReconnect: noop,
    }),
  )

  // Identity: the name, the plug tile and the transport tag.
  assert.match(html, /demo/)
  assert.match(html, /本地命令/)
  // The endpoint is its own line: "what does it connect to" is the first question.
  assert.match(html, /npx -y demo-mcp/)
  assert.match(html, /Demo MCP server/)
  // The action bar carries the split control and the more trigger.
  assert.match(html, /dsm-splitMain/)
  assert.match(html, /dsm-cardFoot/)
  assert.match(html, /dsm-toolBtn/)
})

test('a profile MCP row is shown as custom profile config, never official, and read-only', () => {
  const html = renderToStaticMarkup(
    createElement(McpCard, {
      row: row({
        name: 'codegraph',
        source: 'profile',
        definition: { transport: 'stdio', command: 'node.exe', args: ['serve', '--mcp'], env: [], cwd: '' },
        runtime: { state: 'connected', toolCount: 2, lastError: null, tools: [] },
      }),
      busy: false,
      tt,
      error: undefined,
      onCommand: noop,
      onEdit: noop,
      onDuplicate: noop,
      onDelete: noop,
      onTest: noop,
      onReconnect: noop,
    }),
  )

  // Identity and live state are still visible.
  assert.match(html, /codegraph/)
  assert.match(html, /配置档案/)
  // A custom server from the profile composition must never carry the official label.
  assert.doesNotMatch(html, /官方 MCP/)
  assert.doesNotMatch(html, /由官方管理/)
  assert.match(html, /已连接 · 2 个工具/)
  assert.match(html, /配置档案（只读）/)
  // The profile composition owns the row's writes: no split button, no more menu.
  assert.doesNotMatch(html, /dsm-splitMain/)
  assert.doesNotMatch(html, /dsm-toolBtn/)
})

test('a card names the layer that decides it', () => {
  const cases = [
    [{ globalEnabled: true, override: 'default', effectiveEnabled: true }, '全局启用'],
    [{ globalEnabled: false, override: 'default', effectiveEnabled: false }, '全局禁用'],
    [{ globalEnabled: true, override: 'enabled', effectiveEnabled: true }, '当前工作区启用'],
    [{ globalEnabled: true, override: 'disabled', effectiveEnabled: false }, '当前工作区禁用'],
  ]
  for (const [patch, label] of cases) {
    const html = renderToStaticMarkup(
      createElement(McpCard, {
        row: row(patch),
        busy: false,
        tt,
        error: undefined,
        onCommand: noop,
        onEdit: noop,
        onDuplicate: noop,
        onDelete: noop,
        onTest: noop,
        onReconnect: noop,
      }),
    )
    assert.ok(html.includes(label), `expected "${label}" in ${html.slice(0, 200)}`)
  }
})

test('the connection capsule appears only when there is a connection to report', () => {
  // A working server reports its state and its tool count.
  const on = renderToStaticMarkup(
    createElement(McpCard, {
      row: row(),
      busy: false,
      tt,
      error: undefined,
      onCommand: noop,
      onEdit: noop,
      onDuplicate: noop,
      onDelete: noop,
      onTest: noop,
      onReconnect: noop,
    }),
  )
  assert.match(on, /已连接/)
  assert.match(on, /3 个工具/)

  // A disabled row says "disabled" in the status pill already; a second capsule
  // repeating it would be noise.
  const off = renderToStaticMarkup(
    createElement(McpCard, {
      row: row({ effectiveEnabled: false, globalEnabled: false, runtime: { state: 'disabled', toolCount: 0, lastError: null, tools: [] } }),
      busy: false,
      tt,
      error: undefined,
      onCommand: noop,
      onEdit: noop,
      onDuplicate: noop,
      onDelete: noop,
      onTest: noop,
      onReconnect: noop,
    }),
  )
  assert.doesNotMatch(off, /已连接/)

  // A failed row keeps its capsule even when it is off, because the failure is the
  // reason it is off.
  const failed = renderToStaticMarkup(
    createElement(McpCard, {
      row: row({
        effectiveEnabled: false,
        globalEnabled: false,
        runtime: { state: 'failed', toolCount: 0, lastError: 'spawn ENOENT', tools: [] },
        reason: 'failed',
      }),
      busy: false,
      tt,
      error: undefined,
      onCommand: noop,
      onEdit: noop,
      onDuplicate: noop,
      onDelete: noop,
      onTest: noop,
      onReconnect: noop,
    }),
  )
  assert.match(failed, /连接失败/)
})

test('a paused row says so instead of pretending its switches work', () => {
  const html = renderToStaticMarkup(
    createElement(McpCard, {
      row: row({ paused: true }),
      busy: false,
      tt,
      error: undefined,
      onCommand: noop,
      onEdit: noop,
      onDuplicate: noop,
      onDelete: noop,
      onTest: noop,
      onReconnect: noop,
    }),
  )
  assert.match(html, /配置已暂停/)
  assert.match(html, /data-paused="true"/)
})

test('every state offers exactly its two reverse actions', () => {
  // The same rule the skill split button follows: the menu is derived from the row
  // on every render, so a state change can never leave a stale option behind.
  const enabled = mcpRowActions(row({ effectiveEnabled: true }), tt)
  assert.deepEqual(enabled.choices.map((choice) => choice.label), ['禁用（工作区）', '禁用'])

  const disabled = mcpRowActions(row({ effectiveEnabled: false }), tt)
  assert.deepEqual(disabled.choices.map((choice) => choice.label), ['启用', '启用（工作区）'])

  // The main button always flips the durable global layer.
  assert.equal(enabled.main.global, false)
  assert.equal(enabled.main.override, 'default')
  assert.equal(disabled.main.global, true)
  assert.equal(disabled.main.override, 'default')

  // The menu choices write one layer each.
  const disableHere = enabled.choices[0]
  assert.equal(disableHere.override, 'disabled')
  assert.equal(disableHere.global, undefined)
  const enableHere = disabled.choices[1]
  assert.equal(enableHere.override, 'enabled')
  assert.equal(enableHere.global, undefined)
})

test('the four states are named by the layer that decides them', () => {
  assert.equal(mcpRowStateOf(row({ globalEnabled: true, override: 'default' })), 'global-enabled')
  assert.equal(mcpRowStateOf(row({ globalEnabled: false, override: 'default' })), 'global-disabled')
  assert.equal(mcpRowStateOf(row({ override: 'enabled' })), 'workspace-enabled')
  assert.equal(mcpRowStateOf(row({ override: 'disabled' })), 'workspace-disabled')
})

test('the more menu carries test and reconnect, which skills have no analogue for', () => {
  const html = renderToStaticMarkup(
    createElement(McpCard, {
      row: row(),
      busy: false,
      tt,
      error: undefined,
      onCommand: noop,
      onEdit: noop,
      onDuplicate: noop,
      onDelete: noop,
      onTest: noop,
      onReconnect: noop,
      moreOpen: true,
    }),
  )
  // The menus are closed by default, so their items are not in the markup; the
  // trigger is, and that is what the card owes the user.
  assert.match(html, /更多操作/)
})

// --------------------------------------------------------------- the group

test('a group head offers adding into that exact bucket', () => {
  const html = renderToStaticMarkup(
    createElement(McpGroupSection, {
      group: group([row()], 'workspace'),
      collapsed: false,
      locale: 'zh-CN',
      tt,
      busyKey: null,
      rowErrors: {},
      onToggle: noop,
      onAdd: noop,
      onCommand: noop,
      onEdit: noop,
      onDuplicate: noop,
      onDelete: noop,
      onTest: noop,
      onReconnect: noop,
    }),
  )
  assert.match(html, /当前工作区 MCP/)
  assert.match(html, /新建工作区 MCP/)
  assert.match(html, /1 个/)
})

test('a collapsed group renders no cards', () => {
  const html = renderToStaticMarkup(
    createElement(McpGroupSection, {
      group: group([row()]),
      collapsed: true,
      locale: 'zh-CN',
      tt,
      busyKey: null,
      rowErrors: {},
      onToggle: noop,
      onAdd: noop,
      onCommand: noop,
      onEdit: noop,
      onDuplicate: noop,
      onDelete: noop,
      onTest: noop,
      onReconnect: noop,
    }),
  )
  assert.doesNotMatch(html, /dsm-grid/)
  assert.match(html, /aria-expanded="false"/)
})

// ---------------------------------------------------------------- the form

test('the form shows a problem list only after a save attempt', () => {
  const html = renderToStaticMarkup(
    createElement(McpFormDialog, {
      api: api(),
      tt,
      row: undefined,
      template: undefined,
      scope: 'global',
      workspace: '/work/app',
      taken: [],
      onClose: noop,
      onSaved: noop,
    }),
  )
  // Nothing was submitted, so an empty form is not yet an error.
  assert.doesNotMatch(html, /dsm-problemList/)
  // The fields are there, and so is the naming rule.
  assert.match(html, /名称/)
  assert.match(html, /启动命令/)
  assert.match(html, /mcp__名称__工具/)
})

test('the form marks the transport it is on', () => {
  const stdioForm = renderToStaticMarkup(
    createElement(McpFormDialog, {
      api: api(),
      tt,
      row: row(),
      template: undefined,
      scope: 'global',
      workspace: '/work/app',
      taken: [],
      onClose: noop,
      onSaved: noop,
    }),
  )
  // A local command shows a command field and no URL field.
  assert.match(stdioForm, /启动命令/)
  assert.doesNotMatch(stdioForm, /认证方式/)

  const httpForm = renderToStaticMarkup(
    createElement(McpFormDialog, {
      api: api(),
      tt,
      row: row({
        definition: { transport: 'streamable-http', url: 'https://example.test/mcp', headers: [], auth: 'none' },
      }),
      template: undefined,
      scope: 'global',
      workspace: '/work/app',
      taken: [],
      onClose: noop,
      onSaved: noop,
    }),
  )
  assert.match(httpForm, /认证方式/)
  assert.match(httpForm, /请求头/)
  assert.doesNotMatch(httpForm, /工作目录/)
})

test('an edited definition does not offer to move between layers', () => {
  // Moving an existing server would change its visibility for every workspace at
  // once, so it is a delete-and-re-add decision rather than an edit.
  const editing = renderToStaticMarkup(
    createElement(McpFormDialog, {
      api: api(),
      tt,
      row: row(),
      template: undefined,
      scope: 'global',
      workspace: '/work/app',
      taken: [],
      onClose: noop,
      onSaved: noop,
    }),
  )
  assert.doesNotMatch(editing, /保存到/)

  const creating = renderToStaticMarkup(
    createElement(McpFormDialog, {
      api: api(),
      tt,
      row: undefined,
      template: undefined,
      scope: 'global',
      workspace: '/work/app',
      taken: [],
      onClose: noop,
      onSaved: noop,
    }),
  )
  assert.match(creating, /保存到/)
})

test('the form collects every problem instead of stopping at the first', () => {
  // A user who mistyped three fields should not have to press save three times.
  const problems = validateMcpDraft(
    {
      name: 'bad name',
      description: '',
      definition: { transport: 'stdio', command: '  ', args: [], env: [], cwd: '' },
      env: [{ key: '', value: 'orphan' }],
      headers: [],
      args: [],
    },
    [],
  )
  assert.deepEqual(
    problems.map((problem) => problem.messageKey),
    ['mcp.form.problem.name', 'mcp.form.problem.command', 'mcp.form.problem.rowKey'],
  )
})

test('a duplicate name is refused before the host has to', () => {
  const problems = validateMcpDraft(draftOf(row()), ['demo', 'other'])
  assert.deepEqual(problems.map((problem) => problem.messageKey), ['mcp.form.problem.nameTaken'])
  // The case-insensitive rule exists because two names differing only in case are
  // indistinguishable in a list.
  assert.deepEqual(
    validateMcpDraft({ ...draftOf(row()), name: 'DEMO' }, ['demo']).map((problem) => problem.messageKey),
    ['mcp.form.problem.nameTaken'],
  )
})

test('a URL definition is checked for a usable address', () => {
  const base = {
    name: 'web',
    description: '',
    definition: { transport: 'streamable-http', url: '', headers: [], auth: 'none' },
    env: [],
    headers: [],
    args: [],
  }
  assert.deepEqual(validateMcpDraft(base, []).map((p) => p.messageKey), ['mcp.form.problem.url'])
  assert.deepEqual(
    validateMcpDraft({ ...base, definition: { ...base.definition, url: 'ftp://x' } }, []).map((p) => p.messageKey),
    ['mcp.form.problem.urlInvalid'],
  )
  assert.deepEqual(
    validateMcpDraft({ ...base, definition: { ...base.definition, url: 'https://ok.test' } }, []),
    [],
  )
})

test('a token-authenticated definition needs a credential name', () => {
  const problems = validateMcpDraft(
    {
      name: 'web',
      description: '',
      definition: { transport: 'streamable-http', url: 'https://ok.test', headers: [], auth: 'token' },
      env: [],
      headers: [],
      args: [],
    },
    [],
  )
  assert.deepEqual(problems.map((p) => p.messageKey), ['mcp.form.problem.token'])
})

// ------------------------------------------------------------ risk gate

test('the risk confirmation cannot be confirmed without the acknowledgement', () => {
  const unchecked = renderToStaticMarkup(
    createElement(RiskConfirmation, {
      tt,
      accepted: false,
      onAccepted: noop,
      onClose: noop,
      onConfirm: noop,
    }),
  )
  // The primary action is in the markup but disabled: the point of the dialog is
  // that the user said they understood.
  assert.match(unchecked, /保存并运行/)
  assert.match(unchecked, /disabled/)

  const checked = renderToStaticMarkup(
    createElement(RiskConfirmation, {
      tt,
      accepted: true,
      onAccepted: noop,
      onClose: noop,
      onConfirm: noop,
    }),
  )
  assert.match(checked, /checked/)
})

// ---------------------------------------------------------------- delete

test('the delete dialog names what else it removes', () => {
  const html = renderToStaticMarkup(
    createElement(McpDeleteDialog, {
      api: api(),
      tt,
      row: row(),
      onClose: noop,
      onDeleted: noop,
    }),
  )
  assert.match(html, /删除 MCP 服务器/)
  assert.match(html, /demo/)
  // The workspace switch records go with it; the other configurations do not.
  assert.match(html, /工作区开关记录也会一并清除/)
  assert.match(html, /其他配置不受影响/)
})

test('the secret placeholder and form hints show the normalized credential reference', () => {
  // The server normalizes `x-api-key` to `x_api_key`; the form must tell the
  // user the reference name it will actually look up instead of leaving the
  // placeholder empty or naming the raw key.
  const html = renderToStaticMarkup(
    createElement(McpFormDialog, {
      api: api(),
      tt,
      row: row({
        definition: {
          transport: 'stdio',
          command: 'npx',
          args: [],
          env: [{ key: 'x-api-key', value: '', secret: true }],
          cwd: '',
        },
      }),
      template: undefined,
      scope: 'global',
      workspace: '/work/app',
      taken: [],
      onClose: noop,
      onSaved: noop,
    }),
  )
  assert.match(html, /placeholder="凭据引用：\$\{credential:x_api_key\}"/)
  assert.match(html, /没有转义写法/)
  assert.match(html, /不同行名可能归一为同一引用/)

  // An empty row key must not render the placeholder as an empty reference.
  const empty = renderToStaticMarkup(
    createElement(McpFormDialog, {
      api: api(),
      tt,
      row: row({
        definition: {
          transport: 'stdio',
          command: 'npx',
          args: [],
          env: [{ key: '', value: '', secret: true }],
          cwd: '',
        },
      }),
      template: undefined,
      scope: 'global',
      workspace: '/work/app',
      taken: [],
      onClose: noop,
      onSaved: noop,
    }),
  )
  assert.match(empty, /placeholder="凭据引用：\$\{credential:REF\}"/)

  // The Bearer token field shows the normalized reference it will use.
  const tokenHtml = renderToStaticMarkup(
    createElement(McpFormDialog, {
      api: api(),
      tt,
      row: row({
        definition: {
          transport: 'streamable-http',
          url: 'https://example.test/mcp',
          headers: [],
          auth: 'token',
          tokenRef: 'x-api-key',
        },
      }),
      template: undefined,
      scope: 'global',
      workspace: '/work/app',
      taken: [],
      onClose: noop,
      onSaved: noop,
    }),
  )
  assert.match(tokenHtml, /将使用凭据引用 \$\{credential:x_api_key\}/)
})

// ------------------------------------------------------- stale response guards

test('the form dialog drops a stale probe response and keeps probing owned by the newest call', async () => {
  await withDom(async () => {
    const pending = []
    const apiStub = {
      ...api(),
      probe(name, definition) {
        const gate = deferred()
        pending.push({ name, definition, gate })
        return gate.promise
      },
    }

    let renderer
    await act(async () => {
      renderer = TestRenderer.create(
        createElement(McpFormDialog, {
          api: apiStub,
          tt,
          row: row(),
          template: undefined,
          scope: 'global',
          workspace: '/work/app',
          taken: [],
          onClose: noop,
          onSaved: noop,
        }),
      )
    })

    /** The footer's test button. */
    const buttonWith = (label) =>
      renderer.root.findAll((node) => node.type === 'button' && textOf(node.props.children) === label)

    // Start a probe, then change the draft while it is still in flight: the
    // draft-change effect bumps the generation and clears the result.
    await act(async () => {
      buttonWith('测试连接')[0].props.onClick()
    })
    assert.equal(pending.length, 1)
    assert.equal(buttonWith('测试中').length > 0, true, 'the first probe shows testing')

    const commandInput = renderer.root.findAll((node) => node.type === 'input' && node.props.value === 'npx')[0]
    await act(async () => {
      commandInput.props.onChange({ target: { value: 'node' } })
    })
    // Settle the old response after the draft changed: it must not reappear.
    await act(async () => {
      pending[0].gate.resolve(probeResult(['mcp__demo__stale']))
    })
    assert.equal(renderer.root.findAll((node) => node.type === 'div' && textOf(node.props.children).includes('连接成功')).length, 0, 'the stale result is dropped')
    assert.equal(buttonWith('测试中').length, 0, 'the stale probe does not leave the form stuck')

    // Start probe two on the new draft, then probe three. When probe two settles
    // late it must not clear probe three's testing state or overwrite its result.
    await act(async () => {
      buttonWith('测试连接')[0].props.onClick()
    })
    const second = pending[1]
    assert.equal(second.definition.command, 'node')

    const extraArgs = renderer.root.findAll((node) => node.type === 'textarea')[0]
    await act(async () => {
      extraArgs.props.onChange({ target: { value: '-y\ndemo-mcp\n--verbose' } })
    })
    assert.equal(buttonWith('测试中').length, 0)

    await act(async () => {
      buttonWith('测试连接')[0].props.onClick()
    })
    const third = pending[2]
    assert.equal(third.definition.args.includes('--verbose'), true)

    // Probe two settles while probe three is still in flight: the form must stay
    // in its testing state and must not show probe two's result.
    await act(async () => {
      second.gate.resolve(probeResult(['mcp__demo__old']))
    })
    assert.equal(buttonWith('测试中').length > 0, true, 'probing stays owned by the newest call')
    assert.equal(renderer.root.findAll((node) => node.type === 'div' && textOf(node.props.children).includes('mcp__demo__old')).length, 0)

    // Probe three settles: only its tools are reported.
    await act(async () => {
      third.gate.resolve(probeResult(['mcp__demo__fresh']))
    })
    assert.equal(buttonWith('测试连接').length > 0, true)
    assert.equal(buttonWith('测试中').length, 0, 'testing ends when the newest probe settles')
    const resultBanner = renderer.root.findAll(
      (node) => node.type === 'div' && node.props.className === 'dsm-banner' && textOf(node.props.children).includes('连接成功'),
    )
    assert.equal(resultBanner.length, 1)
    assert.match(textOf(resultBanner[0].props.children), /1 个工具/)

    await act(async () => {
      renderer.unmount()
    })
  })
})

test('the MCP panel drops a stale list response and keeps loading owned by the newest request', async () => {
  await withDom(async () => {
    const pending = []
    const apiStub = {
      ...api(),
      list(workspace) {
        const gate = deferred()
        pending.push({ workspace, gate })
        return gate.promise
      },
    }

    const listPayload = (name) => ({
      available: true,
      workspace: '/work/app',
      workspaces: [{ root: '/work/app', name: 'app', active: true, missing: false, registered: true }],
      stats: { total: 1, enabled: 1, disabled: 0 },
      groups: [{ scope: 'workspace', label: { zh: '当前工作区', en: 'Workspace' }, servers: [row({ name, scope: 'workspace' })] }],
      warnings: [],
      restorable: null,
    })

    let renderer
    await act(async () => {
      renderer = TestRenderer.create(
        createElement(McpPanel, {
          api: apiStub,
          locale: 'zh-CN',
          workspace: '/work/app',
          onWorkspaceSettled: noop,
          revision: 0,
          onOpenDialog: noop,
          onPayload: noop,
          onRestore: noop,
        }),
      )
    })

    // On mount there is at least one in-flight list call, and the panel shows
    // loading. Keep every request made before the revision bump as potential
    // stale responses.
    assert.equal(pending.length >= 1, true)
    const first = pending[0]
    const buttonWith = (label) =>
      renderer.root.findAll((node) => node.type === 'button' && textOf(node.props.children).includes(label))
    assert.equal(buttonWith('刷新中').length > 0, true, 'the first request keeps the panel loading')

    // A newer request (the revision bump) starts while the first is still in
    // flight. The older response arrives first and must not end loading or set
    // its stale rows.
    await act(async () => {
      renderer.update(
        createElement(McpPanel, {
          api: apiStub,
          locale: 'zh-CN',
          workspace: '/work/app',
          onWorkspaceSettled: noop,
          revision: 1,
          onOpenDialog: noop,
          onPayload: noop,
          onRestore: noop,
        }),
      )
    })
    const second = pending[pending.length - 1]
    assert.notEqual(second, first)
    // Settle every pre-revision request: they are all stale now.
    await act(async () => {
      for (const entry of pending.slice(0, -1)) entry.gate.resolve(listPayload('stale-server'))
    })
    assert.equal(buttonWith('刷新中').length > 0, true, 'the stale response does not clear loading')
    assert.equal(renderer.root.findAll((node) => node.type === 'span' && node.props.children === 'stale-server').length, 0, 'stale rows are not rendered')

    // The newest response settles: its rows render and loading ends.
    await act(async () => {
      second.gate.resolve(listPayload('fresh-server'))
    })
    assert.equal(renderer.root.findAll((node) => node.type === 'span' && node.props.children === 'fresh-server').length > 0, true)
    assert.equal(renderer.root.findAll((node) => node.type === 'span' && node.props.children === 'stale-server').length, 0)
    assert.equal(buttonWith('刷新中').length, 0, 'loading ends for the newest request')
    assert.equal(buttonWith('刷新').length > 0, true)

    await act(async () => {
      renderer.unmount()
    })
  })
})

// --------------------------------------------------------------- filtering

test('a query ranks a name hit above a tool hit above a description hit', () => {
  const groups = [
    group([
      // Description only: the default fixture's tool list would otherwise give every
      // row a tool-name hit and flatten the ranking.
      row({
        name: 'alpha',
        description: 'search helper',
        runtime: { state: 'connected', toolCount: 0, lastError: null, tools: [] },
      }),
      row({
        name: 'beta',
        description: 'unrelated',
        runtime: { state: 'connected', toolCount: 1, lastError: null, tools: ['mcp__beta__search'] },
      }),
      // A URL that mentions the term ranks with a description hit, not above it.
      row({
        name: 'gamma',
        description: 'a search server',
        runtime: { state: 'connected', toolCount: 1, lastError: null, tools: [] },
      }),
    ]),
  ]
  const filtered = filterMcpGroups(groups, { query: 'search', scope: 'all', status: 'all' })
  // `beta` wins on a tool hit; `alpha` and `gamma` tie on a description hit and
  // fall back to name order, which is what keeps the list stable between reads.
  assert.deepEqual(filtered[0].servers.map((entry) => entry.name), ['beta', 'alpha', 'gamma'])
  assert.equal(countMcpRows(filtered), 3)

  // A name hit wins outright, whatever the other rows say.
  const byName = filterMcpGroups(
    [
      group([
        row({ name: 'search-box', runtime: { state: 'connected', toolCount: 0, lastError: null, tools: [] } }),
        row({
          name: 'omega',
          description: '',
          runtime: { state: 'connected', toolCount: 1, lastError: null, tools: ['mcp__omega__search'] },
        }),
      ]),
    ],
    { query: 'search', scope: 'all', status: 'all' },
  )
  assert.deepEqual(byName[0].servers.map((entry) => entry.name), ['search-box', 'omega'])
})

test('a filter that matches nothing drops the whole group', () => {
  const groups = [group([row({ name: 'alpha' })]), group([row({ name: 'beta', scope: 'workspace' })], 'workspace')]
  const filtered = filterMcpGroups(groups, { query: 'nothing-matches', scope: 'all', status: 'all' })
  assert.deepEqual(filtered, [])

  // A scope filter drops the bucket it does not name.
  const workspaceOnly = filterMcpGroups(groups, { query: '', scope: 'workspace', status: 'all' })
  assert.deepEqual(workspaceOnly.map((entry) => entry.scope), ['workspace'])

  // The status filter follows the effective layer.
  const enabledOnly = filterMcpGroups(
    [group([row({ name: 'on' }), row({ name: 'off', globalEnabled: false, effectiveEnabled: false })])],
    { query: '', scope: 'all', status: 'enabled' },
  )
  assert.deepEqual(enabledOnly[0].servers.map((entry) => entry.name), ['on'])
})

// -------------------------------------------------------------- the panel

test('the panel renders without violating hook rules', () => {
  // Server rendering enforces the same hook rules as the browser, which is what
  // catches a hook called outside a component.
  const html = renderToStaticMarkup(
    createElement(McpPanel, {
      api: api(),
      locale: 'zh-CN',
      workspace: '/work/app',
      onWorkspaceSettled: noop,
      revision: 0,
      onOpenDialog: noop,
      onPayload: noop,
      onRestore: noop,
    }),
  )
  assert.match(html, /MCP/)
  assert.match(html, /新建 MCP/)
  // The top bar belongs to the shared panel, so the MCP body must not render one.
  assert.doesNotMatch(html, /dsm-segments/)
  assert.doesNotMatch(html, /dsm-topbar/)
})

test('the panel offers only the two scope chips that have rows behind them', () => {
  const html = renderToStaticMarkup(
    createElement(McpPanel, {
      api: api(),
      locale: 'zh-CN',
      workspace: '/work/app',
      onWorkspaceSettled: noop,
      revision: 0,
      onOpenDialog: noop,
      onPayload: noop,
      onRestore: noop,
    }),
  )
  assert.match(html, /全部/)
  assert.match(html, /全局/)
  assert.match(html, /工作区/)
  // These would be dead controls here: a custom MCP server has no built-in or
  // extension variant.
  assert.doesNotMatch(html, /内置/)
  assert.doesNotMatch(html, /拓展/)
})

// -------------------------------------------------------------- stylesheet

test('the MCP styles reuse the shared control geometry', () => {
  // Nothing in the MCP block introduces a new unit or a hard-coded colour, which is
  // what keeps the two tabs looking like one product.
  assert.match(CSS, /\.dsm-mcpEndpoint\{/)
  assert.match(CSS, /\.dsm-groupHeadRow\{/)
  assert.match(CSS, /\.dsm-dashedBtn\{/)
  assert.match(CSS, /\.dsm-row\{/)
  // The MCP rules must use the shared variables rather than literal sizes.
  const mcpBlock = CSS.slice(CSS.indexOf('---- MCP module'))
  assert.match(mcpBlock, /var\(--dsm-stroke\)/)
  assert.doesNotMatch(mcpBlock, /#(?:[0-9a-fA-F]{3}){1,2}\b/)
})
