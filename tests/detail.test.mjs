/**
 * The side preview's derivations and its first render.
 *
 * Two layers are checked: the pure functions that decide the tags, the property
 * rows and the editability, and the server render that proves the page puts its
 * three view controls, its tags, its tabs and its property list in the places
 * the design asks for.
 *
 * Effects do not run under `renderToStaticMarkup`, so the server render stops at
 * the "reading the body" state by design. That is why the edited body is covered
 * through the derivations and a separate Markdown test rather than through a
 * rendered save: driving effects here would need a DOM, which this suite does
 * not stand up.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { detailOf, detailStateOf, hintFor, rowsOf } from '../src/client/skill-detail.js'
import { DETAIL_MODES, SkillDetailPanel } from '../src/client/components/skill-detail.js'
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
    orphaned: false,
    reason: null,
    ...overrides,
  }
}

/** An API stub whose read resolves and whose update records its payload. */
function stubApi(overrides = {}) {
  return {
    read: async () => ({
      name: 'alpha',
      path: '/s/alpha/SKILL.md',
      description: 'Alpha',
      whenToUse: null,
      content: '# A',
      fileWritable: true,
      overrideWritable: true,
    }),
    update: async () => ({ name: 'alpha', path: '/s/alpha/SKILL.md' }),
    ...overrides,
  }
}

/** The props every render needs. */
function panelProps(overrides = {}) {
  return {
    api: stubApi(),
    skill: skill(),
    workspace: '/work/app',
    locale: 'zh-CN',
    tt,
    mode: 'side',
    layering: 'squeeze',
    onBack: () => {},
    onMode: () => {},
    ...overrides,
  }
}

test('the two tags name the source and the layer that decides the row', () => {
  const enabled = detailOf(skill(), tt)
  assert.deepEqual(
    enabled.tags.map((tag) => [tag.label, tag.tone]),
    [
      ['全局', 'category'],
      ['已启用', 'on'],
    ],
  )

  const workspaceDisabled = detailOf(skill({ override: 'disabled', effectiveEnabled: false }), tt)
  assert.deepEqual(
    workspaceDisabled.tags.map((tag) => [tag.label, tag.tone]),
    [
      ['全局', 'category'],
      ['工作区已禁用', 'off'],
    ],
  )

  const builtin = detailOf(skill({ name: 'office', category: 'builtin', source: 'builtin' }), tt)
  assert.equal(builtin.tags[0]?.label, '内置')
})

test('the displayed state follows the override first, then the global layer', () => {
  assert.equal(detailStateOf(skill()), 'enabled')
  assert.equal(detailStateOf(skill({ globalModelInvocable: false })), 'disabled')
  assert.equal(detailStateOf(skill({ override: 'disabled', globalModelInvocable: true })), 'workspaceDisabled')
  assert.equal(detailStateOf(skill({ override: 'enabled', globalModelInvocable: false })), 'workspaceEnabled')
})

test('an editable row reports no reason and the rest report a specific one', () => {
  assert.equal(detailOf(skill(), tt).canEdit, true)
  assert.equal(detailOf(skill(), tt).readOnlyReason, '')

  const cases = [
    [skill({ orphaned: true }), 'detail.readOnlyOrphaned'],
    [skill({ hasFile: false, path: null, dir: null }), 'detail.readOnlyProvider'],
    [skill({ linked: true }), 'detail.readOnlyLinked'],
    [skill({ fileWritable: false }), 'detail.readOnlyNoFile'],
  ]
  for (const [row, key] of cases) {
    const model = detailOf(row, tt)
    assert.equal(model.canEdit, false)
    assert.equal(model.readOnlyReason, tt(key))
  }
})

test('the description tab carries the invocation name, the scope and the file path', () => {
  const rows = rowsOf(skill({ whenToUse: 'When drafting' }), tt, 'description')
  const byKey = Object.fromEntries(rows.map((row) => [row.key, row]))
  assert.equal(byKey.invocation?.value, '/alpha')
  assert.equal(byKey.whenToUse?.value, 'When drafting')
  assert.equal(byKey.scope?.value, '全局')
  assert.equal(byKey.path?.value, '/s/alpha/SKILL.md')
  assert.equal(byKey.path?.mono, true)
})

test('a missing when-to-use and a missing source root use the placeholder', () => {
  const rows = rowsOf(skill({ root: null }), tt, 'description')
  const byKey = Object.fromEntries(rows.map((row) => [row.key, row]))
  assert.equal(byKey.whenToUse?.value, '—')
  assert.equal(byKey.sourceRoot?.value, '—')
})

test('the model and extension tabs keep their placeholder rows and explain themselves', () => {
  for (const tab of ['model', 'extension']) {
    const rows = rowsOf(skill(), tt, tab)
    assert.ok(rows.length >= 2, `${tab} keeps its shape`)
    assert.ok(
      rows.some((row) => row.value === '—'),
      `${tab} shows the placeholder for the field the harness does not model`,
    )
    assert.ok(hintFor(tab, tt) !== null, `${tab} explains why it is a placeholder`)
  }
  assert.equal(hintFor('description', tt), null)
})

test('the invocation sentence names what the model and /name get', () => {
  const both = rowsOf(skill(), tt, 'model').find((row) => row.key === 'modelInvocation')
  assert.ok(both?.value.includes('/alpha'))

  const manual = rowsOf(skill({ effectiveEnabled: false, userOnly: true }), tt, 'model').find(
    (row) => row.key === 'modelInvocation',
  )
  assert.equal(manual?.value, tt('detail.invocation.manualOnly', { name: 'alpha' }))

  const none = rowsOf(skill({ effectiveEnabled: false, userOnly: false }), tt, 'model').find(
    (row) => row.key === 'modelInvocation',
  )
  assert.equal(none?.value, tt('detail.invocation.none'))
})

test('the bar holds the back control and one view-menu trigger', () => {
  const html = renderToStaticMarkup(createElement(SkillDetailPanel, panelProps()))
  const bar = html.slice(html.indexOf('dsm-detailBar'), html.indexOf('dsm-detailHead'))
  // Two controls, not three: the view is now one trigger that opens a menu of
  // three mutually exclusive choices, which is shorter than three toggles whose
  // meaning depends on the state they are in.
  assert.equal((bar.match(/dsm-iconBtn/g) ?? []).length, 2)
  assert.ok(bar.includes('返回'))
  assert.ok(bar.includes('切换视图'))
  assert.ok(bar.includes('aria-haspopup="menu"'))
  // The reference screen's quote and more actions are deliberately absent.
  assert.equal(bar.includes('引用'), false)
  assert.equal(bar.includes('⋯'), false)
})

test('the view menu is closed until the trigger is pressed', () => {
  const html = renderToStaticMarkup(createElement(SkillDetailPanel, panelProps()))
  // A closed popover renders nothing at all, so the menu's rows cannot be
  // reached by tab order and nothing flashes before its placement is measured.
  assert.equal(html.includes('role="menu"'), false)
  assert.equal(html.includes('role="menuitemradio"'), false)
  assert.ok(html.includes('aria-expanded="false"'))
})

test('the preview renders the identity, both tags, the three tabs and the rows', () => {
  const html = renderToStaticMarkup(createElement(SkillDetailPanel, panelProps()))
  assert.ok(html.includes('dsm-detailTile'))
  assert.ok(html.includes('>alpha<'))
  assert.ok(html.includes('data-tone="muted"'))
  assert.ok(html.includes('data-tone="ok"'))
  // `dsm-detailTab` also matches the `dsm-detailTabs` container, so count the
  // tab role instead of the class prefix.
  assert.equal((html.match(/role="tab"/g) ?? []).length, 3)
  assert.ok(html.includes('dsm-detailProps'))
  assert.ok(html.includes('斜杠命令'))
  assert.ok(html.includes('/alpha'))
})

test('the body starts in its reading state and the edit control waits for it', () => {
  const html = renderToStaticMarkup(createElement(SkillDetailPanel, panelProps()))
  assert.ok(html.includes('正在读取正文'))
  // The edit button exists from the first paint but is disabled until the body
  // lands, so a click cannot open an editor over text nobody has read yet.
  const editAt = html.indexOf('>编辑<')
  assert.ok(editAt > 0)
  assert.ok(html.lastIndexOf('<button', editAt) > html.lastIndexOf('<button', html.indexOf('dsm-detailBodyBar')))
})

test('a row with no readable body says why instead of asking for one', () => {
  const orphaned = renderToStaticMarkup(
    createElement(SkillDetailPanel, panelProps({ skill: skill({ orphaned: true }) })),
  )
  assert.ok(orphaned.includes(tt('detail.readOnlyOrphaned')))
  assert.equal(orphaned.includes('正在读取正文'), false)

  const provider = renderToStaticMarkup(
    createElement(SkillDetailPanel, panelProps({ skill: skill({ hasFile: false, path: null, dir: null }) })),
  )
  assert.ok(provider.includes(tt('detail.readOnlyProvider')))
  assert.equal(provider.includes('正在读取正文'), false)
})

test('the section carries the mode and the layering it was given', () => {
  // The panel puts both attributes on `.dsm-body`, but the section carries them
  // too so the component is readable on its own -- and so a future container
  // that forgets the wrapper attribute still renders the right geometry.
  const sideSqueeze = renderToStaticMarkup(createElement(SkillDetailPanel, panelProps()))
  assert.ok(sideSqueeze.includes('data-mode="side"'))
  assert.ok(sideSqueeze.includes('data-layering="squeeze"'))

  const full = renderToStaticMarkup(
    createElement(SkillDetailPanel, panelProps({ mode: 'full', layering: 'overlay' })),
  )
  assert.ok(full.includes('data-mode="full"'))
  assert.ok(full.includes('data-layering="overlay"'))
})

test('every view mode has its own label and explanation', () => {
  // A mode with no copy would render an empty menu row, so the three ids and
  // their keys are checked together rather than trusting the union alone.
  assert.deepEqual(
    DETAIL_MODES.map((entry) => entry.id),
    ['side', 'modal', 'full'],
  )
  for (const entry of DETAIL_MODES) {
    assert.ok(tt(entry.labelKey).length > 0, entry.labelKey)
    assert.ok(tt(entry.hintKey).length > 0, entry.hintKey)
    assert.notEqual(tt(entry.labelKey), entry.labelKey, `${entry.labelKey} is translated`)
  }
})
