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
import TestRenderer from 'react-test-renderer'
import {
  DETAIL_TABS,
  META_COLLAPSE_CHARS,
  detailOf,
  detailStateOf,
  hintFor,
  metaRowsOf,
  rowsOf,
  withFrontmatterFallbacks,
} from '../src/client/skill-detail.js'
import { DETAIL_MODES, SkillDetailPanel, SkillMetaSection } from '../src/client/components/skill-detail.js'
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
      frontmatter: [],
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

test('the preview renders the identity, both tags, the four tabs and the rows', () => {
  const html = renderToStaticMarkup(createElement(SkillDetailPanel, panelProps()))
  assert.ok(html.includes('dsm-detailTile'))
  assert.ok(html.includes('dsm-whaleGlyph'))
  assert.ok(html.includes('>alpha<'))
  assert.ok(html.includes('data-tone="muted"'))
  assert.ok(html.includes('data-tone="ok"'))
  // `dsm-detailTab` also matches the `dsm-detailTabs` container, so count the
  // tab role instead of the class prefix.
  assert.equal((html.match(/role="tab"/g) ?? []).length, 4)
  assert.ok(html.includes('>元数据<'))
  assert.ok(html.includes('dsm-detailProps'))
  assert.ok(html.includes('斜杠命令'))
  assert.ok(html.includes('/alpha'))
})

test('the body drops the redundant label and the edit control waits for it', () => {
  const html = renderToStaticMarkup(createElement(SkillDetailPanel, panelProps()))
  assert.ok(html.includes('正在读取正文'))
  // The "正文" section label is gone: the leading Markdown H1 owns the hierarchy.
  assert.equal(html.includes('dsm-detailBodyTitle'), false)
  assert.equal(html.includes('>正文<'), false)
  // The edit entry is an icon-only, accessible button and still ships disabled
  // until the body lands, so a click cannot open an editor over unread text.
  assert.ok(html.includes('dsm-detailEditBtn'))
  assert.ok(html.includes('aria-label="编辑"'))
  assert.equal(html.includes('>编辑<'), false)
  const editAt = html.indexOf('dsm-detailEditBtn')
  const editTag = html.slice(html.lastIndexOf('<button', editAt), html.indexOf('>', editAt) + 1)
  assert.ok(editTag.includes('disabled'), editTag)
  assert.ok(html.lastIndexOf('<button', editAt) > html.lastIndexOf('dsm-detailBody', editAt))
})

test('a loaded body promotes its H1 to the section title and puts edit beside it', async () => {
  const api = stubApi({
    read: async () => ({
      name: 'alpha',
      path: '/s/alpha/SKILL.md',
      description: 'Alpha',
      whenToUse: null,
      content: '# Generate Taro MiniApp\n\nCreate a Taro MiniApp from the bundled template.\n',
      frontmatter: [],
      fileWritable: true,
      overrideWritable: true,
    }),
  })
  let renderer
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(createElement(SkillDetailPanel, panelProps({ api })))
  })
  await TestRenderer.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

  // No small section label above the content: the H1 itself is the title.
  assert.equal(
    renderer.root.findAll((node) => node.type === 'h3' && node.props.className === 'dsm-detailBodyTitle').length,
    0,
  )
  const head = renderer.root.find((node) => node.type === 'div' && node.props.className === 'dsm-mdHead')
  const heading = renderer.root.find((node) => node.type === 'h1' && node.props.className === 'dsm-mdH1')
  assert.ok(JSON.stringify(heading.props.children).includes('Generate Taro MiniApp'))
  // The edit control shares the heading row instead of occupying a separate bar.
  const edit = head.find(
    (node) => node.type === 'button' && node.props.className === 'dsm-iconBtn dsm-detailEditBtn',
  )
  assert.equal(edit.props['aria-label'], '编辑')
  assert.equal(edit.props.disabled, false)
  assert.equal(
    renderer.root.findAll(
      (node) => typeof node.props.className === 'string' && node.props.className.includes('dsm-detailEditBtn'),
    ).length,
    1,
  )

  // Editing still opens from the icon with the full Markdown draft, and Cancel
  // returns to the rendered body.
  await TestRenderer.act(async () => {
    edit.props.onClick()
  })
  const textarea = renderer.root.find(
    (node) => node.type === 'textarea' && node.props.className === 'dsm-detailEditor',
  )
  assert.ok(textarea.props.value.includes('# Generate Taro MiniApp'))
  assert.equal(textarea.props['aria-label'], '正文')
  const cancel = renderer.root.find(
    (node) => node.type === 'button' && node.props.className === 'dsm-btn dsm-btnSm',
  )
  await TestRenderer.act(async () => {
    cancel.props.onClick()
  })
  assert.equal(renderer.root.findAll((node) => node.type === 'textarea').length, 0)
  assert.equal(renderer.root.findAll((node) => node.props.className === 'dsm-mdHead').length, 1)
  await TestRenderer.act(async () => {
    renderer.unmount()
  })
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

test('the drawer restores its scroll offset when entering and leaving edit mode', async () => {
  const api = stubApi({
    read: async () => ({
      name: 'alpha',
      path: '/s/alpha/SKILL.md',
      description: 'Alpha',
      whenToUse: null,
      content: `# Generate Taro MiniApp\n\n${'Long body paragraph.\n\n'.repeat(80)}`,
      frontmatter: [],
      fileWritable: true,
      overrideWritable: true,
    }),
  })
  const scrollNode = { _top: 420, scrollHeight: 1100, clientHeight: 602, writes: [] }
  Object.defineProperty(scrollNode, 'scrollTop', {
    get() {
      return this._top
    },
    set(value) {
      this._top = value
      this.writes.push(value)
    },
  })
  let renderer
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(createElement(SkillDetailPanel, panelProps({ api })), {
      createNodeMock: (element) =>
        element.type === 'section' && element.props.className === 'dsm-detail' ? scrollNode : null,
    })
  })
  await TestRenderer.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  const edit = () =>
    renderer.root.find(
      (node) => node.type === 'button' && node.props.className === 'dsm-iconBtn dsm-detailEditBtn',
    )
  const cancel = () =>
    renderer.root.find((node) => node.type === 'button' && node.props.className === 'dsm-btn dsm-btnSm')

  // Entering edit mode applies the same offset before paint, so the swap cannot
  // jump to a different part of the document.
  scrollNode.writes.length = 0
  await TestRenderer.act(async () => {
    edit().props.onClick()
  })
  assert.deepEqual(scrollNode.writes, [420])
  assert.equal(scrollNode.scrollTop, 420)

  // Leaving edit mode from the bottom keeps that offset when the preview is
  // still long enough to hold it.
  scrollNode._top = 498
  scrollNode.writes.length = 0
  await TestRenderer.act(async () => {
    cancel().props.onClick()
  })
  assert.deepEqual(scrollNode.writes, [498])
  assert.equal(scrollNode.scrollTop, 498)

  // If the incoming layout is shorter, the offset clamps to the new scroll max
  // instead of leaving the container at an impossible position.
  scrollNode._top = 500
  scrollNode.scrollHeight = 700
  scrollNode.clientHeight = 602
  scrollNode.writes.length = 0
  await TestRenderer.act(async () => {
    edit().props.onClick()
  })
  assert.deepEqual(scrollNode.writes, [98])
  assert.equal(scrollNode.scrollTop, 98)

  await TestRenderer.act(async () => {
    renderer.unmount()
  })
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

test('a pointer-down inside the drawer stops at the panel', async () => {
  let renderer
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(createElement(SkillDetailPanel, panelProps()))
  })
  const section = renderer.root.find(
    (node) => node.type === 'section' && node.props.className === 'dsm-detail',
  )
  let stopped = false
  section.props.onPointerDown({ stopPropagation: () => { stopped = true } })
  assert.equal(stopped, true)
  await TestRenderer.act(async () => {
    renderer.unmount()
  })
})

test('front-matter rows keep unknown keys and omit missing ones', () => {
  const rows = metaRowsOf([
    { key: 'name', value: 'alpha' },
    { key: 'x-custom', value: 'keep me' },
    { key: 'metadata', value: 'owner: team\nversion: 2' },
  ])
  assert.deepEqual(
    rows.map((row) => [row.key, row.value]),
    [
      ['name', 'alpha'],
      ['x-custom', 'keep me'],
      ['metadata', 'owner: team\nversion: 2'],
    ],
  )
  // No placeholder row for a key the header does not declare.
  assert.equal(rows.some((row) => row.key === 'description'), false)
  assert.deepEqual(metaRowsOf(undefined), [])
  assert.deepEqual(metaRowsOf([]), [])
})

test('frontmatter fallbacks keep description visible when the host omits it', () => {
  assert.deepEqual(
    withFrontmatterFallbacks(undefined, { name: 'alpha', description: 'Alpha', whenToUse: 'When drafting' }),
    [
      { key: 'name', value: 'alpha' },
      { key: 'description', value: 'Alpha' },
      { key: 'whenToUse', value: 'When drafting' },
    ],
  )
  // Existing parsed fields win and are never duplicated; unknown keys survive.
  assert.deepEqual(
    withFrontmatterFallbacks(
      [
        { key: 'name', value: 'alpha' },
        { key: 'x-vendor', value: 'kept' },
      ],
      { name: 'other', description: 'Alpha', whenToUse: null },
    ),
    [
      { key: 'name', value: 'alpha' },
      { key: 'x-vendor', value: 'kept' },
      { key: 'description', value: 'Alpha' },
    ],
  )
})

test('metadata is a peer tab, not a block between the field group and body', () => {
  const html = renderToStaticMarkup(createElement(SkillDetailPanel, panelProps()))
  assert.equal((html.match(/role="tab"/g) ?? []).length, 4)
  assert.ok(html.includes('>元数据<'))
  // The metadata content is not rendered below the default tab: it has its own tab.
  assert.equal(html.includes('dsm-detailMeta'), false)
  assert.ok(html.indexOf('dsm-detailProps') > 0)
  assert.ok(html.indexOf('dsm-detailBody') > html.indexOf('dsm-detailProps'))

  assert.deepEqual(DETAIL_TABS.map((entry) => entry.id), ['description', 'metadata', 'model', 'extension'])
  for (const entry of DETAIL_TABS) {
    assert.ok(tt(entry.labelKey).length > 0, entry.labelKey)
    assert.notEqual(tt(entry.labelKey), entry.labelKey, `${entry.labelKey} is translated`)
  }
  assert.deepEqual(rowsOf(skill(), tt, 'metadata'), [])
  assert.equal(hintFor('metadata', tt), null)
})

test('the metadata tab keeps description even when the host omits frontmatter', async () => {
  const oldHostApi = {
    ...stubApi(),
    read: async () => ({
      name: 'alpha',
      path: '/s/alpha/SKILL.md',
      description: 'Alpha',
      whenToUse: null,
      content: '# A',
      fileWritable: true,
      overrideWritable: true,
    }),
  }
  let renderer
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(createElement(SkillDetailPanel, panelProps({ api: oldHostApi })))
  })
  await TestRenderer.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  const tabs = () => renderer.root.findAll((node) => node.type === 'button' && node.props.role === 'tab')
  assert.deepEqual(
    tabs().map((tab) => tab.props.children),
    ['描述', '元数据', '所属模型', '所属拓展包'],
  )
  const metaSections = () =>
    renderer.root.findAll(
      (node) =>
        node.type === 'section' &&
        typeof node.props.className === 'string' &&
        node.props.className.includes('dsm-detailMeta'),
    )
  const propsList = () =>
    renderer.root.findAll((node) => node.type === 'dl' && node.props.className === 'dsm-detailProps')
  assert.equal(metaSections().length, 0)
  await TestRenderer.act(async () => {
    tabs()[1].props.onClick()
  })
  assert.equal(metaSections().length, 1)
  assert.equal(propsList().length, 0)
  const keys = renderer.root
    .findAll((node) => node.type === 'dt' && node.props.className === 'dsm-detailMetaKey')
    .map((node) => node.props.children)
  const values = renderer.root
    .findAll((node) => node.type === 'dd' && node.props.className === 'dsm-detailMetaValue')
    .map((node) => node.props.children)
  const byKey = Object.fromEntries(keys.map((key, index) => [key, values[index]]))
  assert.equal(byKey.name, 'alpha')
  assert.equal(byKey.description, 'Alpha')
  // The metadata content is not nested in the body scroll region.
  const body = renderer.root.find((node) => node.type === 'div' && node.props.className === 'dsm-detailBody')
  assert.equal(
    body.findAll(
      (node) =>
        node.type === 'section' &&
        typeof node.props.className === 'string' &&
        node.props.className.includes('dsm-detailMeta'),
    ).length,
    0,
  )
  await TestRenderer.act(async () => {
    renderer.unmount()
  })
})

test('long front-matter values start clamped and expand on demand', async () => {
  const long = 'x'.repeat(META_COLLAPSE_CHARS + 1)
  const folded = metaRowsOf([{ key: 'x-long', value: long }])
  assert.equal(folded[0]?.collapsible, true)
  assert.equal(metaRowsOf([{ key: 'name', value: 'alpha' }])[0]?.collapsible, false)
  // A multi-line block is clamped once it passes the line budget even when short.
  assert.equal(metaRowsOf([{ key: 'metadata', value: 'a: 1\nb: 2\nc: 3\nd: 4' }])[0]?.collapsible, true)

  let renderer
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(createElement(SkillMetaSection, { tt, frontmatter: [{ key: 'x-long', value: long }] }))
  })
  const toggle = () => renderer.root.find((node) => node.type === 'button' && node.props.className === 'dsm-metaToggle')
  const value = () => renderer.root.find((node) => node.type === 'dd' && node.props.className === 'dsm-detailMetaValue')
  assert.equal(toggle().props['aria-expanded'], false)
  assert.equal(value().props['data-clamped'], 'true')
  await TestRenderer.act(async () => {
    toggle().props.onClick()
  })
  assert.equal(toggle().props['aria-expanded'], true)
  assert.equal(value().props['data-clamped'], undefined)
  // The full value is always in the DOM; clamping is visual only.
  assert.equal(value().props.children, long)
  await TestRenderer.act(async () => {
    renderer.unmount()
  })
})

test('metadata renders every raw key and says so when the header is empty', () => {
  const html = renderToStaticMarkup(
    createElement(SkillMetaSection, {
      tt,
      frontmatter: [
        { key: 'name', value: 'alpha' },
        { key: 'x-vendor-field', value: 'kept verbatim' },
        { key: 'metadata', value: 'owner: team\nversion: 2' },
      ],
    }),
  )
  assert.ok(html.includes('元数据（front-matter）'))
  assert.ok(html.includes('x-vendor-field'))
  assert.ok(html.includes('kept verbatim'))
  assert.ok(html.includes('metadata'))
  assert.ok(html.includes('owner: team\nversion: 2'))
  assert.equal(html.includes('dsm-metaToggle'), false)

  const empty = renderToStaticMarkup(createElement(SkillMetaSection, { tt, frontmatter: [] }))
  assert.ok(empty.includes('没有声明任何字段'))
  assert.equal(empty.includes('dsm-detailMetaRow'), false)

  const loading = renderToStaticMarkup(createElement(SkillMetaSection, { tt, loading: true }))
  assert.ok(loading.includes('正在读取元信息'))

  const unavailable = renderToStaticMarkup(createElement(SkillMetaSection, { tt, unavailable: true }))
  assert.ok(unavailable.includes('无法读取该文件的 front-matter 元信息'))
  assert.equal(unavailable.includes('没有声明任何字段'), false)
})
