/**
 * Inline SVG glyphs.
 *
 * Icons are drawn here rather than imported: the plugin must not depend on any
 * `@deepseek-ai/dsh-client-*` package, whose internals change without notice.
 * Every glyph inherits `currentColor` so it follows the surrounding text.
 *
 * @module dsh-plugin-manager/client/components/icons
 */

import type { ReactElement } from 'react'

/** Props shared by the small glyphs. */
interface GlyphProps {
  readonly size?: number
}

/** A skill file. */
export function SkillGlyph({ size = 10, filled = false }: GlyphProps & { readonly filled?: boolean }): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {/* A filled body on an enabled card: the solid tile and its filled glyph
          are a second, non-colour signal of the active state. */}
      <path d="M4 2.6h4.6l3.4 3.4v7.4H4z" fillOpacity={filled ? 0.32 : undefined} />
      <path d="M8.6 2.6v3.4H12" />
    </svg>
  )
}

/** A folder outline, used in the browser and on folder rows. */
export function FolderGlyph({ size = 10 }: GlyphProps): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M1.8 4.2a1 1 0 0 1 1-1h3.1l1.3 1.5h6a1 1 0 0 1 1 1v6.1a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1z" />
    </svg>
  )
}

/** A magnifier. */
export function SearchGlyph({ size = 9 }: GlyphProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <circle cx="7" cy="7" r="4.2" />
      <path d="M10.2 10.2 13.5 13.5" strokeLinecap="round" />
    </svg>
  )
}

/** A circled i, for the explanatory hover card. */
export function InfoGlyph({ size = 13 }: GlyphProps): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="6" />
      <path d="M8 7.2v4" />
      <circle cx="8" cy="4.9" r="0.75" fill="currentColor" stroke="none" />
    </svg>
  )
}

/** A circular arrow. */
export function RefreshIcon({ size = 10 }: GlyphProps): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M13.2 7.2a5.2 5.2 0 1 1-1.6-3.6" />
      <path d="M13.4 2.6v3.6H9.8" />
    </svg>
  )
}

/** An arrow leaving a tray. */
export function UploadIcon({ size = 10 }: GlyphProps): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8 10.6V2.8" />
      <path d="M4.9 5.9 8 2.8l3.1 3.1" />
      <path d="M2.8 11.2v1.6a.9.9 0 0 0 .9.9h8.6a.9.9 0 0 0 .9-.9v-1.6" />
    </svg>
  )
}

/** Three sliders, for the settings entry. */
export function SlidersGlyph({ size = 10 }: GlyphProps): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M2.6 4.4h10.8" />
      <path d="M2.6 8h10.8" />
      <path d="M2.6 11.6h10.8" />
      <circle cx="5.8" cy="4.4" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="10.2" cy="8" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="7" cy="11.6" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  )
}

/**
 * The sidebar row glyph.
 *
 * The shell owns the row's button, label and geometry; this draws only the mark,
 * at the size the shell asks for.
 *
 * @param props - the shell's square edge.
 */
export function SidebarIcon({ size = 16 }: GlyphProps): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 3.4h4.4l3.2 3.2v6H3z" />
      <path d="M7.4 3.4v3.2h3.2" />
      <path d="M12.4 5.6v7H6" opacity="0.55" />
    </svg>
  )
}

/** A chevron pointing down, for split-button carets. */
export function CaretDownGlyph(): ReactElement {
  return <span className="dsm-caretGlyph" aria-hidden="true" />
}

/**
 * A plug, for MCP server rows.
 *
 * The tile is a label rather than a picture, so the glyph stays small and carries
 * no colour of its own: it inherits the row's state colour the same way the skill
 * tile does.
 *
 * @param props - the shell's square edge.
 */
export function McpGlyph({ size = 9 }: GlyphProps): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 2.4v3" />
      <path d="M10 2.4v3" />
      <path d="M4.4 5.4h7.2v3.1a3.6 3.6 0 0 1-7.2 0z" />
      <path d="M8 12.1v1.5" />
    </svg>
  )
}
