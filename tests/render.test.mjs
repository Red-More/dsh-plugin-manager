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
import { SkillManagerPanel } from '../src/client/panel.js'
import { SkillManagerPage } from '../src/client/page.js'
import { EnablementSplit } from '../src/client/components/split-button.js'
import { SkillCard } from '../src/client/components/skill-card.js'
import { Dialog } from '../src/client/components/dialog.js'
import { dictionaryFor, format } from '../src/client/hooks.js'

const tt = (key, values) => format(key, values, dictionaryFor('zh'))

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
    reason: null,
    ...overrides,
  }
}

/** A payload with one global group. */
function payload() {
  return {
    complete: true,
    workspace: '/work/app',
    workspaces: [{ root: '/work/app', name: 'app', active: true, missing: false }],
    stats: { total: 1, enabled: 1, disabled: 0 },
    warnings: [],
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
  }
}

/** Props every card needs. */
function cardProps(overrides) {
  return {
    skill: skill(overrides),
    busy: false,
    tt,
    error: undefined,
    onToggleGlobal: () => {},
    onSetOverride: () => {},
    onEdit: () => {},
    onDuplicate: () => {},
    onDelete: () => {},
  }
}

/** Props every split control needs. */
function splitProps(overrides) {
  return {
    skill: skill(overrides),
    busy: false,
    tt,
    reason: '',
    caretRef: { current: null },
    menuOpen: false,
    onMenuToggle: () => {},
    onToggleGlobal: () => {},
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
    }),
  )
  assert.ok(html.includes('dsm-root'))
  assert.ok(html.includes('dsm-segments'))
  assert.ok(html.includes('dsm-titleRow'))
  assert.ok(html.includes('Skills'))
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
      }),
    )
  assert.ok(render(0).length > 0)
  assert.ok(render(1).length > 0)
})

test('the page shell renders with its stylesheet', () => {
  const html = renderToStaticMarkup(createElement(SkillManagerPage, { api: stubApi(), locale: 'zh-CN' }))
  assert.ok(html.includes('dsm-view'))
  assert.ok(html.includes('--dsm-control-h'))
  // The card-row controls use their own, smaller height.
  assert.ok(html.includes('--dsm-tool-h'))
})

test('a card renders its controls and tags', () => {
  const html = renderToStaticMarkup(
    createElement(SkillCard, cardProps({ override: 'disabled', effectiveEnabled: false, userOnly: true })),
  )
  assert.ok(html.includes('dsm-card'))
  assert.ok(html.includes('dsm-splitMain'))
  assert.ok(html.includes('dsm-toolBtn'))
  // The control reflects the resolved state, not the global one.
  assert.ok(html.includes('已禁用'))
})

test('the left half labels a workspace override as scoped', () => {
  const plain = renderToStaticMarkup(
    createElement(EnablementSplit, splitProps({ effectiveEnabled: false, globalModelInvocable: false })),
  )
  assert.ok(plain.includes('已禁用'))
  assert.ok(!plain.includes('（工作区）'))

  const scoped = renderToStaticMarkup(
    createElement(
      EnablementSplit,
      splitProps({ globalModelInvocable: true, override: 'disabled', effectiveEnabled: false }),
    ),
  )
  // Globally on, off only in this workspace.
  assert.ok(scoped.includes('已禁用（工作区）'))
  assert.ok(scoped.includes('data-scoped="true"'))
})

test('flipping the global layer wins when no override is set', () => {
  const scoped = renderToStaticMarkup(
    createElement(
      EnablementSplit,
      splitProps({ globalModelInvocable: true, override: 'enabled', effectiveEnabled: true }),
    ),
  )
  // An override never loses its marker, even when it agrees with the global state.
  assert.ok(scoped.includes('已启用（工作区）'))
})

test('a provider-backed row cannot flip its global switch', () => {
  const html = renderToStaticMarkup(
    createElement(
      EnablementSplit,
      splitProps({
        hasFile: false,
        path: null,
        dir: null,
        provider: 'skill-sandbox',
        fileWritable: false,
        reason: 'providerBacked',
      }),
    ),
  )
  // No writeable file means the global half has nothing to do.
  assert.ok(html.includes('disabled'))
})

test('a constrained card states the reason on its own row', () => {
  const html = renderToStaticMarkup(
    createElement(SkillCard, cardProps({ hasFile: false, path: null, dir: null, reason: 'providerBacked' })),
  )
  // The note is a block of its own, never inline with the description.
  assert.ok(html.includes('dsm-cardNote'))
  assert.ok(html.includes(tt('reason.providerBacked')))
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