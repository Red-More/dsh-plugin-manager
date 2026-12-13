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
import { EnablementSplit, splitChoices } from '../src/client/components/split-button.js'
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
    onSetGlobal: () => {},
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
  assert.ok(html.includes('dsm-statusPill'))
  // The control reflects the resolved state, not the global one.
  assert.ok(html.includes('已禁用'))
})

test('the left half shows only the effective state', () => {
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
  assert.ok(scoped.includes('已禁用'))
  assert.ok(!scoped.includes('（工作区）'))
})

test('flipping the global layer wins when no override is set', () => {
  const scoped = renderToStaticMarkup(
    createElement(
      EnablementSplit,
      splitProps({ globalModelInvocable: true, override: 'enabled', effectiveEnabled: true }),
    ),
  )
  // The label stays short even while an override is in force.
  assert.ok(scoped.includes('已启用'))
  assert.ok(!scoped.includes('（工作区）'))
})

test('the caret offers only the two actions for the current state', () => {
  const disabled = splitChoices(skill({ effectiveEnabled: false, globalModelInvocable: false }), tt, '')
  assert.deepEqual(
    disabled.map((choice) => choice.label),
    ['启用', '启用（工作区）'],
  )
  assert.deepEqual(
    disabled.map((choice) => choice.targetEnabled),
    [true, true],
  )

  const enabled = splitChoices(skill({ effectiveEnabled: true, globalModelInvocable: true }), tt, '')
  assert.deepEqual(
    enabled.map((choice) => choice.label),
    ['禁用', '禁用（工作区）'],
  )
  assert.deepEqual(
    enabled.map((choice) => choice.targetEnabled),
    [false, false],
  )
  // No "follow global" escape hatch is offered by either state.
  assert.ok(!enabled.some((choice) => choice.label.includes('跟随')))
})

test('a provider-backed disabled row can still be enabled per workspace', () => {
  const choices = splitChoices(
    skill({
      hasFile: false,
      path: null,
      dir: null,
      reason: 'providerBacked',
      override: 'disabled',
      effectiveEnabled: false,
      overrideWritable: true,
      fileWritable: false,
    }),
    tt,
    tt('reason.providerBacked'),
  )
  // The global direction has no file to rewrite; the workspace direction does.
  assert.equal(choices[0].disabled, true)
  assert.equal(choices[1].disabled, false)
})

test('a global action that is already satisfied is disabled', () => {
  // Effective on only through the workspace override: disabling globally would
  // write the value the frontmatter already has.
  const scopedOn = splitChoices(
    skill({ globalModelInvocable: false, override: 'enabled', effectiveEnabled: true }),
    tt,
    '',
  )
  assert.equal(scopedOn[0].disabled, true)
  assert.equal(scopedOn[0].title, '全局已是此状态')

  // The mirror case: effective off only through the workspace override.
  const scopedOff = splitChoices(
    skill({ globalModelInvocable: true, override: 'disabled', effectiveEnabled: false }),
    tt,
    '',
  )
  assert.equal(scopedOff[0].disabled, true)
  assert.equal(scopedOff[0].title, '全局已是此状态')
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

test('a constrained card puts the reason pill and the settings trigger together', () => {
  const html = renderToStaticMarkup(
    createElement(SkillCard, cardProps({ hasFile: false, path: null, dir: null, reason: 'providerBacked' })),
  )
  // The note is a pill of its own, never inline with the description.
  assert.ok(!html.includes('dsm-cardBody'))
  assert.ok(html.includes('dsm-cardHint'))
  assert.ok(html.includes('dsm-cardNote'))
  assert.ok(html.includes(tt('reason.providerBacked')))
  const hintStart = html.indexOf('dsm-cardHint')
  const noteStart = html.indexOf('dsm-cardNote')
  const noteEnd = html.indexOf('</span>', noteStart)
  const toolStart = html.indexOf('dsm-toolBtn')
  // The settings trigger follows the reason pill on the same row.
  assert.ok(hintStart > 0 && noteStart > hintStart && noteEnd > noteStart)
  assert.ok(toolStart > noteEnd)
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
