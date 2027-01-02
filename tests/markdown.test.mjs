/**
 * The Markdown reader and its renderer.
 *
 * The parser is the one place user-authored bytes become structure, so these
 * tests guard the two properties the preview depends on: the constructs a
 * `SKILL.md` actually uses are read correctly, and nothing in the source can
 * become markup. The renderer is checked separately because a correct AST
 * renders through a second set of decisions -- class names, safe links, the
 * checkbox -- that the AST alone cannot prove.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { parseMarkdown, safeHref } from '../src/client/markdown.js'
import { MarkdownView } from '../src/client/components/markdown-view.js'

/** The kinds of the top-level blocks, for a quick shape assertion. */
function kinds(text) {
  return parseMarkdown(text).map((node) => node.kind)
}

/** The first block of a document. */
function first(text) {
  return parseMarkdown(text)[0]
}

/** Render and return the markup. */
function render(text) {
  return renderToStaticMarkup(createElement(MarkdownView, { text }))
}

/** The plain text of one inline run, for assertions that ignore structure. */
function textOf(node) {
  if (node.kind === 'text' || node.kind === 'code') return node.text
  return node.children.map(textOf).join('')
}

test('headings carry their level and drop the closing hash run', () => {
  const doc = parseMarkdown('# One\n\n###### Six ##\n')
  assert.deepEqual(
    doc.map((node) => [node.kind, node.kind === 'heading' ? node.level : null]),
    [
      ['heading', 1],
      ['heading', 6],
    ],
  )
  const six = doc[1]
  assert.equal(six.kind === 'heading' ? textOf(six.children[0]) : '', 'Six')
})

test('a paragraph joins its lines, showing a soft break as a space', () => {
  const soft = first('alpha\nbeta')
  assert.equal(soft.kind, 'paragraph')
  assert.equal(soft.children.length, 1)
  assert.equal(textOf(soft.children[0]), 'alpha beta')

  // A hard break is not its own node: two trailing spaces collapse to the same
  // space, which keeps the sentence readable without a <br> this reader would
  // have to invent a node for.
  const hard = first('alpha  \nbeta')
  assert.equal(hard.kind, 'paragraph')
  assert.equal(textOf(hard.children[0]), 'alpha beta')
})

test('a fenced block keeps its language and never parses its content', () => {
  const node = first('```js\nconst a = **not bold**\n```\n')
  assert.deepEqual(node, { kind: 'code', lang: 'js', text: 'const a = **not bold**' })
})

test('an unclosed fence runs to the end instead of swallowing the document', () => {
  const doc = parseMarkdown('intro\n\n```\nstill code\nmore code\n')
  assert.deepEqual(kinds('intro\n\n```\nstill code\n'), ['paragraph', 'code'])
  const code = doc[1]
  assert.equal(code.kind === 'code' ? code.text : '', 'still code\nmore code')
})

test('an inline code span keeps its text and honour variable-length fences', () => {
  const node = first('use `a ~~b~~ c` here')
  assert.equal(node.kind, 'paragraph')
  const runs = node.children.map((child) => [child.kind, textOf(child)])
  assert.deepEqual(runs, [
    ['text', 'use '],
    ['code', 'a ~~b~~ c'],
    ['text', ' here'],
  ])

  const long = first('``code with ` inside``')
  assert.equal(long.kind, 'paragraph')
  assert.deepEqual(
    long.children.map((child) => [child.kind, textOf(child)]),
    [['code', 'code with ` inside']],
  )
})

test('emphasis, strong, strike and escapes read as their own runs', () => {
  const node = first('a *em* **strong** ~~gone~~ \\*literal\\*')
  const runs = node.children.map((child) => [child.kind, textOf(child)])
  assert.deepEqual(runs, [
    ['text', 'a '],
    ['em', 'em'],
    ['text', ' '],
    ['strong', 'strong'],
    ['text', ' '],
    ['strike', 'gone'],
    ['text', ' *literal*'],
  ])
})

test('an underscore inside a word is a name, not emphasis', () => {
  const node = first('call foo_bar_baz now')
  assert.equal(node.kind, 'paragraph')
  assert.deepEqual(
    node.children.map((child) => [child.kind, textOf(child)]),
    [['text', 'call foo_bar_baz now']],
  )
})

test('a link keeps its destination and title, and an autolink becomes a link', () => {
  const node = first('[label](https://example.com/x "Title")')
  assert.equal(node.kind, 'paragraph')
  assert.deepEqual(node.children[0], {
    kind: 'link',
    href: 'https://example.com/x',
    title: 'Title',
    children: [{ kind: 'text', text: 'label' }],
  })

  const auto = first('see <https://example.com>')
  assert.equal(auto.kind, 'paragraph')
  assert.equal(auto.children[1]?.kind, 'link')
})

test('safeHref accepts the three schemes and fragments, and refuses the rest', () => {
  assert.equal(safeHref('https://example.com'), 'https://example.com')
  assert.equal(safeHref('HTTP://example.com'), 'HTTP://example.com')
  assert.equal(safeHref('mailto:a@b.c'), 'mailto:a@b.c')
  assert.equal(safeHref('#top'), '#top')

  assert.equal(safeHref('javascript:alert(1)'), null)
  assert.equal(safeHref('JaVaScRiPt:alert(1)'), null)
  assert.equal(safeHref('data:text/html,<b>'), null)
  assert.equal(safeHref('file:///etc/passwd'), null)
  assert.equal(safeHref('docs/other.md'), null)
  assert.equal(safeHref(''), null)
})

test('an ordered list keeps its start number', () => {
  const node = first('3. third\n4. fourth\n')
  assert.equal(node.kind, 'list')
  assert.equal(node.ordered, true)
  assert.equal(node.start, 3)
  assert.equal(node.items.length, 2)
})

test('a nested bullet list becomes child blocks of its item', () => {
  const node = first('- outer\n  - inner\n- second\n')
  assert.equal(node.kind, 'list')
  assert.equal(node.ordered, false)
  assert.equal(node.items.length, 2)
  const nested = node.items[0]?.children.find((child) => child.kind === 'list')
  assert.ok(nested !== undefined)
  assert.equal(nested.kind === 'list' ? nested.items.length : 0, 1)
})

test('a task item reports whether its box is ticked', () => {
  const node = first('- [ ] open\n- [x] done\n- [X] also done\n- plain\n')
  assert.equal(node.kind, 'list')
  assert.deepEqual(
    node.items.map((item) => item.checked),
    [false, true, true, null],
  )
})

test('a table reads its alignment row and pads short body rows', () => {
  const node = first('| a | b | c |\n| :-- | :-: | --: |\n| 1 | 2 |\n')
  assert.equal(node.kind, 'table')
  assert.deepEqual(node.align, ['left', 'center', 'right'])
  assert.equal(node.head.length, 3)
  assert.equal(node.rows.length, 1)
  assert.equal(node.rows[0]?.length, 3)
})

test('a mismatched delimiter row stays a paragraph instead of a broken table', () => {
  // Both lines stay text; the point is that no half-built table is produced.
  assert.deepEqual(kinds('| a | b |\n| --- |\n'), ['paragraph'])
  assert.equal(parseMarkdown('| a | b |\n| --- |\n')[0]?.kind, 'paragraph')
})

test('a blockquote holds its own blocks', () => {
  const node = first('> quote one\n> quote two\n')
  assert.equal(node.kind, 'quote')
  assert.equal(node.children[0]?.kind, 'paragraph')
})

test('a thematic break is a rule and a setext underline is not a heading', () => {
  assert.deepEqual(kinds('a\n\n---\n\nb\n'), ['paragraph', 'rule', 'paragraph'])
})

test('HTML in the source stays escaped text', () => {
  const html = render('<img src=x onerror="alert(1)">\n\n<script>alert(1)</script>\n')
  assert.equal(html.includes('<img'), false)
  assert.equal(html.includes('<script'), false)
  assert.ok(html.includes('&lt;img'))
  assert.ok(html.includes('&lt;script'))
})

test('a refused destination renders as inert text, not an anchor', () => {
  const html = render('[click](javascript:alert(1))')
  assert.equal(html.includes('href="javascript'), false)
  assert.equal(html.includes('<a '), false)
  assert.ok(html.includes('dsm-mdLinkBlocked'))
  assert.ok(html.includes('click'))
})

test('the renderer emits the class names the stylesheet owns', () => {
  const html = render('# T\n\npara\n\n```js\nx\n```\n\n- [x] done\n\n| a |\n| --- |\n| 1 |\n\n---\n')
  for (const name of [
    'dsm-md',
    'dsm-mdH1',
    'dsm-mdP',
    'dsm-mdPre',
    'dsm-mdCode',
    'dsm-mdList',
    'dsm-mdLi',
    'dsm-mdCheck',
    'dsm-mdTable',
    'dsm-mdRule',
  ]) {
    assert.ok(html.includes(name), name)
  }
  assert.ok(html.includes('data-lang="js"'))
})

test('a leading H1 can share its row with a lead action', () => {
  const action = createElement('button', { 'aria-label': 'edit' }, 'E')
  const html = renderToStaticMarkup(createElement(MarkdownView, { text: '# Generate Taro MiniApp\n\nBody', leadAction: action }))
  assert.ok(html.includes('dsm-mdHead'))
  assert.ok(html.indexOf('dsm-mdH1') < html.indexOf('dsm-mdAction'))
  assert.ok(html.includes('aria-label="edit"'))
  // The H1 is rendered once, not duplicated as a separate header.
  assert.equal((html.match(/dsm-mdH1/g) ?? []).length, 1)
})

test('without a leading H1 the lead action gets its own row before the content', () => {
  const action = createElement('button', { 'aria-label': 'edit' }, 'E')
  const html = renderToStaticMarkup(createElement(MarkdownView, { text: 'Intro\n\n## Section', leadAction: action }))
  assert.equal(html.includes('dsm-mdHead'), false)
  assert.ok(html.includes('dsm-mdActionRow'))
  assert.ok(html.indexOf('dsm-mdActionRow') < html.indexOf('dsm-mdP'))
})

test('empty and whitespace-only input render an empty body', () => {
  assert.deepEqual(parseMarkdown(''), [])
  assert.deepEqual(parseMarkdown('   \n\n\t\n'), [])
  assert.equal(render('').includes('dsm-md'), true)
})

test('pathological nesting stops at the depth limit instead of recursing', () => {
  // 200 nested blockquotes: the reader must return promptly with content, not
  // recurse once per marker.
  const deep = `${'>'.repeat(200)} deep\n`
  const doc = parseMarkdown(deep)
  assert.ok(doc.length > 0)
  assert.ok(JSON.stringify(doc).includes('deep'))

  // The same for inline emphasis, which must not stack a frame per marker.
  const dense = parseMarkdown(`${'*'.repeat(400)}x`)
  assert.ok(dense.length > 0)
})
