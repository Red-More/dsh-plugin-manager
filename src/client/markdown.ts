/**
 * A small Markdown reader.
 *
 * The preview has to show a `SKILL.md` body, and a skill body is Markdown. The
 * plugin ships no runtime dependencies, so this module is the parser: it turns
 * the source into a plain, fully-serializable AST that {@link file://./components/markdown-view.tsx}
 * renders as React elements.
 *
 * Two properties matter more than completeness:
 *
 * 1. **Nothing is ever injected as markup.** There is no raw-HTML node in this
 *    AST and no `dangerouslySetInnerHTML` downstream: anything that is not one
 *    of the constructs below stays a `text` node, so React escapes it. A skill
 *    file is authored by whoever installed it, which makes that the important
 *    guarantee rather than a nicety.
 * 2. **Malformed input cannot hang a render.** Parsing bytes a user can edit
 *    must be linear-ish and total: every loop advances, nesting stops at
 *    {@link MAX_DEPTH}, and an unclosed fence or an unmatched delimiter degrades
 *    to the literal text it came from instead of to an error.
 *
 * The subset is the GitHub-flavoured one a skill file actually uses: ATX
 * headings, paragraphs with hard breaks, fenced code, inline code, emphasis,
 * strikethrough, links and autolinks, blockquotes, ordered/unordered lists with
 * nesting and task items, thematic breaks and tables. Two CommonMark constructs
 * are deliberately left out, and both are recorded at the place they would go:
 * indented code blocks become paragraphs, and a `---` under a paragraph is a
 * thematic break rather than a setext heading. Both are shapes a `SKILL.md`
 * hardly ever uses, and leaving them out removes the two places where this
 * parser would otherwise disagree with a reader's expectation.
 *
 * @module dsh-plugin-manager/client/markdown
 */

/** One inline run inside a block. */
export type MdInline =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'code'; readonly text: string }
  | { readonly kind: 'strong'; readonly children: readonly MdInline[] }
  | { readonly kind: 'em'; readonly children: readonly MdInline[] }
  | { readonly kind: 'strike'; readonly children: readonly MdInline[] }
  | {
      readonly kind: 'link'
      /** The destination as written; the view re-checks it with {@link safeHref}. */
      readonly href: string
      readonly title: string | null
      readonly children: readonly MdInline[]
    }

/** One item of a list. */
export interface MdListItem {
  /** `null` for a plain item, `true`/`false` for a task-list item. */
  readonly checked: boolean | null
  readonly children: readonly MdBlock[]
}

/** A table column's alignment, `null` when the delimiter row says nothing. */
export type MdAlign = 'left' | 'center' | 'right' | null

/** One block-level node. */
export type MdBlock =
  | { readonly kind: 'heading'; readonly level: 1 | 2 | 3 | 4 | 5 | 6; readonly children: readonly MdInline[] }
  | { readonly kind: 'paragraph'; readonly children: readonly MdInline[] }
  | {
      readonly kind: 'list'
      readonly ordered: boolean
      /** The first number of an ordered list; `1` for a bullet list. */
      readonly start: number
      readonly items: readonly MdListItem[]
    }
  | { readonly kind: 'code'; readonly lang: string; readonly text: string }
  | { readonly kind: 'quote'; readonly children: readonly MdBlock[] }
  | { readonly kind: 'rule' }
  | {
      readonly kind: 'table'
      readonly align: readonly MdAlign[]
      readonly head: readonly (readonly MdInline[])[]
      readonly rows: readonly (readonly (readonly MdInline[])[])[]
    }

/**
 * How deep block containers may nest.
 *
 * A blockquote holding a list holding a blockquote can legitimately nest a few
 * levels; a file crafted with thousands of `>` cannot be allowed to recurse
 * until the stack ends. Past this depth the remaining lines are read as plain
 * paragraphs, which is visible but harmless.
 */
const MAX_DEPTH = 8

/** How deep inline constructs may nest, for the same reason. */
const MAX_INLINE_DEPTH = 12

/** The ASCII punctuation a backslash may escape. */
const ESCAPABLE = new Set('\\`*_{}[]()#+-.!|~<>"\'')

/**
 * Decide whether a link destination may become an `href`.
 *
 * Only absolute `http:`, `https:` and `mailto:` URLs and in-page `#fragment`
 * links survive. A relative path is refused as well as `javascript:` and
 * `data:`: this document is rendered inside the application, and a relative URL
 * would resolve against the GUI's own base rather than against the skill file,
 * so it would point somewhere neither the author nor the reader intended.
 *
 * @param href - the destination as written.
 * @returns the trimmed destination, or null when it must not become a link.
 */
export function safeHref(href: string): string | null {
  const trimmed = href.trim()
  if (trimmed === '') return null
  // A fragment is resolved against this document, so it cannot leave it.
  if (trimmed.startsWith('#')) return trimmed
  // Whitespace and control characters inside a scheme are an old way to smuggle
  // `java\nscript:` past a naive check, so detection runs on a stripped copy.
  const compact = trimmed.replace(/[\u0000-\u0020\u007f]/g, '')
  const match = /^([a-z][a-z0-9+.-]*):/i.exec(compact)
  if (match === null) return null
  const scheme = (match[1] ?? '').toLowerCase()
  if (scheme === 'http' || scheme === 'https' || scheme === 'mailto') return trimmed
  return null
}

/** Leading spaces of a line, with a tab counted as the four columns it indents. */
function indentOf(line: string): number {
  let width = 0
  for (const ch of line) {
    if (ch === ' ') width += 1
    else if (ch === '\t') width += 4
    else break
  }
  return width
}

/** The number of identical characters starting at `from`. */
function runLength(text: string, from: number, ch: string): number {
  let length = 0
  while (text.charAt(from + length) === ch) length += 1
  return length
}

/** Where a run of exactly `length` characters starts, or -1. */
function findRun(text: string, from: number, ch: string, length: number): number {
  let index = from
  while (index < text.length) {
    const next = text.indexOf(ch, index)
    if (next === -1) return -1
    const run = runLength(text, next, ch)
    if (run === length) return next
    // A longer run cannot close a shorter one; skip it so the scan stays linear.
    index = next + run
  }
  return -1
}

/** A fenced code block's opening marker. */
interface Fence {
  readonly char: string
  readonly length: number
  readonly lang: string
}

/** Read a fence opener, or null when the line is not one. */
function fenceOpen(line: string): Fence | null {
  const match = /^ {0,3}(`{3,}|~{3,})[ \t]*(.*)$/.exec(line)
  if (match === null) return null
  const marker = match[1] ?? ''
  const info = (match[2] ?? '').trim()
  // A backtick fence's info string may not contain a backtick, otherwise the
  // "closing" fence would be indistinguishable from the opener's own text.
  if (marker.startsWith('`') && info.includes('`')) return null
  const first = marker.charAt(0)
  return { char: first, length: marker.length, lang: (info.split(/[ \t]+/)[0] ?? '').toLowerCase() }
}

/** Whether a line closes the given fence. */
function fenceClose(line: string, fence: Fence): boolean {
  const match = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)
  if (match === null) return false
  const marker = match[1] ?? ''
  return marker.charAt(0) === fence.char && marker.length >= fence.length
}

/** An ATX heading's level and text, or null. */
function atxHeading(line: string): { level: 1 | 2 | 3 | 4 | 5 | 6; text: string } | null {
  const match = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/.exec(line)
  if (match === null) return null
  const hashes = match[1] ?? '#'
  const raw = match[2] ?? ''
  // A closing run of `#` is part of the syntax, not of the text.
  const text = raw.replace(/[ \t]+#+[ \t]*$/, '')
  return { level: hashes.length as 1 | 2 | 3 | 4 | 5 | 6, text }
}

/** Whether a line is a thematic break. */
function isRule(line: string): boolean {
  return /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(line)
}

/** Whether a line opens a blockquote. */
function isQuote(line: string): boolean {
  return /^ {0,3}>/.test(line)
}

/** A list marker found on one line. */
interface Marker {
  readonly ordered: boolean
  /** Indentation of the marker itself. */
  readonly indent: number
  /** Column the item's content starts at. */
  readonly contentIndent: number
  /** The item's first line after the marker (and after a task checkbox). */
  readonly text: string
  /** `null` for a plain item, else whether the task box is ticked. */
  readonly checked: boolean | null
  /** The first number of an ordered list. */
  readonly number: number
}

/** Read a list marker, or null. */
function listMarker(line: string): Marker | null {
  const ordered = /^( {0,3})(\d{1,9})([.)])([ \t]+)(.*)$/.exec(line)
  if (ordered !== null) {
    const rest = ordered[5] ?? ''
    const head = ordered[0].length - rest.length
    const task = /^\[([ xX])\][ \t]+/.exec(rest)
    return {
      ordered: true,
      indent: (ordered[1] ?? '').length,
      contentIndent: head,
      text: task === null ? rest : rest.slice(task[0].length),
      checked: task === null ? null : task[1] !== ' ',
      number: Number.parseInt(ordered[2] ?? '1', 10) || 1,
    }
  }
  const bullet = /^( {0,3})([-*+])([ \t]+)(.*)$/.exec(line)
  if (bullet === null) return null
  const rest = bullet[4] ?? ''
  const head = bullet[0].length - rest.length
  const task = /^\[([ xX])\][ \t]+/.exec(rest)
  return {
    ordered: false,
    indent: (bullet[1] ?? '').length,
    contentIndent: head,
    text: task === null ? rest : rest.slice(task[0].length),
    checked: task === null ? null : task[1] !== ' ',
    number: 1,
  }
}

/** Split a table row into raw cells, honouring escaped pipes. */
function tableCells(line: string): readonly string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  const cells: string[] = []
  let buffer = ''
  for (let index = 0; index < trimmed.length; index += 1) {
    const ch = trimmed.charAt(index)
    if (ch === '\\' && trimmed.charAt(index + 1) === '|') {
      buffer += '|'
      index += 1
      continue
    }
    if (ch === '|') {
      cells.push(buffer.trim())
      buffer = ''
      continue
    }
    buffer += ch
  }
  cells.push(buffer.trim())
  return cells
}

/** The alignment a delimiter cell declares, or undefined when it is not one. */
function delimiterAlign(cell: string): MdAlign | undefined {
  if (!/^:?-+:?$/.test(cell)) return undefined
  const left = cell.startsWith(':')
  const right = cell.endsWith(':')
  if (left && right) return 'center'
  if (right) return 'right'
  if (left) return 'left'
  return null
}

/** Whether a line is a table delimiter row matching `columns`. */
function delimiterRow(line: string, columns: number): readonly MdAlign[] | null {
  const cells = tableCells(line)
  if (cells.length !== columns) return null
  const align: MdAlign[] = []
  for (const cell of cells) {
    const value = delimiterAlign(cell)
    if (value === undefined) return null
    align.push(value)
  }
  return align
}

/** Whether a line begins a block that may not continue a paragraph. */
function startsBlock(line: string): boolean {
  return (
    atxHeading(line) !== null ||
    fenceOpen(line) !== null ||
    isRule(line) ||
    isQuote(line) ||
    listMarker(line) !== null
  )
}

/**
 * Parse the Markdown source into blocks.
 *
 * @param text - the source.
 * @returns the blocks, never null; empty input yields an empty list.
 */
export function parseMarkdown(text: string): readonly MdBlock[] {
  // Normalize line endings and leading tabs once: every later column count then
  // means the same thing whatever the file used for indentation.
  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/^\t+/, (tabs) => '    '.repeat(tabs.length)))
  return parseBlocks(lines, 0)
}

/** Parse one container's lines. */
function parseBlocks(lines: readonly string[], depth: number): readonly MdBlock[] {
  const blocks: MdBlock[] = []
  let index = 0

  while (index < lines.length) {
    const line = lines[index]
    if (line === undefined) break

    if (line.trim() === '') {
      index += 1
      continue
    }

    // Past the nesting limit everything is text: a crafted file must not drive
    // recursion further, and reading the rest as paragraphs keeps the content.
    if (depth > MAX_DEPTH) {
      const rest = lines.slice(index).join('\n').trim()
      if (rest !== '') blocks.push({ kind: 'paragraph', children: parseInline(rest, 0) })
      break
    }

    const fence = fenceOpen(line)
    if (fence !== null) {
      const body: string[] = []
      index += 1
      while (index < lines.length) {
        const next = lines[index]
        if (next === undefined) break
        if (fenceClose(next, fence)) {
          index += 1
          break
        }
        body.push(next)
        index += 1
      }
      // The body is the lines between the fences. An unclosed fence keeps every
      // remaining line and no trailing newline, which is what the file shows;
      // `lines` always ends with the empty string after the final newline, and
      // that artifact is not part of the code.
      const text = body.length > 0 && body[body.length - 1] === '' ? body.slice(0, -1).join('\n') : body.join('\n')
      blocks.push({ kind: 'code', lang: fence.lang, text })
      continue
    }

    const heading = atxHeading(line)
    if (heading !== null) {
      blocks.push({ kind: 'heading', level: heading.level, children: parseInline(heading.text, 0) })
      index += 1
      continue
    }

    if (isRule(line)) {
      blocks.push({ kind: 'rule' })
      index += 1
      continue
    }

    if (isQuote(line)) {
      const inner: string[] = []
      while (index < lines.length) {
        const next = lines[index]
        if (next === undefined) break
        if (next.trim() !== '' && !isQuote(next)) break
        // A blank line inside a quote keeps it open only when another quote line
        // follows; the lookahead below is what decides that.
        if (next.trim() === '') {
          let probe = index + 1
          while (probe < lines.length && (lines[probe] ?? '').trim() === '') probe += 1
          if (probe >= lines.length || !isQuote(lines[probe] ?? '')) break
          inner.push('')
          index += 1
          continue
        }
        inner.push(next.replace(/^ {0,3}> ?/, ''))
        index += 1
      }
      blocks.push({ kind: 'quote', children: parseBlocks(inner, depth + 1) })
      continue
    }

    const marker = listMarker(line)
    if (marker !== null) {
      const parsed = parseList(lines, index, depth, marker)
      blocks.push(parsed.block)
      index = parsed.next
      continue
    }

    // A table needs its delimiter row immediately below the header, so it is
    // decided here rather than inside the paragraph gatherer.
    if (line.includes('|')) {
      const next = lines[index + 1]
      if (next !== undefined) {
        const align = delimiterRow(next, tableCells(line).length)
        if (align !== null) {
          const head = tableCells(line).map((cell) => parseInline(cell, 0))
          const rows: Array<readonly (readonly MdInline[])[]> = []
          index += 2
          while (index < lines.length) {
            const row = lines[index]
            if (row === undefined || row.trim() === '' || !row.includes('|')) break
            const cells = tableCells(row)
            const padded: Array<readonly MdInline[]> = []
            for (let column = 0; column < head.length; column += 1) {
              padded.push(parseInline(cells[column] ?? '', 0))
            }
            rows.push(padded)
            index += 1
          }
          blocks.push({ kind: 'table', align, head, rows })
          continue
        }
      }
    }

    // A paragraph runs until a blank line or a block opener. An indented code
    // block would start here in CommonMark; this reader keeps the text instead,
    // because a skill body that indents prose means a wrapped line.
    const paragraph: string[] = []
    while (index < lines.length) {
      const next = lines[index]
      if (next === undefined || next.trim() === '') break
      if (paragraph.length > 0 && startsBlock(next)) break
      paragraph.push(next.trim())
      index += 1
    }
    blocks.push({ kind: 'paragraph', children: parseInline(paragraph.join('\n'), 0) })
  }

  return blocks
}

/** One list being gathered, plus where reading stopped. */
interface ParsedList {
  readonly block: MdBlock
  readonly next: number
}

/** Gather one list at `start`, including nested content and loose items. */
function parseList(lines: readonly string[], start: number, depth: number, first: Marker): ParsedList {
  const items: Array<{ readonly lines: string[]; readonly checked: boolean | null }> = [
    { lines: [first.text], checked: first.checked },
  ]
  let index = start + 1
  let contentIndent = first.contentIndent
  let markerIndent = first.indent

  while (index < lines.length) {
    const line = lines[index]
    if (line === undefined) break

    const marker = listMarker(line)
    if (marker !== null && marker.ordered === first.ordered && marker.indent <= markerIndent + 1) {
      items.push({ lines: [marker.text], checked: marker.checked })
      contentIndent = marker.contentIndent
      markerIndent = marker.indent
      index += 1
      continue
    }

    if (line.trim() === '') {
      // A blank line only continues the list when what follows is another item
      // or more content of this one; otherwise the list has ended.
      let probe = index + 1
      while (probe < lines.length && (lines[probe] ?? '').trim() === '') probe += 1
      const following = lines[probe]
      if (following === undefined) {
        index = probe
        break
      }
      const nextMarker = listMarker(following)
      const continuesItem = nextMarker !== null && nextMarker.ordered === first.ordered && nextMarker.indent <= markerIndent + 1
      if (!continuesItem && indentOf(following) < contentIndent) break
      // Blank lines inside an item stay, so its own blocks separate the way the
      // author wrote them.
      const current = items[items.length - 1]
      for (let blank = index; blank < probe; blank += 1) current?.lines.push('')
      index = probe
      continue
    }

    const indent = indentOf(line)
    const current = items[items.length - 1]
    if (current === undefined) break
    if (indent >= contentIndent) {
      current.lines.push(line.slice(contentIndent))
      index += 1
      continue
    }
    // A marker indented past the parent's own content column belongs to the
    // parent item; anything shallower ends the list.
    if (indent > markerIndent) {
      current.lines.push(line.slice(indent))
      index += 1
      continue
    }
    break
  }

  return {
    block: {
      kind: 'list',
      ordered: first.ordered,
      start: first.number,
      items: items.map((item) => ({ checked: item.checked, children: parseBlocks(item.lines, depth + 1) })),
    },
    next: index,
  }
}

/** Parse one run of inline content. */
function parseInline(text: string, depth: number): readonly MdInline[] {
  const nodes: MdInline[] = []
  let buffer = ''
  let index = 0

  const flush = (): void => {
    if (buffer === '') return
    nodes.push({ kind: 'text', text: buffer })
    buffer = ''
  }

  // Past the inline nesting limit the rest becomes text: emphasis inside
  // emphasis inside emphasis is a crafted document, not a skill body.
  if (depth > MAX_INLINE_DEPTH) return text === '' ? [] : [{ kind: 'text', text }]

  while (index < text.length) {
    const ch = text.charAt(index)

    // A single newline inside a paragraph is a soft break, which Markdown shows
    // as a space. A hard break (two trailing spaces or a trailing backslash) is
    // not modelled as its own node: the line break collapses to a space and the
    // sentence still reads correctly, which is what a skill body needs.
    if (ch === '\n') {
      // A trailing backslash is Markdown's other hard break marker, and it is
      // syntax rather than text: dropping it keeps `a\` from printing a slash.
      const trimmed = buffer.replace(/[ \t]+$/, '').replace(/\\$/, '')
      buffer = trimmed === '' ? ' ' : `${trimmed} `
      index += 1
      continue
    }

    if (ch === '\\') {
      const next = text.charAt(index + 1)
      if (ESCAPABLE.has(next)) {
        buffer += next
        index += 2
        continue
      }
      buffer += ch
      index += 1
      continue
    }

    if (ch === '`') {
      const run = runLength(text, index, '`')
      const close = findRun(text, index + run, '`', run)
      if (close !== -1) {
        let content = text.slice(index + run, close)
        // One space of padding on each side is syntax, not content.
        if (content.length > 1 && content.startsWith(' ') && content.endsWith(' ') && content.trim() !== '') {
          content = content.slice(1, -1)
        }
        flush()
        nodes.push({ kind: 'code', text: content })
        index = close + run
        continue
      }
      buffer += '`'.repeat(run)
      index += run
      continue
    }

    if (ch === '<') {
      const auto = /^<([a-zA-Z][a-zA-Z0-9+.-]*:[^\s<>]+)>/.exec(text.slice(index))
      if (auto !== null) {
        const destination = auto[1] ?? ''
        flush()
        if (safeHref(destination) === null) {
          nodes.push({ kind: 'text', text: destination })
        } else {
          nodes.push({
            kind: 'link',
            href: destination,
            title: null,
            children: [{ kind: 'text', text: destination }],
          })
        }
        index += auto[0].length
        continue
      }
    }

    if ((ch === '!' && text.charAt(index + 1) === '[') || ch === '[') {
      const image = ch === '!'
      const labelStart = image ? index + 2 : index + 1
      const labelEnd = matchBracket(text, labelStart)
      if (labelEnd !== -1 && text.charAt(labelEnd + 1) === '(') {
        const destinationEnd = matchParen(text, labelEnd + 2)
        if (destinationEnd !== -1) {
          const label = parseInline(text.slice(labelStart, labelEnd), depth + 1)
          const raw = text.slice(labelEnd + 2, destinationEnd).trim()
          const split = /^(\S+)(?:[ \t]+"([^"]*)")?$/.exec(raw) ?? /^(\S+)(?:[ \t]+'([^']*)')?$/.exec(raw)
          const destination = split?.[1] ?? raw
          const title = split?.[2] ?? null
          flush()
          if (image) {
            // No picture is rendered: a remote image would load from a third
            // party on open, and an inline one is not something this panel
            // needs. The alt text is what stays, so nothing silently vanishes.
            nodes.push({ kind: 'text', text: label.map(plainText).join('') })
          } else {
            nodes.push({ kind: 'link', href: destination, title, children: label })
          }
          index = destinationEnd + 1
          continue
        }
      }
    }

    if (ch === '~' && text.charAt(index + 1) === '~') {
      const close = text.indexOf('~~', index + 2)
      if (close !== -1) {
        flush()
        nodes.push({ kind: 'strike', children: parseInline(text.slice(index + 2, close), depth + 1) })
        index = close + 2
        continue
      }
    }

    if (ch === '*' || ch === '_') {
      const double = text.charAt(index + 1) === ch
      const width = double ? 2 : 1
      const close = emphasisClose(text, index + width, ch, width)
      if (close !== -1) {
        flush()
        const children = parseInline(text.slice(index + width, close), depth + 1)
        nodes.push({ kind: double ? 'strong' : 'em', children })
        index = close + width
        continue
      }
      buffer += ch.repeat(width)
      index += width
      continue
    }

    buffer += ch
    index += 1
  }

  flush()
  return nodes
}

/** The text of an inline run, used when a constructs collapses to its label. */
function plainText(node: MdInline): string {
  if (node.kind === 'text' || node.kind === 'code') return node.text
  return node.children.map(plainText).join('')
}

/**
 * Find the `]` matching the `[` before `from`.
 *
 * @param text - the source.
 * @param from - index just past the opening bracket.
 * @returns the index of the closing bracket, or -1.
 */
function matchBracket(text: string, from: number): number {
  let open = 1
  for (let index = from; index < text.length; index += 1) {
    const ch = text.charAt(index)
    if (ch === '\\') {
      index += 1
      continue
    }
    if (ch === '[') open += 1
    else if (ch === ']') {
      open -= 1
      if (open === 0) return index
    }
  }
  return -1
}

/** Find the `)` matching a `(` opened just before `from`. */
function matchParen(text: string, from: number): number {
  let open = 1
  for (let index = from; index < text.length; index += 1) {
    const ch = text.charAt(index)
    if (ch === '\\') {
      index += 1
      continue
    }
    if (ch === '(') open += 1
    else if (ch === ')') {
      open -= 1
      if (open === 0) return index
    }
  }
  return -1
}

/**
 * Find the closing delimiter of an emphasis run.
 *
 * Intraword underscores are refused: `foo_bar_baz` is a name, not emphasis, and
 * a skill body is full of names.
 *
 * @param text - the source.
 * @param from - index just past the opening delimiter.
 * @param ch - the delimiter character.
 * @param width - 1 for emphasis, 2 for strong.
 * @returns the index of the closing delimiter, or -1.
 */
function emphasisClose(text: string, from: number, ch: string, width: number): number {
  if (ch === '_') {
    // An opening `_` must not sit inside a word.
    const before = text.charAt(from - width - 1)
    if (before !== '' && /[0-9A-Za-z]/.test(before)) return -1
  }
  const delimiter = ch.repeat(width)
  let index = from
  while (index < text.length) {
    const next = text.indexOf(delimiter, index)
    if (next === -1) return -1
    if (text.charAt(next - 1) === '\\') {
      index = next + width
      continue
    }
    // The closing run must not be part of a longer run of the same character,
    // otherwise `***x***` would close strong on the first two of the last three.
    const runBefore = runLength(text, next, ch)
    if (runBefore !== width) {
      index = next + runBefore
      continue
    }
    if (ch === '_') {
      const after = text.charAt(next + width)
      if (after !== '' && /[0-9A-Za-z]/.test(after)) {
        index = next + width
        continue
      }
    }
    if (next === from) return -1
    return next
  }
  return -1
}
