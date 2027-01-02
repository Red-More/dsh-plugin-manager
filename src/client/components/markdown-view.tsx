/**
 * Render the Markdown AST as React elements.
 *
 * Every node becomes a real element, which is the whole point: the body comes
 * from a file the user installed, so it is rendered, never injected. There is no
 * `dangerouslySetInnerHTML` here and no raw-HTML node upstream to feed one — the
 * parser has no such construct, so literal HTML in a skill body arrives as a
 * `text` node and React escapes it on the way out.
 *
 * The elements carry class names only. The stylesheet owns every colour, size
 * and rhythm, which is what keeps the rendered body on the host's theme tokens
 * instead of hard-coding a palette that would break in dark mode.
 *
 * @module dsh-plugin-manager/client/components/markdown-view
 */

import { createElement, type ReactElement, type ReactNode } from 'react'
import { parseMarkdown, safeHref, type MdAlign, type MdBlock, type MdInline } from '../markdown.js'

/** Props for {@link MarkdownView}. */
export interface MarkdownViewProps {
  /** The Markdown source. */
  readonly text: string
  /**
   * An optional action rendered at the right of the leading H1. When the body
   * has no leading H1 the action gets a compact right-aligned row of its own,
   * so it is never positioned over the first paragraph.
   */
  readonly leadAction?: ReactNode
}

/**
 * The tag one heading level renders as.
 *
 * Kept as a string and passed to `createElement` rather than being capitalised
 * into a local component: a local wrapper would add a component boundary for no
 * gain, and the tag is the only thing that differs between the six levels.
 *
 * @param level - the heading level.
 * @returns the tag name.
 */
function headingTag(level: 1 | 2 | 3 | 4 | 5 | 6): 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' {
  if (level === 1) return 'h1'
  if (level === 2) return 'h2'
  if (level === 3) return 'h3'
  if (level === 4) return 'h4'
  if (level === 5) return 'h5'
  return 'h6'
}

/**
 * Render one inline run.
 *
 * @param node - the run.
 * @param index - its position, used as the React key.
 * @returns the element, or the plain text of a run with no safe target.
 */
function renderInline(node: MdInline, index: number): ReactNode {
  if (node.kind === 'text') return node.text
  if (node.kind === 'code') {
    return (
      <code key={index} className="dsm-mdInlineCode">
        {node.text}
      </code>
    )
  }
  if (node.kind === 'strong') {
    return <strong key={index}>{node.children.map(renderInline)}</strong>
  }
  if (node.kind === 'em') {
    return <em key={index}>{node.children.map(renderInline)}</em>
  }
  if (node.kind === 'strike') {
    return <del key={index}>{node.children.map(renderInline)}</del>
  }

  const href = safeHref(node.href)
  // A destination this view refuses renders as its label: the words the author
  // linked still read, but nothing is clickable and no scheme is ever followed.
  if (href === null) {
    return (
      <span key={index} className="dsm-mdLink dsm-mdLinkBlocked" title={node.href}>
        {node.children.map(renderInline)}
      </span>
    )
  }
  return (
    <a
      key={index}
      className="dsm-mdLink"
      href={href}
      title={node.title ?? undefined}
      target="_blank"
      rel="noopener noreferrer"
    >
      {node.children.map(renderInline)}
    </a>
  )
}

/** The `data-align` attribute one column shows, when it has an alignment. */
function alignAttr(align: MdAlign | undefined): { readonly 'data-align'?: string } {
  if (align === null || align === undefined) return {}
  return { 'data-align': align }
}

/**
 * Render one block.
 *
 * @param node - the block.
 * @param index - its position, used as the React key.
 * @returns the element.
 */
function renderBlock(node: MdBlock, index: number): ReactElement {
  if (node.kind === 'heading') {
    return createElement(
      headingTag(node.level),
      { key: index, className: `dsm-mdH${node.level}` },
      node.children.map(renderInline),
    )
  }

  if (node.kind === 'paragraph') {
    return (
      <p key={index} className="dsm-mdP">
        {node.children.map(renderInline)}
      </p>
    )
  }

  if (node.kind === 'code') {
    return (
      <pre key={index} className="dsm-mdPre">
        <code className="dsm-mdCode" data-lang={node.lang === '' ? undefined : node.lang}>
          {node.text}
        </code>
      </pre>
    )
  }

  if (node.kind === 'quote') {
    return (
      <blockquote key={index} className="dsm-mdQuote">
        {node.children.map(renderBlock)}
      </blockquote>
    )
  }

  if (node.kind === 'rule') {
    return <hr key={index} className="dsm-mdRule" />
  }

  if (node.kind === 'table') {
    return (
      <div key={index} className="dsm-mdTableWrap">
        <table className="dsm-mdTable">
          <thead>
            <tr>
              {node.head.map((cell, column) => (
                <th key={column} {...alignAttr(node.align[column])}>
                  {cell.map(renderInline)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {node.rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, column) => (
                  <td key={column} {...alignAttr(node.align[column])}>
                    {cell.map(renderInline)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }

  const ListTag = node.ordered ? 'ol' : 'ul'
  return createElement(
    ListTag,
    {
      key: index,
      className: 'dsm-mdList',
      // `start` only means something for an ordered list that does not begin at
      // one; emitting it elsewhere would put a pointless attribute on every `ul`.
      ...(node.ordered && node.start !== 1 ? { start: node.start } : {}),
    },
    node.items.map((item, itemIndex) => (
      <li key={itemIndex} className="dsm-mdLi">
        {item.checked === null ? null : (
          // A read-only display of a task list: the box reports what the file
          // says and is disabled, so it can never look editable.
          <input type="checkbox" className="dsm-mdCheck" disabled checked={item.checked === true} />
        )}
        {item.children.map(renderBlock)}
      </li>
    )),
  )
}

/**
 * Render Markdown source.
 *
 * @param props - the source.
 */
export function MarkdownView({ text, leadAction }: MarkdownViewProps): ReactNode {
  const blocks = parseMarkdown(text)
  const lead = blocks[0]
  // A skill body usually opens with its own H1. Letting that heading share a
  // row with the edit action makes the content title the section header and
  // retires the redundant "body" label above it.
  if (lead !== undefined && lead.kind === 'heading' && lead.level === 1) {
    return (
      <div className="dsm-md">
        <div className="dsm-mdHead">
          {renderBlock(lead, 0)}
          {leadAction === undefined ? null : <div className="dsm-mdAction">{leadAction}</div>}
        </div>
        {blocks.slice(1).map((node, index) => renderBlock(node, index + 1))}
      </div>
    )
  }
  return (
    <div className="dsm-md">
      {leadAction === undefined ? null : <div className="dsm-mdActionRow">{leadAction}</div>}
      {blocks.map(renderBlock)}
    </div>
  )
}
