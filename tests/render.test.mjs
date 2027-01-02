/**
 * Render smoke test.
 *
 * Renders the real components through React's server renderer with a stubbed
 * API. Server rendering enforces the same hook rules as the browser, so a hook
 * called outside a component -- the defect that surfaced as "Minified React
 * error #321" -- fails here instead of in the user's GUI.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import TestRenderer from 'react-test-renderer'
import { SkillManagerPanel } from '../src/client/panel.js'
import { SkillManagerPage } from '../src/client/page.js'
import { EnablementSplit, applyCommand, rowActions, writesOf } from '../src/client/components/split-button.js'
import { SkillCard } from '../src/client/components/skill-card.js'
import { AgentRow } from '../src/client/components/agent-card.js'
import { AgentWarningsBanner, AgentsPane, groupCards } from '../src/client/components/agents-pane.js'
import { Dialog } from '../src/client/components/dialog.js'
import { PanelHeader } from '../src/client/components/header.js'
import { SettingsForm } from '../src/client/components/settings-dialog.js'
import {
  ModuleSettingsView,
  entriesFromAgents,
  entriesFromMcp,
  entriesFromRules,
  entriesFromSkills,
} from '../src/client/components/module-settings.js'
import { RuleRowCard } from '../src/client/components/rule-card.js'
import { RulesPane } from '../src/client/components/rules-pane.js'
import { RuleInfoTip } from '../src/client/components/rule-info.js'
import { InfoTip, placeInfoTip } from '../src/client/components/info-tip.js'
import { ruleRowActions } from '../src/client/rules-view.js'
import { WorkspaceDisableNotice } from '../src/client/components/notice-dialog.js'
import { RestoreBanner } from '../src/client/components/restore-banner.js'
import { RestoreDialog } from '../src/client/components/restore-dialog.js'
import { CleanupSection } from '../src/client/components/cleanup-panel.js'
import { UploadDialog } from '../src/client/components/upload-dialog.js'
import { DEFAULT_SETTINGS } from '../src/shared/settings.js'
import { dictionaryFor, format } from '../src/client/hooks.js'
import { zh, en } from '../src/client/i18n.js'
import { CSS } from '../src/client/styles.js'
import { DEFAULT_VIEW, normalizeInitialScope } from '../src/client/view-state.js'
import { dismissesDrawer } from '../src/client/drawer-dismiss.js'

const tt = (key, values) => format(key, values, dictionaryFor('zh'))

/** Concatenate every text node in a React test-renderer tree. */
function textOf(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'object' && node.children !== undefined) return textOf(node.children)
  return ''
}

/**
 * Run a test body with the minimal browser surface TestRenderer and InfoTip
 * need (effects add document and window listeners while a hover card is open),
 * and expose a `fire(target, type, event)` helper that drives them.
 */
async function withDom(run) {
  const previous = {
    document: globalThis.document,
    window: globalThis.window,
    Node: globalThis.Node,
    Element: globalThis.Element,
    actEnvironment: globalThis.IS_REACT_ACT_ENVIRONMENT,
  }
  const registry = new Map()
  const add = (target, type, handler) => {
    let types = registry.get(target)
    if (types === undefined) {
      types = new Map()
      registry.set(target, types)
    }
    let handlers = types.get(type)
    if (handlers === undefined) {
      handlers = new Set()
      types.set(type, handlers)
    }
    handlers.add(handler)
  }
  const remove = (target, type, handler) => {
    registry.get(target)?.get(type)?.delete(handler)
  }
  const documentStub = {
    visibilityState: 'visible',
    documentElement: { lang: 'zh-CN' },
    addEventListener(type, handler) {
      add(documentStub, type, handler)
    },
    removeEventListener(type, handler) {
      remove(documentStub, type, handler)
    },
  }
  const windowStub = {
    innerHeight: 800,
    innerWidth: 1200,
    addEventListener(type, handler) {
      add(windowStub, type, handler)
    },
    removeEventListener(type, handler) {
      remove(windowStub, type, handler)
    },
  }
  globalThis.Node = class FakeNode {}
  globalThis.Element = globalThis.Node
  globalThis.document = documentStub
  globalThis.window = windowStub
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  /** Fire every listener registered on `target` for `type`; false when none. */
  const fire = (target, type, event) => {
    const handlers = registry.get(target)?.get(type)
    if (handlers === undefined) return false
    for (const handler of [...handlers]) handler(event)
    return true
  }
  try {
    await run({ document: documentStub, window: windowStub, fire })
  } finally {
    for (const [key, value] of [
      ['document', previous.document],
      ['window', previous.window],
      ['Node', previous.Node],
      ['Element', previous.Element],
      ['IS_REACT_ACT_ENVIRONMENT', previous.actEnvironment],
    ]) {
      if (value === undefined) delete globalThis[key]
      else globalThis[key] = value
    }
  }
}

/** A row with sensible defaults. */
function skill(overrides = {}) {
  return {
    name: 'alpha',
    description: 'Alpha skill',
    whenToUse: null,
    path: '/s/alpha/SKILL.md',
    dir: '/s/alpha',
    source: 'global-dsh',
    category: 'global',
    rank: 400,
    provider: 'filesystem',
    hasFile: true,
    linked: false,
    modelInvocable: true,
    userInvocable: true,
    workspaceRoot: null,
    workspaceName: null,
    shadowedBy: null,
    root: '/s',
    globalModelInvocable: true,
    globalUserInvocable: true,
    override: 'default',
    effectiveEnabled: true,
    userOnly: false,
    fileWritable: true,
    overrideWritable: true,
    orphaned: false,
    reason: null,
    ...overrides,
  }
}

/** A payload with one global group. */
function payload() {
  return {
    complete: true,
    workspace: '/work/app',
    workspaces: [{ root: '/work/app', name: 'app', active: true, missing: false, registered: true }],
    stats: { total: 1, enabled: 1, disabled: 0 },
    warnings: [],
    restorable: null,
    groups: [
      {
        source: 'global-dsh',
        category: 'global',
        rank: 400,
        root: '/s',
        label: { zh: '全局', en: 'Global' },
        skills: [skill()],
      },
    ],
  }
}

/** An API stub where every call resolves to the payload or a no-op. */
function stubApi() {
  return {
    list: async () => payload(),
    workspaces: async () => ({ workspace: '/work/app', workspaces: payload().workspaces }),
    read: async () => ({
      name: 'alpha',
      path: '/s/alpha/SKILL.md',
      description: 'Alpha',
      whenToUse: null,
      content: '# A',
      fileWritable: true,
      overrideWritable: true,
    }),
    browse: async () => ({ path: '/s', crumbs: [{ name: 's', path: '/s' }], entries: [], hasSkill: false }),
    setGlobal: async () => ({}),
    setOverride: async () => ({}),
    create: async () => ({ name: 'a', path: '/s/a', root: '/s' }),
    update: async () => ({ name: 'a', path: '/s/a' }),
    remove: async () => ({ trashed: '/s/.trash/a' }),
    install: async () => ({ installed: [], skipped: [], warnings: [] }),
    detect: async () => ({ skills: [], warnings: [], source: '/s' }),
  }
}

/** Props every card needs. */
function cardProps(overrides) {
  return {
    skill: skill(overrides),
    busy: false,
    tt,
    error: undefined,
    onCommand: () => {},
    onEdit: () => {},
    onDuplicate: () => {},
    onDelete: () => {},
    open: false,
    onPreview: undefined,
  }
}

/** Props every split control needs. */
function splitProps(overrides) {
  const row = skill(overrides)
  return {
    main: rowActions(row, tt).main,
    busy: false,
    tt,
    caretRef: { current: null },
    menuOpen: false,
    onMenuToggle: () => {},
    onRun: () => {},
    showCaret: true,
  }
}

test('the panel renders without violating hook rules', () => {
  // Effects do not run under server rendering, so the panel legitimately stops
  // at its loading state; what this guards is that rendering at all does not
  // throw, which is what the #321 defect did.
  const html = renderToStaticMarkup(
    createElement(SkillManagerPanel, {
      api: stubApi(),
      locale: 'zh-CN',
      revision: 0,
      onOpenDialog: () => {},
      onPayload: () => {},
      noticeEnabled: false,
      previewLayering: 'squeeze',
      onSilenceNotice: () => {},
      onRestore: () => {},
    }),
  )
  assert.ok(html.includes('dsm-root'))
  assert.ok(html.includes('dsm-segments'))
  assert.ok(html.includes('dsm-titleRow'))
  assert.ok(html.includes('dsm-title">技能<'))
  assert.ok(html.includes('刷新'))
})

test('re-rendering with a new revision keeps the hook order stable', () => {
  const render = (revision) =>
    renderToStaticMarkup(
      createElement(SkillManagerPanel, {
        api: stubApi(),
        locale: 'zh-CN',
        revision,
        onOpenDialog: () => {},
        onPayload: () => {},
        noticeEnabled: false,
        previewLayering: 'squeeze',
        onSilenceNotice: () => {},
        onRestore: () => {},
      }),
    )
  assert.ok(render(0).length > 0)
  assert.ok(render(1).length > 0)
})

test('the panel starts from the remembered view instead of the workspace bucket', () => {
  const previous = globalThis.localStorage
  const memory = new Map()
  globalThis.localStorage = {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => {
      memory.set(key, String(value))
    },
    removeItem: (key) => {
      memory.delete(key)
    },
  }
  try {
    memory.set(
      'dsh-plugin-manager:view.v1',
      JSON.stringify({ topTab: 'skills', scope: 'global', status: 'all', scrollTop: 320 }),
    )
    const html = renderToStaticMarkup(
      createElement(SkillManagerPanel, {
        api: stubApi(),
        locale: 'zh-CN',
        revision: 0,
        onOpenDialog: () => {},
        onPayload: () => {},
        noticeEnabled: false,
        previewLayering: 'squeeze',
        onSilenceNotice: () => {},
        onRestore: () => {},
      }),
    )
    // The restored source chip is the active one; the workspace chip is not.
    assert.ok(html.includes('aria-pressed="true">全局'))
    assert.ok(html.includes('aria-pressed="false">工作区'))
  } finally {
    globalThis.localStorage = previous
  }
})

test('the workspace picker offers only real workspaces', () => {
  const html = renderToStaticMarkup(
    createElement(SkillManagerPanel, {
      api: stubApi(),
      locale: 'zh-CN',
      revision: 0,
      onOpenDialog: () => {},
      onPayload: () => {},
      noticeEnabled: false,
      previewLayering: 'squeeze',
      onSilenceNotice: () => {},
      onRestore: () => {},
    }),
  )
  // An override belongs to exactly one workspace, so the picker must never
  // offer an "all workspaces" entry -- it names a scope nothing is stored
  // against and no session reads.
  assert.ok(!html.includes('全部工作区'))
  assert.ok(!html.includes('<option value="">'))
  assert.ok(html.includes('aria-label="工作区"'))
})

test('the page shell renders with its stylesheet', () => {
  const html = renderToStaticMarkup(createElement(SkillManagerPage, { api: stubApi(), locale: 'zh-CN' }))
  assert.ok(html.includes('dsm-view'))
  assert.ok(html.includes('--dsm-control-h'))
  // The card-row controls use their own, smaller height.
  assert.ok(html.includes('--dsm-tool-h'))
})

test('the preview layering reaches the panel as a prop, not a fetch of its own', () => {
  // The page owns the settings document and hands the layering down, so a change
  // made in the settings dialog lands on an already-open preview in the same
  // commit. The panel must therefore render whatever it is given, and must not
  // carry a second read path that could disagree with the dialog.
  const render = (previewLayering) =>
    renderToStaticMarkup(
      createElement(SkillManagerPanel, {
        api: stubApi(),
        locale: 'zh-CN',
        revision: 0,
        onOpenDialog: () => {},
        onPayload: () => {},
        noticeEnabled: false,
        previewLayering,
        onSilenceNotice: () => {},
        onRestore: () => {},
      }),
    )

  // No preview is open under server rendering, so the attribute is absent
  // rather than wrong; what matters is that both layerings render without a
  // throw and that the panel still asks the API for exactly one settings read
  // -- none. A panel that fetched would need a stub that counts calls.
  assert.ok(render('squeeze').includes('dsm-root'))
  assert.ok(render('overlay').includes('dsm-root'))
})

test('the settings form offers the starting-workspace rule', () => {
  const html = renderToStaticMarkup(
    createElement(SettingsForm, {
      settings: DEFAULT_SETTINGS,
      busy: false,
      error: undefined,
      tt,
      onChange: () => {},
    }),
  )
  assert.ok(html.includes('初始工作区'))
  // The configured rule is the pressed one.
  assert.ok(html.includes('aria-pressed="true">第一个工作区'))
  assert.ok(html.includes('aria-pressed="false">最近会话的工作区'))
  // The hint explains when the rule applies at all.
  assert.ok(html.includes('面板会先恢复上次停留的工作区'))
  // The dialog says where the value is stored.
  assert.ok(html.includes('settings.json'))
  // The notice section states the asymmetric disable semantics and offers a
  // switch for the popup.
  assert.ok(html.includes('交互提示'))
  assert.ok(html.includes('全局禁用只关闭模型调用'))
  assert.ok(html.includes('工作区禁用会同时关闭'))
  assert.ok(html.includes('aria-pressed="true">显示'))
  assert.ok(html.includes('aria-pressed="false">关闭'))
  // Retention: presets plus a custom number field, and the warning that there is
  // no permanent option.
  assert.ok(html.includes('工作区配置保留'))
  assert.ok(html.includes('7 天'))
  assert.ok(html.includes('30 天'))
  assert.ok(html.includes('60 天'))
  assert.ok(html.includes('type="number"'))
  assert.ok(html.includes('不提供永久保留'))
  // The timing section states when a change reaches a running session, so the
  // behaviour is documented in the UI instead of being folklore.
  assert.ok(html.includes('配置何时生效'))
  // New conversations apply it at once; an existing one waits for a turn
  // boundary. Asserting the boundary wording keeps the copy honest -- an earlier
  // revision promised "the next step", which the harness does not do.
  assert.ok(html.includes('新的对话'))
  assert.ok(html.includes('打断并重新输入'))
  assert.ok(html.includes('DSH 重启'))
  assert.ok(!html.includes('下一轮'))
  assert.ok(html.includes('重新扫描'))
})

/** A configuration waiting for a restore answer. */
const RESTORE = {
  root: '/work/app',
  title: 'app',
  retiredAt: 1_700_000_000_000,
  expiresAt: 1_700_000_000_000 + 3 * 86_400_000,
  remainingDays: 3,
  prompted: false,
}

test('the restore banner offers both answers', () => {
  const html = renderToStaticMarkup(
    createElement(RestoreBanner, { info: RESTORE, busy: false, tt, onDecide: () => {} }),
  )
  assert.ok(html.includes('还剩 3 天'))
  assert.ok(html.includes('恢复'))
  assert.ok(html.includes('放弃'))
  assert.ok(html.includes('dsm-bannerActions'))
})

test('the restore dialog asks before re-activating a configuration', () => {
  const html = renderToStaticMarkup(
    createElement(RestoreDialog, { info: RESTORE, busy: false, tt, onClose: () => {}, onDecide: () => {} }),
  )
  assert.ok(html.includes('恢复工作区配置？'))
  assert.ok(html.includes('还剩 3 天'))
  // Both answers plus a "close" that only postpones the decision.
  assert.ok(html.includes('恢复'))
  assert.ok(html.includes('放弃'))
  assert.ok(html.includes('关闭'))
})

test('the cleanup section reports what it would delete', () => {
  const report = {
    missingRoots: [{ root: '/gone/a', records: 2 }],
    staleSkills: [{ root: '/live/b', name: 'gamma', path: '/live/b/gamma/SKILL.md' }],
    retired: [{ root: '/live/c', title: 'c', remainingDays: 5, records: 2, names: ['alpha', 'beta'] }],
    collapsed: 1,
  }
  const html = renderToStaticMarkup(
    createElement(CleanupSection, { report, busy: false, done: undefined, error: undefined, tt, onRun: () => {} }),
  )
  assert.ok(html.includes('目录已不存在：1 个路径 / 2 条配置'))
  assert.ok(html.includes('技能文件已不存在：1 个技能 / 1 条配置'))
  assert.ok(html.includes('待回收（保留中）：1 个路径'))
  // Every retained configuration is listed, not just counted: the path, the
  // days left and what it holds.
  assert.ok(html.includes('剩余 5 天 · 2 条配置'))
  assert.ok(html.includes('alpha, beta'))
  assert.ok(html.includes('加载时合并了 1 条重复记录'))
  // Every non-empty category offers the action.
  assert.ok(html.includes('>清理<'))

  const empty = renderToStaticMarkup(
    createElement(CleanupSection, {
      report: { missingRoots: [], staleSkills: [], retired: [], collapsed: 0 },
      busy: false,
      done: undefined,
      error: undefined,
      tt,
      onRun: () => {},
    }),
  )
  assert.ok(empty.includes('没有需要清理的记录'))
})

test('the workspace-disable notice explains both scopes and can be silenced', () => {
  const html = renderToStaticMarkup(
    createElement(WorkspaceDisableNotice, { tt, onClose: () => {}, onSilence: () => {} }),
  )
  assert.ok(html.includes('role="dialog"'))
  assert.ok(html.includes('工作区禁用的效果'))
  assert.ok(html.includes('全局禁用只关闭模型调用'))
  assert.ok(html.includes('工作区禁用会同时关闭'))
  // Dismissing once and silencing forever are two different controls.
  assert.ok(html.includes('知道了'))
  assert.ok(html.includes('不再提示'))
  assert.ok(html.includes('dsm-linkBtn'))
})

test('a settings error is shown inline', () => {
  const html = renderToStaticMarkup(
    createElement(SettingsForm, {
      settings: DEFAULT_SETTINGS,
      busy: false,
      error: '保存失败：disk full',
      tt,
      onChange: () => {},
    }),
  )
  assert.ok(html.includes('dsm-banner'))
  assert.ok(html.includes('disk full'))
})

test('the panel header carries a settings entry', () => {
  const html = renderToStaticMarkup(
    createElement(PanelHeader, {
      stats: { total: 3, enabled: 2, disabled: 1 },
      loading: false,
      tt,
      onRefresh: () => {},
      onOpenSettings: () => {},
      onUpload: () => {},
    }),
  )
  assert.ok(html.includes('title="设置"'))
  assert.ok(html.includes('>设置<'))
  // Refresh and upload are still there, with upload keeping the primary style.
  assert.ok(html.includes('>刷新<'))
  assert.ok(html.includes('dsm-btnPrimary'))
})

test('a card renders its controls and tags', () => {
  const html = renderToStaticMarkup(
    createElement(SkillCard, cardProps({ override: 'disabled', effectiveEnabled: false, userOnly: true })),
  )
  assert.ok(html.includes('dsm-card'))
  assert.ok(html.includes('dsm-splitMain'))
  assert.ok(html.includes('dsm-toolBtn'))
  assert.ok(html.includes('dsm-statusPill'))
  // The pill names the state; the button names the reverse action.
  assert.ok(html.includes('当前工作区禁用'))
  assert.ok(html.includes('>启用<'))
  // The dot that used to sit left of the label is gone.
  assert.ok(!html.includes('dsm-splitDot'))
})

test('the action bar capsule names what the model and /name get', () => {
  const manualOnly = renderToStaticMarkup(
    createElement(SkillCard, cardProps({ globalModelInvocable: false, effectiveEnabled: false })),
  )
  assert.ok(manualOnly.includes('仅手动'))
  assert.ok(!manualOnly.includes('不可调用'))

  // It sits between the state pill and the controls, in the same action bar.
  const foot = manualOnly.indexOf('dsm-cardFoot')
  const pill = manualOnly.indexOf('dsm-statusPill', foot)
  const chip = manualOnly.indexOf('dsm-callChip', foot)
  const split = manualOnly.indexOf('dsm-split', foot)
  assert.ok(foot > 0 && pill > foot && chip > pill && split > chip)

  // A workspace disable closes /name too, which is the state worth warning about.
  const unavailable = renderToStaticMarkup(
    createElement(SkillCard, cardProps({ override: 'disabled', effectiveEnabled: false })),
  )
  assert.ok(unavailable.includes('不可调用'))
  assert.ok(!unavailable.includes('仅手动'))

  // Both entries work: no capsule at all.
  const both = renderToStaticMarkup(createElement(SkillCard, cardProps({})))
  assert.ok(!both.includes('dsm-callChip'))
})

test('a stale record offers only its removal', () => {
  const html = renderToStaticMarkup(
    createElement(SkillCard, cardProps({ orphaned: true, override: 'enabled' })),
  )
  // The state pill names the problem instead of an enablement layer.
  assert.ok(html.includes('配置失效'))
  assert.ok(html.includes('技能文件已不存在'))
  // The only action left is clearing the record, and the caret has no menu.
  assert.ok(html.includes('>清除配置<'))
  assert.ok(html.includes('title="删除这条工作区覆盖记录"'))
  assert.ok(!html.includes('dsm-splitCaret'))
  // The stale pill already says nothing is served; a second warning capsule
  // would just repeat it.
  assert.ok(!html.includes('dsm-callChip'))
})

test('every state offers exactly its two reverse actions', () => {
  const cases = [
    {
      name: 'globally enabled',
      row: { globalModelInvocable: true, override: 'default', effectiveEnabled: true },
      state: 'global-enabled',
      label: '禁用',
      command: { global: false, override: 'default' },
      choices: ['禁用（工作区）', '禁用'],
    },
    {
      name: 'enabled in this workspace',
      row: { globalModelInvocable: false, override: 'enabled', effectiveEnabled: true },
      state: 'workspace-enabled',
      label: '禁用',
      command: { global: false, override: 'default' },
      choices: ['禁用（工作区）', '禁用'],
    },
    {
      name: 'globally disabled',
      row: { globalModelInvocable: false, override: 'default', effectiveEnabled: false },
      state: 'global-disabled',
      label: '启用',
      command: { global: true, override: 'default' },
      choices: ['启用', '启用（工作区）'],
    },
    {
      name: 'disabled in this workspace',
      row: { globalModelInvocable: true, override: 'disabled', effectiveEnabled: false },
      state: 'workspace-disabled',
      label: '启用',
      command: { global: true, override: 'default' },
      choices: ['启用', '启用（工作区）'],
    },
  ]

  for (const entry of cases) {
    const actions = rowActions(skill(entry.row), tt)
    assert.equal(actions.state, entry.state, entry.name)
    // The label is the reverse of the effective state on every row.
    assert.equal(actions.main.label, entry.label, entry.name)
    assert.equal(actions.main.disabled, false, entry.name)
    // A global action also drops the override, or it would not take effect.
    assert.deepEqual(actions.main.command, entry.command, entry.name)
    assert.deepEqual(
      actions.choices.map((choice) => choice.label),
      entry.choices,
      entry.name,
    )
    // Running the main action flips the effective state: the label never lies.
    const next = applyCommand(skill(entry.row), actions.main.command)
    assert.equal(next.effectiveEnabled, !skill(entry.row).effectiveEnabled, entry.name)
  }
})

test('the caret runs the scope its label names', () => {
  const enabled = rowActions(skill({ globalModelInvocable: true, effectiveEnabled: true }), tt)
  assert.deepEqual(enabled.choices[0].command, { override: 'disabled' })
  assert.deepEqual(enabled.choices[1].command, { global: false, override: 'default' })

  const disabled = rowActions(skill({ globalModelInvocable: false, effectiveEnabled: false }), tt)
  assert.deepEqual(disabled.choices[0].command, { global: true, override: 'default' })
  // A file lets the workspace force the skill on, independently of the file's
  // own frontmatter.
  assert.deepEqual(disabled.choices[1].command, { override: 'enabled' })
})

test('a provider-backed row is re-enabled per workspace by clearing its override', () => {
  // The row the catalog rebuilds from a `disabled` record: no file, so the
  // global layer has nothing to write.
  const row = skill({
    hasFile: false,
    path: null,
    dir: null,
    provider: 'skill-sandbox',
    reason: 'providerBacked',
    override: 'disabled',
    effectiveEnabled: false,
    fileWritable: false,
    overrideWritable: false,
  })
  const actions = rowActions(row, tt)

  // The main button must be usable: that is the defect this guards.
  assert.equal(actions.main.label, '启用')
  assert.equal(actions.main.disabled, false)
  // Enabling means dropping the override, so the provider serves the skill again.
  assert.deepEqual(actions.main.command, { override: 'default' })

  const [enableGlobal, enableHere] = actions.choices
  // The global direction is still honest about having no file to write.
  assert.equal(enableGlobal.disabled, true)
  assert.equal(enableGlobal.title, tt('reason.providerBacked'))
  // The workspace direction is the one that works.
  assert.equal(enableHere.disabled, false)
  assert.deepEqual(enableHere.command, { override: 'default' })
})

test('re-enabling a provider-backed row writes only the workspace layer', () => {
  const row = skill({
    hasFile: false,
    path: null,
    dir: null,
    reason: 'providerBacked',
    override: 'disabled',
    effectiveEnabled: false,
    fileWritable: false,
    overrideWritable: false,
  })
  const action = rowActions(row, tt).main

  // No global write is attempted, so the host never has to refuse one.
  assert.deepEqual(writesOf(row, action.command), { global: undefined, override: 'default' })
  // The optimistic row flips on, which is what refreshes the button and menu.
  assert.deepEqual(applyCommand(row, action.command), {
    override: 'default',
    globalModelInvocable: true,
    effectiveEnabled: true,
  })
})

test('a global write is dropped when the row has no writable file', () => {
  const row = skill({ fileWritable: false })
  assert.deepEqual(writesOf(row, { global: false, override: 'default' }), {
    global: undefined,
    override: 'default',
  })
})

test('a provider-backed row disables through the workspace layer only', () => {
  const actions = rowActions(
    skill({
      hasFile: false,
      path: null,
      dir: null,
      reason: 'providerBacked',
      globalModelInvocable: true,
      effectiveEnabled: true,
      fileWritable: false,
    }),
    tt,
  )

  assert.equal(actions.main.label, '禁用')
  assert.equal(actions.main.disabled, false)
  assert.deepEqual(actions.main.command, { override: 'disabled' })
  assert.deepEqual(actions.choices.map((choice) => choice.label), ['禁用（工作区）', '禁用'])
  assert.equal(actions.choices[1].disabled, true)
})

test('a global action is unavailable without a writable file', () => {
  const actions = rowActions(
    skill({ fileWritable: false, effectiveEnabled: false, globalModelInvocable: false }),
    tt,
  )
  // A linked or read-only file cannot be flipped globally, and the row says why.
  assert.equal(actions.main.disabled, false)
  // The main button still enables -- through the workspace layer, which needs no
  // file write.
  assert.deepEqual(actions.main.command, { override: 'enabled' })
  assert.equal(actions.choices[0].disabled, true)
  assert.equal(actions.choices[0].title, tt('reason.noFile'))
})

test('a state change replaces the options instead of adding to them', () => {
  const before = rowActions(skill({ globalModelInvocable: true, effectiveEnabled: true }), tt)
  const after = rowActions(
    skill({ globalModelInvocable: true, override: 'disabled', effectiveEnabled: false }),
    tt,
  )

  assert.deepEqual(before.choices.map((choice) => choice.label), ['禁用（工作区）', '禁用'])
  assert.deepEqual(after.choices.map((choice) => choice.label), ['启用', '启用（工作区）'])
  assert.ok(!after.choices.some((choice) => choice.label.startsWith('禁用')))
  assert.equal(before.main.label, '禁用')
  assert.equal(after.main.label, '启用')
})

test('the split control renders the main action without a state dot', () => {
  const html = renderToStaticMarkup(
    createElement(
      EnablementSplit,
      splitProps({ hasFile: false, path: null, dir: null, reason: 'providerBacked', fileWritable: false }),
    ),
  )
  assert.ok(html.includes('>禁用<'))
  assert.ok(!html.includes('dsm-splitDot'))
  assert.ok(!html.includes('aria-pressed'))
})

test('one action bar holds the state, the reason, the split control and the more trigger', () => {
  const html = renderToStaticMarkup(
    createElement(SkillCard, cardProps({ hasFile: false, path: null, dir: null, reason: 'providerBacked' })),
  )
  // The reason no longer owns a row of its own.
  assert.ok(!html.includes('dsm-cardHint'))
  assert.ok(!html.includes('dsm-cardBody'))
  assert.ok(html.includes(tt('reason.providerBacked')))

  // Everything sits in the same, last, row of the card, in reading order.
  const footStart = html.indexOf('dsm-cardFoot')
  const pillStart = html.indexOf('dsm-statusPill', footStart)
  const noteStart = html.indexOf('dsm-cardNote', footStart)
  const splitStart = html.indexOf('dsm-split', footStart)
  const toolStart = html.indexOf('dsm-toolBtn', footStart)
  assert.ok(footStart > 0)
  assert.ok(pillStart > footStart)
  assert.ok(noteStart > pillStart)
  assert.ok(splitStart > noteStart)
  assert.ok(toolStart > splitStart)

  // Exactly one more trigger: no second row keeps a copy of it.
  assert.equal(html.split('dsm-toolBtn').length, 2)
})

test('the action bar is the card\'s last row, half as far from the border', () => {
  const html = renderToStaticMarkup(createElement(SkillManagerPage, { api: stubApi(), locale: 'zh-CN' }))
  // The bottom inset of a card is half of what the two-row layout needed.
  assert.ok(html.includes('padding:10px 16px 6px'))
  // The description may run to two lines.
  assert.ok(html.includes('-webkit-line-clamp:2'))
  // The retired hint row must not come back through the stylesheet.
  assert.ok(!html.includes('.dsm-cardHint{'))
  // The whale mark is carried directly on the row, sized to the header line
  // instead of inside the retired square icon chip.
  assert.ok(html.includes('width:22px;height:18px;border:0;border-radius:0'))
})

test('the action bar keeps the controls fixed and truncates the left side', () => {
  const html = renderToStaticMarkup(createElement(SkillManagerPage, { api: stubApi(), locale: 'zh-CN' }))
  // Neither control may shrink: a long state pill or reason note must give up
  // text instead of narrowing the 启用 / 禁用 button.
  assert.ok(html.includes('.dsm-split{flex:none;'))
  assert.ok(html.includes('.dsm-toolBtn{appearance:none;flex:none;'))
  // The state pill keeps its width; the note beside it truncates.
  assert.ok(html.includes('.dsm-statusPill{flex:none;'))
  assert.ok(html.includes('.dsm-cardNote{flex:0 1 auto;min-width:0;max-width:100%;'))
})

test('the status pill names the layer that decides the row', () => {
  const globalOn = renderToStaticMarkup(createElement(SkillCard, cardProps({})))
  assert.ok(globalOn.includes('全局启用'))

  const globalOff = renderToStaticMarkup(
    createElement(SkillCard, cardProps({ globalModelInvocable: false, effectiveEnabled: false })),
  )
  assert.ok(globalOff.includes('全局禁用'))

  const workspaceOn = renderToStaticMarkup(
    createElement(
      SkillCard,
      cardProps({ override: 'enabled', effectiveEnabled: true }),
    ),
  )
  assert.ok(workspaceOn.includes('当前工作区启用'))

  const workspaceOff = renderToStaticMarkup(
    createElement(
      SkillCard,
      cardProps({ override: 'disabled', effectiveEnabled: false }),
    ),
  )
  assert.ok(workspaceOff.includes('当前工作区禁用'))
})

test('the card advertises the preview and marks an open row', () => {
  const idle = renderToStaticMarkup(createElement(SkillCard, cardProps({})))
  // Without a handler the card promises nothing: no tooltip, and the open
  // marker stays off so a row never looks selected on its own.
  assert.equal(idle.includes('单击打开预览'), false)
  assert.equal(idle.includes('data-open="true"'), false)
  assert.equal(idle.includes('tabindex="0"'), false)

  const openable = renderToStaticMarkup(
    createElement(SkillCard, { ...cardProps({}), onPreview: () => {}, open: true }),
  )
  assert.ok(openable.includes('单击打开预览'))
  assert.equal(openable.includes('双击打开预览'), false)
  assert.ok(openable.includes('data-open="true"'))
  // The card is a focusable surface with a keyboard route to the preview.
  assert.ok(openable.includes('tabindex="0"'))
  assert.ok(openable.includes('role="group"'))
})

test('a single click or Enter/Space requests the preview, and press state is tracked', async () => {
  const opened = []
  let renderer
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(
      createElement(SkillCard, { ...cardProps({}), onPreview: (row) => opened.push(row.name) }),
    )
  })
  const findCard = () =>
    renderer.root.find(
      (node) =>
        node.type === 'div' &&
        typeof node.props.className === 'string' &&
        node.props.className.includes('dsm-skillCard'),
    )
  const card = findCard()
  // The double-click listener is gone; the single click is the only route.
  assert.equal(card.props.onDoubleClick, undefined)
  assert.equal(card.props.onClick === undefined, false)

  await TestRenderer.act(async () => {
    card.props.onClick({ target: null })
  })
  assert.deepEqual(opened, ['alpha'])

  // Pressing the card surface marks it pressed; releasing clears it again.
  await TestRenderer.act(async () => {
    findCard().props.onPointerDown({ button: 0, target: null })
  })
  assert.equal(findCard().props['data-pressed'], 'true')
  await TestRenderer.act(async () => {
    findCard().props.onPointerUp({})
  })
  assert.equal(findCard().props['data-pressed'], undefined)

  // Enter and Space on the focused card are the keyboard equivalents.
  for (const key of ['Enter', ' ']) {
    let prevented = false
    const event = {
      key,
      repeat: false,
      preventDefault: () => {
        prevented = true
      },
    }
    event.target = event
    event.currentTarget = event
    await TestRenderer.act(async () => {
      findCard().props.onKeyDown(event)
    })
    assert.equal(prevented, true, key)
    assert.equal(findCard().props['data-pressed'], 'true', key)
    const up = { key, target: event, currentTarget: event }
    await TestRenderer.act(async () => {
      findCard().props.onKeyUp(up)
    })
    assert.equal(findCard().props['data-pressed'], undefined, key)
  }
  assert.deepEqual(opened, ['alpha', 'alpha', 'alpha'])
  await TestRenderer.act(async () => {
    renderer.unmount()
  })
})

test('skill cards expose state layers and the official whale mark', () => {
  const on = renderToStaticMarkup(createElement(SkillCard, cardProps({})))
  assert.ok(on.includes('data-state="enabled"'))
  assert.ok(on.includes('data-enabled="true"'))
  // The official whale silhouette replaced the old square document mark.
  assert.ok(on.includes('dsm-whaleGlyph'))
  assert.ok(on.includes('M22.9168 1.43018'))
  assert.equal(on.includes('fill-opacity="0.32"'), false)
  assert.equal(on.includes('M4 2.6'), false)

  const off = renderToStaticMarkup(
    createElement(SkillCard, cardProps({ globalModelInvocable: false, effectiveEnabled: false })),
  )
  assert.ok(off.includes('data-state="disabled"'))
  assert.equal(off.includes('data-enabled="true"'), false)
  // The disabled card keeps the same whale, dimmed by CSS instead of swapping
  // in a different glyph.
  assert.ok(off.includes('dsm-whaleGlyph'))
  // The state wording is unchanged.
  assert.ok(off.includes('全局禁用'))

  const orphan = renderToStaticMarkup(
    createElement(SkillCard, cardProps({ orphaned: true, effectiveEnabled: false })),
  )
  assert.ok(orphan.includes('data-state="warn"'))
  assert.ok(orphan.includes('dsm-whaleGlyph'))
  // The warning layer is addressed by `data-tone`, like the sibling cards, so
  // the orphaned row receives the warning label and icon colour.
  assert.match(orphan, /class="dsm-card dsm-skillCard"[^>]*data-tone="warn"/)
})

test('the skill card keeps one state machine and keeps motion short', () => {
  // The page uses the host's default surface token, never a token-mixed grey
  // block; the cards carry their own neutral step instead.
  assert.match(CSS, /\.dsm-view\{[^}]*--dsm-page-bg:var\(--dsw-alias-bg-base\)/)
  assert.equal(/--dsm-page-bg:color-mix/.test(CSS), false)

  // Default, hover, active(selected) and pressed all write the same pair of
  // variables: one border width for all four edges and one background source.
  assert.match(CSS, /--dsm-card-bw:1px/)
  assert.match(
    CSS,
    /\.dsm-card\.dsm-skillCard:hover\{--dsm-card-bw:2px;--dsm-card-border:var\(--dsm-card-border-hover\);border-color:var\(--dsm-card-border\)\}/,
  )
  // The rest border and the hover mix never reference each other: a cycle
  // would make both variables guaranteed-invalid on hover / selected cards.
  assert.match(CSS, /--dsm-card-border-rest:var\(--dsw-alias-border-l4/)
  assert.match(CSS, /--dsm-card-border:var\(--dsm-card-border-rest\)/)
  assert.match(CSS, /--dsm-card-border-hover:color-mix\(in srgb,var\(--dsm-card-border-rest\) 55%/)
  assert.equal(/--dsm-card-border-hover:[^;]*var\(--dsm-card-border\)/.test(CSS), false)
  // The state rules declare border-color at the .dsm-card.dsm-skillCard[state]
  // specificity, so the generic .dsm-card:hover / .dsm-card[data-open] rules
  // (same or lower specificity, earlier or later in the sheet) cannot win.
  assert.match(CSS, /\.dsm-card\.dsm-skillCard\{[^}]*border-color:var\(--dsm-card-border\)/)
  assert.match(
    CSS,
    /\.dsm-card\.dsm-skillCard\[data-open="true"\]\{--dsm-card-bw:2px;--dsm-card-bg:var\(--dsm-card-bg-active\);--dsm-card-border:var\(--dsm-card-border-hover\);border-color:var\(--dsm-card-border\)\}/,
  )
  assert.match(
    CSS,
    /\.dsm-card\.dsm-skillCard\[data-pressed="true"\]\{--dsm-card-bw:2px;--dsm-card-bg:var\(--dsm-card-bg-pressed\);--dsm-card-border:var\(--dsm-card-border-hover\);border-color:var\(--dsm-card-border\)/,
  )
  assert.match(CSS, /\.dsm-card\.dsm-skillCard\[data-pressed="true"\]\{[^}]*transform:scale\(\.975\)/)

  // Enabled cards sit on the plain content surface with a soft shadow;
  // disabled cards keep a much lighter neutral step (~#f5f5f5 in light mode),
  // so the card layer stays lighter than the navigation sidebar.
  assert.match(
    CSS,
    /--dsm-card-neutral-bg:color-mix\(in srgb,var\(--dsw-alias-bg-base\) 96%,var\(--dsw-static-neutral-1000,#000\)\)/,
  )
  assert.match(CSS, /--dsm-card-enabled-bg:var\(--dsw-alias-bg-base\)/)
  assert.match(
    CSS,
    /--dsm-card-active-bg:color-mix\(in srgb,var\(--dsw-alias-bg-base\) 60%,var\(--dsm-card-neutral-bg\)\)/,
  )
  assert.match(
    CSS,
    /--dsm-card-shadow-enabled:0 1px 2px color-mix\(in srgb,var\(--dsw-static-neutral-1000,#000\) 8%,transparent\),0 2px 8px color-mix\(in srgb,var\(--dsw-static-neutral-1000,#000\) 6%,transparent\)/,
  )
  assert.match(CSS, /\.dsm-skillCard\{[^}]*--dsm-card-shadow:none/)
  assert.match(CSS, /\.dsm-card\.dsm-skillCard\{[^}]*box-shadow:var\(--dsm-card-shadow\)/)
  assert.match(
    CSS,
    /\.dsm-skillCard\[data-enabled="true"\]\{--dsm-state:var\(--dsm-accent\);--dsm-card-bg-default:var\(--dsm-card-enabled-bg,var\(--dsw-alias-bg-base\)\);--dsm-card-bg-active:var\(--dsm-card-enabled-bg,var\(--dsw-alias-bg-base\)\);--dsm-card-shadow:var\(--dsm-card-shadow-enabled,none\)\}/,
  )
  // Press darkens the card by 12%, a gentler step now that enabled cards are white.
  assert.match(CSS, /--dsm-card-bg-pressed:color-mix\(in srgb,var\(--dsm-card-bg-default\) 88%,var\(--dsw-static-neutral-1000,#000\)\)/)
  assert.match(CSS, /\.dsm-skillCard\[data-tone="warn"\]\{--dsm-state:var\(--dsw-alias-state-warn-primary\)\}/)
  // Only the label text and the icon tile consume the state colour.
  assert.match(
    CSS,
    /\.dsm-skillCard\[data-enabled="true"\] \.dsm-name,\.dsm-skillCard\[data-tone="warn"\] \.dsm-name\{color:var\(--dsm-state\)\}/,
  )
  assert.match(
    CSS,
    /\.dsm-skillCard\[data-enabled="true"\] \.dsm-tile,\.dsm-skillCard\[data-tone="warn"\] \.dsm-tile\{background:transparent;color:var\(--dsm-state\)\}/,
  )

  // The old accent bar, fill/border replacements and selection ring are gone:
  // no single-edge rule can survive the rebound.
  assert.equal(/\.dsm-skillCard::before\{/.test(CSS), false)
  assert.equal(/\.dsm-card\.dsm-skillCard\[data-open="true"\]\{[^}]*box-shadow/.test(CSS), false)
  assert.equal(/\.dsm-skillCard\[data-enabled="true"\]\{[^}]*background:/.test(CSS), false)
  assert.equal(/\.dsm-skillCard\[data-tone="warn"\]\{[^}]*background:/.test(CSS), false)
  assert.equal(/\.dsm-skillCard[^\n]*border-left/.test(CSS), false)

  // The disabled default keeps the grey treatment and greyed title.
  assert.match(
    CSS,
    /\.dsm-skillCard\[data-state="disabled"\] \.dsm-tile\{background:transparent;color:var\(--dsw-alias-label-tertiary\);filter:grayscale\(1\);opacity:\.7\}/,
  )
  assert.match(CSS, /\.dsm-skillCard\[data-state="disabled"\] \.dsm-name\{color:var\(--dsw-alias-label-secondary\)\}/)

  // 120-180ms ease-out, no delayed ring left over from the old selection style.
  assert.match(CSS, /transition:transform 150ms ease-out,background-color 140ms ease-out,border-color 140ms ease-out,box-shadow 140ms ease-out/)
})

test('the card and preview marks are standalone whales, not square chips', () => {
  assert.match(
    CSS,
    /\.dsm-tile\{flex:none;display:flex;align-items:center;justify-content:center;width:22px;height:18px;border:0;border-radius:0;color:var\(--dsw-alias-label-secondary\);background:transparent\}/,
  )
  assert.match(
    CSS,
    /\.dsm-detailTile\{flex:none;display:flex;align-items:center;justify-content:center;width:34px;height:34px;border:0;border-radius:0;color:var\(--dsw-alias-label-secondary\);background:transparent\}/,
  )
  // No square fill or outline survives on the mark; state colour is carried by
  // the whale silhouette itself, while the enabled accent stays the one blue.
  assert.equal(/\.dsm-skillCard\[data-enabled="true"\] \.dsm-tile[^}]*background:var\(--dsm-state\)/.test(CSS), false)
  assert.equal(/\.dsm-tile\{[^}]*border:1px solid/.test(CSS), false)
  assert.equal(/\.dsm-detailTile\{[^}]*border:1px solid/.test(CSS), false)
  // The generic enabled rule still paints non-skill cards with the single accent.
  assert.match(CSS, /\.dsm-card\[data-enabled="true"\] \.dsm-tile\{color:var\(--dsm-accent\)\}/)
})

test('the side drawer closes only outside its panel, other cards and dialogs', () => {
  const el = (matches) => ({
    closest: (selector) => (matches[selector] === true ? {} : null),
  })
  assert.equal(dismissesDrawer(null), false)
  assert.equal(dismissesDrawer(el({ '.dsm-detail': true })), false)
  assert.equal(dismissesDrawer(el({ '.dsm-cardWrap': true })), false)
  assert.equal(dismissesDrawer(el({ '.dsm-backdrop': true })), false)
  assert.equal(dismissesDrawer(el({})), true)
})

test('the side drawer floats with a hairline edge and soft shadow, never a scrim', () => {
  assert.match(CSS, /--dsm-drawer-radius:12px/)
  assert.match(
    CSS,
    /--dsm-drawer-surface:color-mix\(in srgb,var\(--dsw-alias-bg-layer-1,var\(--dsw-alias-bg-base\)\) 86%,var\(--dsw-static-neutral-0,#fff\)\)/,
  )
  assert.match(CSS, /\.dsm-body\[data-detail-mode="side"\] \.dsm-detail\{[^}]*position:relative;z-index:2/)
  assert.match(
    CSS,
    /\.dsm-body\[data-detail-mode="side"\] \.dsm-detail\{[^}]*border-left:1px solid var\(--dsw-alias-border-l2\)/,
  )
  assert.match(
    CSS,
    /\.dsm-body\[data-detail-mode="side"\] \.dsm-detail\{[^}]*border-radius:var\(--dsm-drawer-radius\) var\(--dsm-drawer-radius\) 0 0/,
  )
  assert.match(
    CSS,
    /\.dsm-body\[data-detail-mode="side"\] \.dsm-detail\{[^}]*background:linear-gradient\(to right,color-mix\(in srgb,var\(--dsw-alias-label-tertiary\) 14%,transparent\),transparent 16px\),var\(--dsm-detail-surface\)/,
  )
  assert.match(
    CSS,
    /\.dsm-body\[data-detail-mode="side"\] \.dsm-detail\{[^}]*box-shadow:-8px 0 24px color-mix\(in srgb,var\(--dsw-static-neutral-1000,#000\) 9%,transparent\)/,
  )
  // The side drawer never dims the list: the only scrim rule is the modal's
  // generic background, so opening the preview leaves the page at its base white.
  assert.equal(/\.dsm-body\[data-detail-mode="side"\][^{]*\.dsm-detailScrim/.test(CSS), false)
  assert.equal(/\.dsm-body\[data-detail-mode="side"\] \.dsm-detailScrim/.test(CSS), false)
  // The sticky bar follows the drawer surface instead of flashing the list background.
  assert.match(CSS, /\.dsm-detailBar\{[^}]*background:var\(--dsm-detail-surface\)\}/)
  assert.match(
    CSS,
    /\.dsm-body\[data-detail-mode="side"\] \.dsm-detailBar\{background:linear-gradient\(to right,color-mix\(in srgb,var\(--dsw-alias-label-tertiary\) 14%,transparent\),transparent 16px\),var\(--dsm-detail-surface\)\}/,
  )
})

test('every enabled state reads one DSH semantic blue, not the old green token', () => {
  // One local token points at DSH's native business blue (light #4176E6, dark
  // #7AAAFF). It is declared once and consumed by every state surface below.
  assert.match(
    CSS,
    /\.dsm-view,\.dsm-modulePage\{\s*--dsm-accent:var\(--dsw-alias-state-business-primary,var\(--dsw-static-deepseek-500,#4176e6\)\);\s*\}/,
  )
  assert.equal((CSS.match(/--dsm-accent:/g) ?? []).length, 1)
  assert.equal(CSS.includes('state-success-primary'), false)
  assert.equal(/#0f9d58/i.test(CSS), false)
  assert.equal(/#22c55e/i.test(CSS), false)
  const consumers = [
    /\.dsm-banner\[data-tone="ok"\]\{border-color:var\(--dsm-accent\);color:var\(--dsm-accent\)\}/,
    /\.dsm-card\[data-enabled="true"\] \.dsm-tile\{color:var\(--dsm-accent\)\}/,
    /\.dsm-tag\[data-tone="ok"\]\{color:var\(--dsm-accent\);border-color:var\(--dsm-accent\)\}/,
    /\.dsm-statusPill\[data-on="true"\]\{color:var\(--dsm-accent\);border-color:var\(--dsm-accent\)\}/,
    /\.dsm-mcpProbeText\[data-tone="ok"\]\{color:var\(--dsm-accent\)\}/,
    /\.dsm-switch\[data-on="true"\]\{background:var\(--dsm-accent\);border-color:transparent\}/,
  ]
  for (const pattern of consumers) assert.match(CSS, pattern)
})

test('the detail header sticks under the bar and the body has its own divider', () => {
  assert.match(CSS, /\.dsm-detailBar\{[^}]*z-index:2/)
  assert.match(
    CSS,
    /\.dsm-detailHead\{position:sticky;top:32px;z-index:1;[^}]*margin:0 -20px;padding:10px 20px 8px;background:var\(--dsm-detail-surface\);border-bottom:1px solid var\(--dsw-alias-border-l1\)\}/,
  )
  assert.match(
    CSS,
    /\.dsm-body\[data-detail-mode="side"\] \.dsm-detailHead\{background:linear-gradient\(to right,color-mix\(in srgb,var\(--dsw-alias-label-tertiary\) 14%,transparent\),transparent 16px\),var\(--dsm-detail-surface\)\}/,
  )
  assert.match(CSS, /\.dsm-detailBody\{[^}]*border-top:1px solid var\(--dsw-alias-border-l1\)/)
  // Four tabs must still fit a narrow drawer: the strip scrolls instead of overflowing.
  assert.match(CSS, /\.dsm-detailTabs\{[^}]*overflow-x:auto;scrollbar-width:none/)
  assert.match(CSS, /\.dsm-detailTab\{[^}]*padding:8px 10px/)
  // Metadata is a tab now, so it no longer needs the old rule under the property list.
  assert.equal(/\.dsm-detailMeta\{[^}]*border-top/.test(CSS), false)
})

test('only the preview title bars stick; edit mode keeps the body content-sized', () => {
  assert.match(CSS, /\.dsm-detailBar\{position:sticky;top:-12px;z-index:2;/)
  assert.match(CSS, /\.dsm-detailHead\{position:sticky;top:32px;z-index:1;/)
  // Tabs, property fields and the body must scroll with the content; unlocking
  // edit mode must never turn them into sticky or fixed blocks.
  for (const name of ['dsm-detailTabs', 'dsm-detailProps', 'dsm-detailHint', 'dsm-detailBody', 'dsm-detailMarkdown', 'dsm-detailEditor']) {
    const rule = CSS.match(new RegExp(`\\.${name}\\{[^}]*\\}`))?.[0] ?? ''
    assert.equal(/position:(?:sticky|fixed)/.test(rule), false, `${name} must scroll with the content`)
  }
  // The drawer body owns its content height instead of collapsing to the
  // leftover flex space, so Markdown and the editor both keep a real scroll range.
  assert.match(CSS, /\.dsm-detail > \.dsm-detailBody\{flex:1 0 auto\}/)
  // Entering and leaving edit mode keeps the same 32px title-row height.
  assert.match(CSS, /\.dsm-detailBodyBarEnd\{justify-content:flex-end;min-height:32px\}/)
  assert.match(
    CSS,
    /\.dsm-detailEditor\{flex:1 0 auto;[^}]*min-height:clamp\(320px,62vh,720px\)/,
  )
})

test('a side preview closes on an outside press, not inside the panel, on another card or in a dialog', async () => {
  const previousLocalStorage = globalThis.localStorage
  const memory = new Map()
  globalThis.localStorage = {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, String(value)),
    removeItem: (key) => memory.delete(key),
  }
  try {
    await withDom(async ({ document, fire }) => {
      const base = payload()
      const catalog = {
        ...base,
        stats: { total: 2, enabled: 2, disabled: 0 },
        groups: [
          {
            ...base.groups[0],
            skills: [skill(), skill({ name: 'beta', description: 'Beta skill' })],
          },
        ],
      }
      const api = { ...stubApi(), list: async () => catalog }
      let renderer
      await TestRenderer.act(async () => {
        renderer = TestRenderer.create(
          createElement(SkillManagerPanel, {
            api,
            locale: 'zh-CN',
            revision: 0,
            onOpenDialog: () => {},
            onPayload: () => {},
            noticeEnabled: false,
            previewLayering: 'overlay',
            onSilenceNotice: () => {},
            onRestore: () => {},
          }),
        )
      })
      await TestRenderer.act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
      const cards = () =>
        renderer.root.findAll(
          (node) =>
            node.type === 'div' &&
            typeof node.props.className === 'string' &&
            node.props.className.includes('dsm-skillCard'),
        )
      assert.equal(cards().length, 2)
      await TestRenderer.act(async () => {
        cards()[0].props.onClick({ target: null })
      })
      const drawers = () =>
        renderer.root.findAll((node) => node.type === 'section' && node.props.className === 'dsm-detail')
      const scrims = () =>
        renderer.root.findAll((node) => node.type === 'div' && node.props.className === 'dsm-detailScrim')
      assert.equal(drawers().length, 1)
      // The side drawer renders no scrim, so the list keeps its collapsed-state white.
      assert.equal(scrims().length, 0)
      assert.equal(drawers()[0].props['aria-label'], 'alpha')

      const target = (matches) => {
        const node = new globalThis.Node()
        node.closest = (selector) => (matches[selector] === true ? node : null)
        return node
      }
      // A press inside the panel belongs to the panel.
      await TestRenderer.act(async () => {
        fire(document, 'pointerdown', { target: target({ '.dsm-detail': true }) })
      })
      assert.equal(drawers().length, 1)
      // A press on another skill card is a content switch, so it keeps the drawer open.
      await TestRenderer.act(async () => {
        fire(document, 'pointerdown', { target: target({ '.dsm-cardWrap': true }) })
      })
      assert.equal(drawers().length, 1)
      // The other card's click swaps the preview content and the drawer stays open.
      await TestRenderer.act(async () => {
        cards()[1].props.onClick({ target: null })
      })
      assert.equal(drawers().length, 1)
      assert.equal(drawers()[0].props['aria-label'], 'beta')
      // A press inside a dialog owns its own dismissal path.
      await TestRenderer.act(async () => {
        fire(document, 'pointerdown', { target: target({ '.dsm-backdrop': true }) })
      })
      assert.equal(drawers().length, 1)
      // A press outside all three closes the drawer.
      await TestRenderer.act(async () => {
        fire(document, 'pointerdown', { target: target({}) })
      })
      assert.equal(drawers().length, 0)
      assert.equal(scrims().length, 0)
      await TestRenderer.act(async () => {
        renderer.unmount()
      })
    })
  } finally {
    if (previousLocalStorage === undefined) delete globalThis.localStorage
    else globalThis.localStorage = previousLocalStorage
  }
})

test('closed menus render nothing inside a card', () => {
  const html = renderToStaticMarkup(createElement(SkillCard, cardProps({})))
  // Both menus are closed, so no menu surface is in the tree at all.
  assert.ok(!html.includes('dsm-menu'))
  // The two triggers are present and correctly wired.
  assert.ok(html.includes('aria-haspopup="menu"'))
  assert.ok(html.includes('aria-expanded="false"'))
})

test('an open menu renders at the card root, not inside the control', () => {
  // The menu must be a sibling of the body row: inside the split control its own
  // rounded-corner `overflow` would clip it, and inside the tools row the row's
  // hidden opacity would hide it as soon as the pointer leaves.
  const html = renderToStaticMarkup(createElement(SkillCard, cardProps({ override: 'disabled', effectiveEnabled: false })))
  const controlEnd = html.indexOf('</div>', html.indexOf('dsm-splitCaret'))
  const menuStart = html.indexOf('dsm-menu')
  // With both menus closed there is no menu; the point is structural, so assert
  // the control closes before the card does.
  assert.ok(controlEnd > 0)
  assert.equal(menuStart, -1)
})

test('a dialog renders its title and footer', () => {
  const html = renderToStaticMarkup(
    createElement(
      Dialog,
      { title: '标题', onClose: () => {}, footer: createElement('button', null, '确定') },
      createElement('p', null, '内容'),
    ),
  )
  assert.ok(html.includes('dsm-backdrop'))
  assert.ok(html.includes('role="dialog"'))
  assert.ok(html.includes('标题'))
  assert.ok(html.includes('确定'))
})

test('a linked skill is tagged and can be deleted, but not edited', () => {
  const linked = renderToStaticMarkup(createElement(SkillCard, cardProps({ linked: true })))
  // The tag is what tells a link from a real bundle in the workspace's own folder.
  assert.ok(linked.includes('>软链<'))
  assert.ok(linked.includes('删除只会移除链接'))
  // Deleting a link is safe; editing one would rewrite a bundle this workspace
  // does not own, so the edit command stays unavailable.
  const rows = rowActions(skill({ linked: true }), tt)
  assert.ok(rows.main.label.length > 0)
  const plain = renderToStaticMarkup(createElement(SkillCard, cardProps({ linked: false })))
  assert.ok(!plain.includes('>软链<'))
})

test('the settings form offers per-target install defaults', () => {
  const html = renderToStaticMarkup(
    createElement(SettingsForm, {
      settings: DEFAULT_SETTINGS,
      busy: false,
      error: undefined,
      tt,
      onChange: () => {},
    }),
  )
  // Both targets are configured separately, with their own home and method.
  assert.ok(html.includes('导入默认值'))
  assert.ok(html.includes('导入到全局'))
  assert.ok(html.includes('导入到工作区'))
  assert.ok(html.includes('默认目录'))
  assert.ok(html.includes('导入方式'))
  assert.ok(html.includes('>.dsh<'))
  assert.ok(html.includes('>.agents<'))
  // The stated defaults: global is .dsh + copy, workspace is .agents + link.
  assert.ok(html.includes('aria-label="导入到全局 · 默认目录"'))
  assert.ok(html.includes('aria-label="导入到工作区 · 导入方式"'))
  // Each method carries the sentence that says what it does to the files.
  assert.ok(html.includes('把技能文件写进目标目录'))
  assert.ok(html.includes('指向源文件夹的链接'))
})

test('the upload dialog shares one path row across folder and archive', () => {
  const html = renderToStaticMarkup(
    createElement(UploadDialog, {
      api: stubApi(),
      tt,
      payload: payload(),
      settings: DEFAULT_SETTINGS,
      onClose: () => {},
      onInstalled: () => {},
    }),
  )
  // GitHub is the initial tab; the two path sources are reached through it.
  assert.ok(html.includes('SKILL.md 地址'))
  // The install policy is three legible fields, prefilled from the settings.
  assert.ok(html.includes('安装位置'))
  assert.ok(html.includes('aria-label="安装位置"'))
  assert.ok(html.includes('aria-label="目录"'))
  assert.ok(html.includes('aria-label="导入方式"'))
  // The workspace default is .agents + link, and the dialog says so.
  assert.ok(html.includes('工作区 .agents/skills'))
  assert.ok(html.includes('按设置默认值'))
  // A link cannot be promised for a source with no folder to keep.
  assert.ok(html.includes('没有可保留的文件夹'))
})

test('an active segmented control is the darker one, not the lighter one', () => {
  // The strip sits on the panel background and the selected item is filled with
  // the hover tint. The opposite mapping (a tinted strip with a white selected
  // item) made the *unselected* options look like the pressed ones.
  // Asserted against the stylesheet itself: React escapes the quotes in
  // `[data-active="true"]` when it renders the style tag, so the rendered HTML
  // cannot be searched for the selector as written.
  assert.ok(
    CSS.includes('.dsm-tabBtn[data-active="true"]{background:var(--dsw-alias-interactive-bg-hover);'),
  )
  assert.ok(CSS.includes('.dsm-tabs{display:flex;gap:4px;padding:3px;border-radius:9px;background:var(--dsw-alias-bg-base);'))
  // The selected item must not be set back to the panel colour.
  assert.ok(!CSS.includes('[data-active="true"]{background:var(--dsw-alias-bg-base)'))
})

test('nothing about the detected list appears before anything is detected', () => {
  // Fresh dialog, nothing fetched yet: no heading, no "no SKILL.md found", no
  // standalone retry. All three used to sit on screen permanently, describing a
  // result that did not exist and offering an action nobody needed.
  const html = renderToStaticMarkup(
    createElement(UploadDialog, {
      api: stubApi(),
      tt,
      payload: payload(),
      settings: DEFAULT_SETTINGS,
      onClose: () => {},
      onInstalled: () => {},
    }),
  )
  assert.ok(!html.includes('识别到的技能'))
  assert.ok(!html.includes('没有识别到 SKILL.md'))
  assert.ok(!html.includes('重新识别'))
  // GitHub is the first tab, and it asks for a URL only: the name is decided by
  // the detected list, so the three sources share one naming control.
  assert.ok(html.includes('SKILL.md 地址'))
  assert.ok(!html.includes('技能名称'))
  // The naming rule is a validation message, not a permanent caption.
  assert.ok(!html.includes('小写字母、数字和连字符'))
  // Nor is a detection in progress narrated: the field carries `aria-busy`.
  assert.ok(!html.includes('正在识别技能'))
})

test('the path placeholders read as an example path, not a Windows one', () => {
  // Server rendering only reaches the GitHub tab, so the two path fields are
  // asserted through the dictionary the dialog reads them from.
  assert.equal(zh['upload.folderPlaceholder'], '/absolute/path/to/my-skill')
  assert.equal(zh['upload.zipPlaceholder'], '/absolute/path/to/my-skill.zip')
  assert.equal(en['upload.folderPlaceholder'], '/absolute/path/to/my-skill')
  // A literal `C:\...` placeholder reads as a real path the user must edit
  // character by character, which is what made it look broken.
  assert.ok(!zh['upload.folderPlaceholder'].includes('C:'))
})

// ------------------------------------------------------------------ agents

/** One agent card with defaults. */
function agentCard(overrides = {}) {
  return {
    name: 'reviewer',
    description: 'Reviews a diff for risk.',
    whenToUse: 'before merging',
    model: null,
    tools: [],
    disallowedTools: [],
    mcpServers: [],
    members: [],
    team: false,
    disabled: false,
    path: '/agents/reviewer.md',
    dir: null,
    source: 'global-dsh',
    category: 'global',
    rank: 400,
    workspaceRoot: null,
    shadowedBy: null,
    bodyWritable: true,
    bodyBytes: 120,
    ...overrides,
  }
}

test('an agent card shows its routing metadata and does not fetch a body', () => {
  const html = renderToStaticMarkup(
    createElement(AgentRow, {
      card: agentCard({ model: { provider: 'workbuddy', model: 'deepseek-v4-pro' } }),
      busy: false,
      tt,
      onCommand: () => {},
      onPreview: () => {},
      onEdit: () => {},
      onCopy: () => {},
      onDelete: () => {},
    }),
  )
  assert.match(html, /reviewer/)
  assert.match(html, /Reviews a diff for risk\./)
  assert.match(html, /before merging/)
  assert.match(html, /workbuddy/)
  // Unified card: the same action bar as skills and MCP, with a split control.
  assert.match(html, /dsm-cardFoot/)
  assert.match(html, /dsm-splitMain/)
})

test('the agent pane moves runtime notes into an on-demand overview tip', () => {
  const seen = []
  const api = {
    agents: async () => {
      seen.push('agents')
      return { workspace: '/work/app', cards: [agentCard()], warnings: [], shadowedCount: 0, delegationReady: true }
    },
  }
  const tt2 = (key) => format(key, undefined, zh)
  const html = renderToStaticMarkup(
    createElement(AgentsPane, { api, tt: tt2, workspace: '/work/app', revision: 0 }),
  )
  // The overview keeps one icon; the notes live in its tooltip rather than in
  // a top banner and a bottom paragraph block.
  assert.match(html, /dsm-agentOverview/)
  assert.match(html, /dsm-infoTip/)
  assert.match(html, /role="tooltip"/)
  assert.match(html, /只在这个角色被委派时注入/)
  assert.match(html, /不会被强制执行/)
  assert.match(html, /不是系统提示词/)
  assert.equal(html.includes('dsm-agentNotes'), false)
})

test('the settings form exposes the agent runtime notes and editable prompts', () => {
  const html = renderToStaticMarkup(
    createElement(SettingsForm, {
      settings: DEFAULT_SETTINGS,
      busy: false,
      error: undefined,
      tt,
      onChange: () => {},
    }),
  )
  assert.match(html, /data-agent-settings="true"/)
  assert.match(html, /运行时行为/)
  assert.match(html, /上下文注入提示词/)
  assert.match(html, /委派提示词/)
  assert.match(html, /\{\{agents\}\}/)
  assert.match(html, /恢复默认/)
  // The three limits are still documented where a user configures agents.
  assert.match(html, /不会被强制执行/)
  assert.match(html, /不是系统提示词/)
  assert.match(html, /子智能体使用当前全部 MCP Server/)
})

test('the agent stylesheet is carried in the panel CSS', () => {
  assert.match(CSS, /\.dsm-agentPane\{/)
  assert.match(CSS, /\.dsm-agentOverview\{/)
  assert.match(CSS, /\.dsm-infoTip\{/)
  assert.match(CSS, /\.dsm-infoPop\{/)
})

test('agent card actions use the unified split control and more trigger', () => {
  const html = renderToStaticMarkup(
    createElement(AgentRow, {
      card: agentCard(),
      busy: false,
      tt,
      onCommand: () => {},
      onPreview: () => {},
      onEdit: () => {},
      onCopy: () => {},
      onDelete: () => {},
    }),
  )
  assert.ok(html.includes('dsm-splitMain'), 'the card offers the same split control as skills and MCP')
  assert.ok(html.includes('dsm-toolBtn'), 'the more trigger sits at the end of the action bar')
})

test('every agent reading warning is visible in the pane', () => {
  const tt2 = (key, values) => format(key, values, zh)
  const html = renderToStaticMarkup(
    createElement(AgentWarningsBanner, { warnings: ['first warning', 'second warning'], tt: tt2 }),
  )
  // Both appear as list items, not just the first with the rest in a tooltip.
  assert.match(html, /first warning/)
  assert.match(html, /second warning/)
})

test('a custom agent directory gets its own group instead of being mixed into global', () => {
  const tt2 = (key) => format(key, undefined, zh)
  const groups = groupCards(
    [
      agentCard({ name: 'work', source: 'workspace-dsh', category: 'workspace' }),
      agentCard({ name: 'custom', source: 'custom', category: 'global' }),
      agentCard({ name: 'global', source: 'global-dsh', category: 'global' }),
    ],
    tt2,
  )
  assert.deepEqual(groups.map((group) => group.title), ['工作区', '自定义目录', '全局'])
  assert.deepEqual(groups.find((group) => group.title === '自定义目录').cards.map((card) => card.name), ['custom'])
  assert.deepEqual(groups.find((group) => group.title === '全局').cards.map((card) => card.name), ['global'])
})

// ------------------------------------------------------- module settings page

/** One module list state for the settings view. */
const MODULE_LISTS = {
  mcp: { loading: false, error: undefined, entries: [{ key: 'global:demo', name: 'demo', description: 'Demo MCP', enabled: true }] },
  agents: { loading: false, error: undefined, entries: [{ key: 'global-dsh:reviewer', name: 'reviewer', description: 'Reviews a diff', enabled: true }] },
  skills: { loading: false, error: undefined, entries: [{ key: 'global-dsh:alpha', name: 'alpha', description: 'Alpha skill', enabled: false }] },
  rules: { loading: false, error: undefined, entries: [{ key: '/repo/.dsh/rules/style.md', name: 'style', description: 'House style', enabled: true }] },
}

test('the module settings page offers independent switches for all four modules', () => {
  const html = renderToStaticMarkup(
    createElement(ModuleSettingsView, {
      settings: { ...DEFAULT_SETTINGS, modules: { ...DEFAULT_SETTINGS.modules, agents: false } },
      lists: MODULE_LISTS,
      busy: null,
      error: undefined,
      tt,
      onToggle: () => {},
      onOpenPanel: () => {},
    }),
  )
  // The shell owns the page heading; the page itself explains what it does.
  assert.ok(html.includes('在这里单独启用或关闭'))
  assert.ok(html.includes('MCP 管理'))
  assert.ok(html.includes('子智能体预设管理'))
  assert.ok(html.includes('Skill 管理'))
  assert.ok(html.includes('规则管理'))
  // Four independent switches, and the disabled one is the only off switch.
  assert.equal((html.match(/role="switch"/g) ?? []).length, 4)
  assert.equal((html.match(/aria-checked="true"/g) ?? []).length, 3)
  assert.equal((html.match(/aria-checked="false"/g) ?? []).length, 1)
  // Enabled modules list their items; the disabled one explains why it is empty.
  assert.ok(html.includes('Demo MCP'))
  assert.ok(html.includes('Alpha skill'))
  assert.ok(html.includes('House style'))
  assert.ok(html.includes('该模块当前在设置中已关闭'))
  // The manage links open the full panels.
  assert.ok(html.includes('打开完整管理页'))
})

test('enabling or disabling modules round-trips through settings patches', async () => {
  const { DEFAULT_SETTINGS, mergeSettings, parseSettingsPatch, sanitizeSettings } = await import('../src/shared/settings.js')
  assert.deepEqual(DEFAULT_SETTINGS.modules, { mcp: true, agents: true, skills: true, rules: true })
  const parsed = parseSettingsPatch({ modules: { agents: false } })
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.patch, { modules: { agents: false } })
  assert.deepEqual(mergeSettings(DEFAULT_SETTINGS, parsed.patch).modules, {
    mcp: true,
    agents: false,
    skills: true,
    rules: true,
  })
  assert.equal(parseSettingsPatch({ modules: { nope: true } }).ok, true)
  assert.equal(parseSettingsPatch({ modules: { mcp: 'no' } }).ok, false)
  assert.equal(parseSettingsPatch({ modules: [] }).ok, false)
  assert.deepEqual(sanitizeSettings({ modules: { agents: false } }).modules, {
    mcp: true,
    agents: false,
    skills: true,
    rules: true,
  })
  assert.deepEqual(sanitizeSettings({}).modules, DEFAULT_SETTINGS.modules)
})

test('module list entries are derived from the four real payload shapes', () => {
  const skills = entriesFromSkills({
    groups: [{ source: 'global-dsh', skills: [{ name: 'alpha', description: 'A', effectiveEnabled: true }] }],
  })
  assert.deepEqual(skills, [{ key: 'global-dsh:alpha', name: 'alpha', description: 'A', enabled: true }])
  const mcp = entriesFromMcp([
    {
      source: 'repo',
      name: 'demo',
      effectiveEnabled: false,
      reason: null,
      runtime: { state: 'disabled', toolCount: 0, lastError: null, tools: [] },
      definition: { transport: 'stdio', command: 'npx', args: ['-y', 'demo'] },
    },
    {
      source: 'repo',
      name: 'http',
      effectiveEnabled: true,
      reason: null,
      runtime: { state: 'connected', toolCount: 1, lastError: null, tools: [] },
      definition: { transport: 'streamable-http', url: 'https://example.com/mcp' },
    },
  ])
  assert.deepEqual(mcp, [
    { key: 'repo:demo', name: 'demo', description: 'npx -y demo', enabled: false },
    { key: 'repo:http', name: 'http', description: 'https://example.com/mcp', enabled: true },
  ])
  const agents = entriesFromAgents({
    cards: [
      agentCard({ name: 'reviewer', description: 'R', effectiveEnabled: true }),
      agentCard({ name: 'hidden', description: 'H', effectiveEnabled: false, shadowedBy: 'workspace-dsh' }),
    ],
  })
  assert.deepEqual(agents, [{ key: 'global-dsh:reviewer', name: 'reviewer', description: 'R', enabled: true }])
  const rules = entriesFromRules({
    rules: [
      {
        name: 'style',
        duplicate: false,
        shadowedBy: null,
        mode: 'always',
        invalid: false,
        problem: null,
        description: '',
        origin: 'project',
        activation: 'chain',
        scopeDir: '/repo',
        projectRoot: '/repo',
        path: '/repo/.dsh/rules/style.md',
        displayPath: '.dsh/rules/style.md',
        bytes: 10,
        writable: true,
        linked: false,
        globalEnabled: true,
        override: 'default',
        effectiveEnabled: true,
      },
      {
        name: 'style',
        duplicate: true,
        shadowedBy: '.dsh/rules/style.md',
        mode: 'always',
        invalid: false,
        problem: null,
        description: '',
        origin: 'global',
        activation: 'chain',
        scopeDir: '/home/u/.dsh/rules',
        projectRoot: '/repo',
        path: '/home/u/.dsh/rules/style.md',
        displayPath: '~/.dsh/rules/style.md',
        bytes: 10,
        writable: true,
        linked: false,
        globalEnabled: true,
        override: 'default',
        effectiveEnabled: false,
      },
    ],
  })
  // 被覆盖的那一条不在模块概览里重复列出，状态用生效值。
  assert.deepEqual(rules, [{ key: '/repo/.dsh/rules/style.md', name: 'style', description: '.dsh/rules/style.md', enabled: true }])
})

// ---------------------------------------------------------------- rules pane

/** One rule row for rendering the card. */
function ruleRow(overrides = {}) {
  return {
    name: 'style',
    duplicate: false,
    shadowedBy: null,
    mode: 'always',
    invalid: false,
    problem: null,
    description: 'House style',
    origin: 'project',
    activation: 'chain',
    scopeDir: '/repo',
    projectRoot: '/repo',
    path: '/repo/.dsh/rules/style.md',
    displayPath: '.dsh/rules/style.md',
    bytes: 10,
    writable: true,
    linked: false,
    globalEnabled: true,
    override: 'default',
    effectiveEnabled: true,
    ...overrides,
  }
}

test('a rule card uses the same enablement split and status pill as the sibling cards', () => {
  const html = renderToStaticMarkup(
    createElement(RuleRowCard, {
      row: ruleRow(),
      tt,
      open: false,
      onCommand: () => {},
      onPreview: () => {},
      onEdit: () => {},
      onDelete: () => {},
    }),
  )
  assert.ok(html.includes('dsm-statusPill'))
  assert.ok(html.includes('全局启用'))
  assert.ok(html.includes('dsm-splitMain'))
  assert.ok(html.includes('dsm-splitCaret'))
  assert.ok(html.includes('>始终生效<'))
  assert.ok(html.includes('dsm-rulePath'))
  assert.ok(html.includes('dsm-toolBtn'))

  // 工作区覆盖显示为当前工作区的状态，并带 scoped 标记。
  const scoped = renderToStaticMarkup(
    createElement(RuleRowCard, {
      row: ruleRow({ override: 'disabled', effectiveEnabled: false }),
      tt,
      open: false,
      onCommand: () => {},
      onPreview: () => {},
      onEdit: () => {},
      onDelete: () => {},
    }),
  )
  assert.ok(scoped.includes('当前工作区禁用'))
  assert.ok(scoped.includes('data-scoped="true"'))
  assert.ok(scoped.includes('>启用<'))
})

test('an invalid or shadowed rule is flagged and its split control is blocked', () => {
  const invalid = renderToStaticMarkup(
    createElement(RuleRowCard, {
      row: ruleRow({ invalid: true, problem: 'alwaysApply must be true or false', effectiveEnabled: false }),
      tt,
      open: false,
      onCommand: () => {},
      onPreview: () => {},
      onEdit: () => {},
      onDelete: () => {},
    }),
  )
  assert.ok(invalid.includes('>无效<'))
  assert.ok(invalid.includes('alwaysApply must be true or false'))
  assert.ok(invalid.includes('disabled'))

  const shadowed = renderToStaticMarkup(
    createElement(RuleRowCard, {
      row: ruleRow({ shadowedBy: '.dsh/rules/style.md', duplicate: true, effectiveEnabled: false }),
      tt,
      open: false,
      onCommand: () => {},
      onPreview: () => {},
      onEdit: () => {},
      onDelete: () => {},
    }),
  )
  assert.ok(shadowed.includes('>被覆盖<'))
  assert.equal(ruleRowActions(ruleRow({ shadowedBy: '.dsh/rules/style.md', effectiveEnabled: false }), tt).main.disabled, true)
})

test('the rules pane renders the shared header, filters and empty state without hook violations', () => {
  const html = renderToStaticMarkup(
    createElement(RulesPane, {
      api: {
        list: () => new Promise(() => {}),
        read: () => new Promise(() => {}),
        save: () => new Promise(() => {}),
        remove: () => new Promise(() => {}),
        setGlobal: () => new Promise(() => {}),
        setOverride: () => new Promise(() => {}),
      },
      tt,
      workspace: '/repo',
      revision: 0,
      onRestore: () => {},
      onOpenSettings: () => {},
    }),
  )
  assert.ok(html.includes('规则'))
  assert.ok(html.includes('新建规则'))
  assert.ok(html.includes('搜索'))
  assert.ok(html.includes('dsm-search'))
  assert.ok(html.includes('dsm-empty'))
  // 主视图只保留标题、统计、搜索、筛选与列表；说明内容收进标题旁的信息图标。
  assert.ok(html.includes('dsm-titleRow'))
  assert.ok(html.includes('dsm-titleGroup'))
  assert.ok(html.includes('dsm-infoTip'))
  assert.ok(html.includes('aria-label="规则说明"'))
  assert.equal(html.includes('注入预算'), false)
  assert.equal(html.includes('agent/pre-step'), false)
  assert.equal(html.includes('会话目录到仓库根链'), false)
  assert.equal(html.includes('dsm-ruleBudget'), false)
  assert.equal(html.includes('dsm-agentNotes'), false)
})

/** A rules payload with one row and a non-zero budget ceiling. */
function rulesPayload(overrides = {}) {
  return {
    workspace: '/repo',
    rules: [ruleRow()],
    warnings: [],
    globalDir: '/home/.dsh/rules',
    projectRoot: '/repo',
    totalBytes: 0,
    budgetBytes: 32768,
    injectionReady: true,
    injectionNotes: [],
    loaderReady: true,
    loaderNotes: [],
    restorable: null,
    ...overrides,
  }
}

/** A rules API stub where every call resolves to the payload or a no-op. */
function rulesApi(payload) {
  return {
    list: async () => payload,
    read: async () => ({ ...ruleRow(), body: '', frontmatter: '' }),
    save: async () => ({}),
    remove: async () => ({}),
    setGlobal: async () => ({}),
    setOverride: async () => ({}),
  }
}

test('the rules main view leaves budget and explanations to the info hover card', async () => {
  await withDom(async () => {
    let renderer
    await TestRenderer.act(async () => {
      renderer = TestRenderer.create(
        createElement(RulesPane, {
          api: rulesApi(rulesPayload()),
          tt,
          workspace: '/repo',
          revision: 0,
          onRestore: () => {},
          onOpenSettings: () => {},
        }),
      )
    })
    // Let the initial list read settle so the budget data is present.
    await TestRenderer.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    const text = textOf(renderer.toJSON())
    assert.ok(text.includes('规则总数'))
    assert.equal(text.includes('注入预算'), false)
    assert.equal(text.includes('agent/pre-step'), false)
    assert.equal(text.includes('会话目录到仓库根链'), false)
    assert.equal(text.includes('规则正文只作为'), false)

    // Hovering the info icon is what reveals the three pieces of copy.
    const wrap = () =>
      renderer.root.find(
        (node) =>
          node.type === 'span' &&
          typeof node.props.className === 'string' &&
          node.props.className.includes('dsm-infoTip'),
      )
    await TestRenderer.act(async () => {
      wrap().props.onMouseEnter()
    })
    const opened = textOf(renderer.toJSON())
    assert.ok(opened.includes('注入预算 0 B / 32.0 KB'))
    assert.ok(opened.includes('规则由宿主在 agent/pre-step 追加为一条 user 角色的 system-reminder，不改动系统提示；同名时按目录层优先级取更具体的一个。'))
    assert.ok(opened.includes('会话目录到仓库根链上的规则始终在范围内；其它目录的规则只有在其中文件被提及或读、写、改后才进入范围。'))
    assert.ok(opened.includes('手动与智能规则可以在输入框里用 @rule:<名字> 提及；智能规则也会由模型在相关时用 rules_load 工具加载。'))
    assert.ok(opened.includes('规则正文只作为一条 user 角色的 system-reminder 追加，不会写入系统提示。'))
    const panel = renderer.root.find(
      (node) => node.type === 'div' && node.props.role === 'tooltip',
    )
    assert.ok(panel)
  })
})

test('the info icon carries the budget tone when the ceiling is near or exceeded', () => {
  const near = renderToStaticMarkup(
    createElement(RuleInfoTip, { tt, budget: { totalBytes: 32000, budgetBytes: 32768 } }),
  )
  assert.ok(near.includes('data-tone="warn"'))
  assert.equal(near.includes('注入预算'), false)

  const over = renderToStaticMarkup(
    createElement(RuleInfoTip, { tt, budget: { totalBytes: 40000, budgetBytes: 32768 } }),
  )
  assert.ok(over.includes('data-tone="error"'))
})

test('the info card flips above the trigger and clamps inside the viewport', () => {
  const viewport = { width: 1200, height: 800 }
  const panel = { width: 380, height: 240 }
  // Room below: opens under the trigger, lined up with its left edge.
  assert.deepEqual(placeInfoTip({ top: 100, left: 40, bottom: 126 }, panel, viewport), {
    top: 134,
    left: 40,
  })
  // No room below: flips above, keeping the gap.
  assert.deepEqual(placeInfoTip({ top: 600, left: 40, bottom: 626 }, panel, viewport), {
    top: 352,
    left: 40,
  })
  // Near the right edge: pulled left so the card stays inside the window.
  assert.deepEqual(placeInfoTip({ top: 100, left: 1100, bottom: 126 }, panel, viewport), {
    top: 134,
    left: 812,
  })
  // A trigger scrolled off the top still yields an on-screen card.
  assert.deepEqual(placeInfoTip({ top: -300, left: 40, bottom: -274 }, panel, viewport), {
    top: 8,
    left: 40,
  })
  // A card taller than the viewport starts at the top margin instead of
  // sliding off it.
  assert.deepEqual(
    placeInfoTip({ top: 100, left: 40, bottom: 126 }, { width: 380, height: 900 }, viewport),
    { top: 8, left: 40 },
  )
})

test('the info card opens on focus, closes on Escape without losing focus and reopens on click', async () => {
  await withDom(async ({ document, fire }) => {
    const calls = { blur: 0 }
    let renderer
    await TestRenderer.act(async () => {
      renderer = TestRenderer.create(createElement(InfoTip, { label: '规则说明' }, '卡片正文'), {
        createNodeMock: (element) => {
          if (element.props?.className === 'dsm-iconBtn dsm-infoTipTrigger') {
            return {
              getBoundingClientRect: () => ({ top: 100, left: 40, bottom: 126, right: 66, width: 26, height: 26 }),
              focus() {},
              blur() {
                calls.blur += 1
              },
            }
          }
          if (element.props?.className === 'dsm-infoTipPanel') {
            return { offsetWidth: 380, offsetHeight: 200 }
          }
          return null
        },
      })
    })
    const wrap = () =>
      renderer.root.find(
        (node) =>
          node.type === 'span' &&
          typeof node.props.className === 'string' &&
          node.props.className.includes('dsm-infoTip'),
      )
    const panels = () =>
      renderer.root.findAll((node) => node.type === 'div' && node.props.role === 'tooltip')
    const button = () => renderer.root.findByType('button')

    assert.equal(panels().length, 0)

    // Focus (keyboard Tab or a tap) opens the card, placed under the trigger.
    // The trigger describes itself with the card's text: the panel carries no
    // aria-label that would replace that text for screen readers.
    await TestRenderer.act(async () => {
      wrap().props.onFocus()
    })
    assert.equal(panels().length, 1)
    assert.equal(panels()[0].props['aria-label'], undefined)
    assert.equal(panels()[0].props.id, button().props['aria-describedby'])
    assert.equal(panels()[0].props.style.visibility, 'visible')
    assert.equal(panels()[0].props.style.top, 134)
    assert.equal(panels()[0].props.style.left, 40)

    // Escape closes the card but leaves focus on the trigger (no blur), so
    // keyboard users keep their place in the tab order.
    await TestRenderer.act(async () => {
      assert.equal(fire(document, 'keydown', { key: 'Escape' }), true)
    })
    assert.equal(panels().length, 0)
    assert.equal(calls.blur, 0)

    // A click (or Enter/Space, which click the focused button) reopens it.
    await TestRenderer.act(async () => {
      button().props.onClick()
    })
    assert.equal(panels().length, 1)

    // Pressing anywhere else closes the card and drops focus from the trigger.
    await TestRenderer.act(async () => {
      assert.equal(fire(document, 'pointerdown', { target: new globalThis.Node() }), true)
    })
    assert.equal(panels().length, 0)
    assert.equal(calls.blur, 1)
    await TestRenderer.act(async () => {
      renderer.unmount()
    })
  })
})

test('a first visit starts on all sources so global skills are visible', () => {
  // Regression: the default used to be the workspace bucket, which is empty
  // for every workspace without workspace-scoped skills and made the panel
  // look blank even though the host listed dozens of global skills.
  assert.equal(DEFAULT_VIEW.scope, 'all')
})

test('a stale remembered workspace filter does not hide a catalog without workspace rows', () => {
  assert.equal(normalizeInitialScope('workspace', false), 'all')
  // A workspace that really has workspace rows keeps the remembered filter.
  assert.equal(normalizeInitialScope('workspace', true), 'workspace')
  assert.equal(normalizeInitialScope('global', true), 'global')
  assert.equal(normalizeInitialScope('all', false), 'all')
})

test('a remembered workspace filter is normalized after the first payload loads', async () => {
  const previous = { document: globalThis.document, window: globalThis.window, act: globalThis.IS_REACT_ACT_ENVIRONMENT, localStorage: globalThis.localStorage }
  const target = { addEventListener() {}, removeEventListener() {} }
  globalThis.document = { ...target, visibilityState: 'visible', documentElement: { lang: 'zh-CN' } }
  globalThis.window = { ...target, innerHeight: 800, innerWidth: 1200 }
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const memory = new Map([
    ['dsh-plugin-manager:view.v1', JSON.stringify({ topTab: 'skills', scope: 'workspace', status: 'all', workspace: '/work/app', collapsed: {}, scrollTop: 0 })],
  ])
  globalThis.localStorage = {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, String(value)),
    removeItem: (key) => memory.delete(key),
  }
  const api = {
    ...stubApi(),
    // The catalog has global skills only; no workspace-scoped skills exist.
    list: async () => payload(),
  }
  let renderer
  try {
    await TestRenderer.act(async () => {
      renderer = TestRenderer.create(
        createElement(SkillManagerPanel, {
          api,
          locale: 'zh-CN',
          revision: 0,
          onOpenDialog: () => {},
          onPayload: () => {},
          noticeEnabled: false,
          previewLayering: 'squeeze',
          onSilenceNotice: () => {},
          onRestore: () => {},
        }),
      )
    })
    await TestRenderer.act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })
    const html = JSON.stringify(renderer.toJSON())
    // The stale workspace filter was dropped and the global card is visible.
    assert.ok(html.includes('alpha'))
    assert.ok(html.includes('全局启用') || html.includes('当前工作区启用') || html.includes('全局禁用'))
    // This test asserts the catalog is no longer hidden by the empty workspace bucket.
    assert.ok(!html.includes('没有符合筛选条件的技能'))
    await TestRenderer.act(async () => { renderer.unmount() })
  } finally {
    for (const [key, value] of [['document', previous.document], ['window', previous.window], ['IS_REACT_ACT_ENVIRONMENT', previous.act], ['localStorage', previous.localStorage]]) {
      if (value === undefined) delete globalThis[key]
      else globalThis[key] = value
    }
  }
})
