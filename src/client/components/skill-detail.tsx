/**
 * The side preview: one skill's detail page, opened from a card.
 *
 * Three regions, in the order the interaction needs them:
 *
 * 1. a bar with exactly three view controls -- back, full width, and the side
 *    layout switch. The reference screen also carried a "quote" action and a
 *    "more" menu; both are deliberately absent here, because this page has no
 *    action set of its own yet and a menu of one item is a worse answer than
 *    none. When the preview grows actions, they belong in this bar;
 * 2. the identity block: a tile, the name, and the two tags that say which
 *    source the skill came from and which layer currently decides it;
 * 3. the body: three tabs over a property list, then the Markdown text with its
 *    own edit and save.
 *
 * The component reads nothing on mount that it can avoid. The body is the one
 * thing that must be fetched, and it is fetched only for a row that has a file:
 * a provider-backed or leftover row has no body to read, and asking anyway would
 * turn a known state into an error banner.
 *
 * @module dsh-plugin-manager/client/components/skill-detail
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { FrontmatterField, SkillRow } from '../../shared/types.js'
import type { Api } from '../api.js'
import type { PreviewLayering } from '../../shared/settings.js'
import type { MessageKey } from '../i18n.js'
import { usePopover, type Translate } from '../hooks.js'
import {
  DETAIL_TABS,
  detailOf,
  hintFor,
  metaRowsOf,
  rowsOf,
  withFrontmatterFallbacks,
  type DetailTab,
} from '../skill-detail.js'
import { AnchoredMenu } from './anchored-menu.js'
import { PencilGlyph, WhaleGlyph } from './icons.js'
import { MarkdownView } from './markdown-view.js'

/**
 * How the preview is presented, chosen from the view menu.
 *
 * `side` follows the configured layering (beside the list, or floating over it);
 * `modal` floats over the workspace with a backdrop; `full` takes the whole
 * workspace. None of the three can cover the shell's global header, because the
 * preview is always bounded by the workspace body.
 */
export type DetailMode = 'side' | 'modal' | 'full'

/** Every view mode, in the order the menu lists them. */
export const DETAIL_MODES: readonly { readonly id: DetailMode; readonly labelKey: MessageKey; readonly hintKey: MessageKey }[] = [
  { id: 'side', labelKey: 'detail.mode.side', hintKey: 'detail.mode.sideHint' },
  { id: 'modal', labelKey: 'detail.mode.modal', hintKey: 'detail.mode.modalHint' },
  { id: 'full', labelKey: 'detail.mode.full', hintKey: 'detail.mode.fullHint' },
]

/** Props for {@link SkillDetailPanel}. */
export interface SkillDetailProps {
  readonly api: Api
  readonly skill: SkillRow
  /** The workspace the panel is scoped to; passed to `read` and `update`. */
  readonly workspace: string | undefined
  readonly locale: string
  readonly tt: Translate
  /** How the preview is shown; chosen from the view menu. */
  readonly mode: DetailMode
  /** The configured layering, which only the side mode follows. */
  readonly layering: PreviewLayering
  /** Close the preview and go back to the list. */
  readonly onBack: () => void
  /** Switch to another view mode. */
  readonly onMode: (mode: DetailMode) => void
}

/** The body as the editor sees it: the three fields a save can change. */
interface Body {
  readonly content: string
  readonly description: string
  readonly whenToUse: string | null
  /** The file's YAML header, flattened by the host into ordered key/value rows. */
  readonly frontmatter: readonly FrontmatterField[]
}

/**
 * Whether this row has a body this panel can read at all.
 *
 * A leftover record's file is gone, and a provider-backed row never had one:
 * both are known states, so neither should cost a request or an error.
 *
 * @param skill - the row.
 * @returns whether a read is possible.
 */
function readable(skill: SkillRow): boolean {
  return skill.path !== null && !skill.orphaned
}

/** A drawn arrow for the back control. */
function BackGlyph(): ReactNode {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M13 8H3.4" />
      <path d="M6.8 4.4 3.2 8l3.6 3.6" />
    </svg>
  )
}

/**
 * A drawn glyph for one view mode.
 *
 * Three drawings rather than one that changes: the trigger is a menu of three
 * choices, so each row shows the shape the reader is choosing, and the trigger
 * itself carries the current one.
 */
function ModeGlyph({ mode }: { readonly mode: DetailMode }): ReactNode {
  if (mode === 'modal') {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
        <rect x="2.2" y="3" width="11.6" height="10" rx="1.4" />
        <rect x="4.8" y="5.4" width="6.4" height="5.2" rx="1" fill="currentColor" stroke="none" opacity="0.55" />
      </svg>
    )
  }
  if (mode === 'full') {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
        <rect x="2.2" y="3" width="11.6" height="10" rx="1.4" />
        <rect x="4" y="4.8" width="8" height="6.4" rx="1" fill="currentColor" stroke="none" opacity="0.55" />
      </svg>
    )
  }
  // A column beside a page: the side preview in its squeezed arrangement.
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.2" y="3" width="11.6" height="10" rx="1.4" />
      <path d="M9.4 3v10" />
      <rect x="9.4" y="3" width="4.4" height="10" fill="currentColor" stroke="none" opacity="0.16" />
    </svg>
  )
}

/** A filled tick marking the current choice in the view menu. */
function TickGlyph(): ReactNode {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.4 8.6 6.4 11.6 12.6 4.8" />
    </svg>
  )
}

/** Props for {@link SkillMetaSection}. */
export interface SkillMetaSectionProps {
  /** Every front-matter key the host read from the file, in file order. */
  readonly frontmatter?: readonly FrontmatterField[] | undefined
  /** The file is still being read, so the empty state is not a real answer yet. */
  readonly loading?: boolean | undefined
  /** The file cannot be read at all, so it has no metadata to report. */
  readonly unavailable?: boolean | undefined
  readonly tt: Translate
}

/**
 * Render the file-header metadata section.
 *
 * Every key the YAML header declares is shown under its own raw name; unknown
 * keys pass through untouched and a key the file does not declare has no row.
 * Long values wrap, start clamped to three lines, and can be expanded in place.
 *
 * @param props - the host's key/value list plus the loading and translate state.
 */
export function SkillMetaSection({
  frontmatter,
  loading = false,
  unavailable = false,
  tt,
}: SkillMetaSectionProps): ReactNode {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const rows = metaRowsOf(frontmatter)

  const toggle = (key: string): void => {
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  return (
    <section className="dsm-detailMeta" aria-label={tt('detail.meta.title')}>
      <h3 className="dsm-detailMetaTitle">{tt('detail.meta.title')}</h3>
      {loading ? (
        <p className="dsm-detailMetaEmpty">{tt('detail.meta.loading')}</p>
      ) : unavailable ? (
        <p className="dsm-detailMetaEmpty">{tt('detail.meta.unavailable')}</p>
      ) : rows.length === 0 ? (
        <p className="dsm-detailMetaEmpty">{tt('detail.meta.empty')}</p>
      ) : (
        <dl className="dsm-detailMetaList">
          {rows.map((row) => {
            const open = !row.collapsible || expanded.has(row.key)
            return (
              <div key={row.key} className="dsm-detailMetaRow">
                <dt className="dsm-detailMetaKey">{row.key}</dt>
                <dd
                  className="dsm-detailMetaValue"
                  data-clamped={row.collapsible && !open ? 'true' : undefined}
                >
                  {row.value}
                </dd>
                {row.collapsible ? (
                  <button
                    type="button"
                    className="dsm-metaToggle"
                    aria-expanded={open}
                    onClick={() => toggle(row.key)}
                  >
                    {tt(open ? 'detail.meta.collapse' : 'detail.meta.expand')}
                  </button>
                ) : null}
              </div>
            )
          })}
        </dl>
      )}
    </section>
  )
}

/**
 * Render one skill's detail page.
 *
 * @param props - the row, the panel context and the view controls.
 */
export function SkillDetailPanel(props: SkillDetailProps): ReactNode {
  const { api, skill, workspace, tt, mode, layering } = props

  // The menu hangs from its own trigger, which is the switch-view button.
  const modeMenu = usePopover()
  const modeTrigger = useRef<HTMLButtonElement | null>(null)
  // The drawer is the scroll container; the offset is restored across the
  // preview/editor swap so a height change cannot make the panel jump.
  const scrollRef = useRef<HTMLElement | null>(null)
  const pendingScrollRef = useRef<number | null>(null)

  const [tab, setTab] = useState<DetailTab>('description')
  const [body, setBody] = useState<Body | undefined>(undefined)
  const [readError, setReadError] = useState<string | undefined>(undefined)
  const [draft, setDraft] = useState<string | undefined>(undefined)
  const [saveError, setSaveError] = useState<string | undefined>(undefined)
  const [saving, setSaving] = useState(false)
  const editing = draft !== undefined

  const model = detailOf(skill, tt)
  const hint = hintFor(tab, tt)
  const rows = rowsOf(skill, tt, tab)
  const skillPath = skill.path
  const canRead = readable(skill)

  /**
   * Read the body whenever the preview lands on a different row.
   *
   * The key is the row's own identity, so a toggle that patches the row in place
   * does not re-read the file (the body did not change) while switching to
   * another row does. The `live` flag drops a response that a later selection
   * superseded, which is what stops one skill's body from appearing under
   * another skill's title.
   */
  useEffect(() => {
    setTab('description')
    setBody(undefined)
    setReadError(undefined)
    setDraft(undefined)
    setSaveError(undefined)
    if (!canRead || skillPath === null) return undefined

    let live = true
    void api
      .read(skill.name, skillPath, workspace)
      .then((payload) => {
        if (!live) return
        setBody({
          content: payload.content,
          description: payload.description,
          whenToUse: payload.whenToUse,
          frontmatter: withFrontmatterFallbacks(payload.frontmatter, {
            name: payload.name,
            description: payload.description,
            whenToUse: payload.whenToUse,
          }),
        })
      })
      .catch((caught: unknown) => {
        if (!live) return
        setReadError(caught instanceof Error ? caught.message : String(caught))
      })
    return () => {
      live = false
    }
  }, [api, canRead, skill.name, skillPath, workspace])

  /** Capture the drawer offset just before the content swaps. */
  const rememberScroll = useCallback((): void => {
    pendingScrollRef.current = scrollRef.current?.scrollTop ?? null
  }, [])

  // Apply the remembered offset before paint. The body keeps its own height in
  // both modes, so this is normally a no-op; it only guards the edge cases
  // where the shorter side of the swap would otherwise clamp the scroll top.
  useLayoutEffect(() => {
    const pending = pendingScrollRef.current
    if (pending === null) return
    pendingScrollRef.current = null
    const section = scrollRef.current
    if (section === null) return
    const max = Math.max(0, section.scrollHeight - section.clientHeight)
    section.scrollTop = Math.min(pending, max)
  }, [editing])

  /** Start editing from the body as it is on screen, not from a stale draft. */
  const startEdit = useCallback((): void => {
    if (body === undefined) return
    rememberScroll()
    setDraft(body.content)
    setSaveError(undefined)
  }, [body, rememberScroll])

  const cancelEdit = useCallback((): void => {
    rememberScroll()
    setDraft(undefined)
    setSaveError(undefined)
  }, [rememberScroll])

  /**
   * Save the draft back to the skill file.
   *
   * The payload keeps the description and when-to-use the file already had: this
   * editor owns the body only, and sending an empty description would make the
   * host refuse the write rather than save the text the user edited.
   */
  const save = useCallback((): void => {
    if (draft === undefined || body === undefined || skillPath === null) return
    setSaving(true)
    setSaveError(undefined)
    void api
      .update({
        name: skill.name,
        path: skillPath,
        description: body.description,
        whenToUse: body.whenToUse ?? undefined,
        content: draft,
        workspace,
      })
      .then(() => {
        // The saved text is what the file now holds, so the preview shows the
        // draft immediately and does not depend on a second read.
        rememberScroll()
        setBody({ ...body, content: draft })
        setDraft(undefined)
      })
      .catch((caught: unknown) => {
        setSaveError(tt('detail.saveFailed', { error: caught instanceof Error ? caught.message : String(caught) }))
      })
      .finally(() => setSaving(false))
  }, [api, body, draft, rememberScroll, skill.name, skillPath, tt, workspace])

  const blockedReason = model.canEdit ? undefined : model.readOnlyReason

  // The edit entry is an icon action beside the body's own leading title, not a
  // text button in a redundant "body" header. It still ships disabled from the
  // first paint, so a click cannot open an editor over text nobody has read.
  const editButton = (
    <button
      type="button"
      className="dsm-iconBtn dsm-detailEditBtn"
      aria-label={tt('detail.edit')}
      title={blockedReason ?? tt('detail.editHint')}
      disabled={!model.canEdit || body === undefined}
      onClick={startEdit}
    >
      <PencilGlyph size={15} />
    </button>
  )

  return (
    <section
      ref={scrollRef}
      className="dsm-detail"
      data-mode={mode}
      data-layering={layering}
      aria-label={skill.name}
      // Keep an internal press from bubbling to any outside handler. The
      // document capture listener for drawer dismissal also checks containment
      // (see drawer-dismiss), because capture runs before this handler.
      onPointerDown={(event) => event.stopPropagation()}
      // A modal is announced as one: assistive technology needs to know the
      // rest of the workspace is inert behind it, which is exactly what the
      // scrim means visually. The side and full views stay a plain region,
      // because neither claims to block anything.
      role={mode === 'modal' ? 'dialog' : undefined}
      aria-modal={mode === 'modal' ? true : undefined}
    >
      <div className="dsm-detailBar">
        <button
          type="button"
          className="dsm-iconBtn"
          aria-label={tt('detail.back')}
          title={tt('detail.backHint')}
          onClick={props.onBack}
        >
          <BackGlyph />
        </button>
        {/* One trigger instead of three toggles: the view has three exclusive
            choices, so a menu that shows the current one is a shorter path than
            a button whose meaning depends on the state it is in. */}
        <button
          ref={modeTrigger}
          type="button"
          className="dsm-iconBtn"
          aria-label={tt('detail.switchView')}
          aria-haspopup="menu"
          aria-expanded={modeMenu.open}
          title={tt('detail.switchHint')}
          onClick={modeMenu.toggle}
        >
          <ModeGlyph mode={mode} />
        </button>
      </div>

      <header className="dsm-detailHead">
        <span className="dsm-detailTile" aria-hidden="true">
          <WhaleGlyph size={28} />
        </span>
        <div className="dsm-detailMain">
          {/* The tags sit at the top-right of the name, not under it: they
              qualify the title, and a second line for them would push the tabs
              down on every skill whose description is long. */}
          <div className="dsm-detailNameRow">
            <h2 className="dsm-detailName" title={skill.name}>
              {model.name}
            </h2>
            <span className="dsm-detailTags">
              {model.tags.map((tag, index) => (
                <span
                  // Keyed by position, not by label: the state tag's text
                  // changes with the row's state, so a label key would remount
                  // it on every toggle for no reason.
                  key={index}
                  className="dsm-tag"
                  data-tone={tag.tone === 'category' ? 'muted' : tag.tone === 'scoped' ? 'scoped' : tag.tone === 'on' ? 'ok' : 'warn'}
                  title={tag.title}
                >
                  {tag.label}
                </span>
              ))}
            </span>
          </div>
        </div>
      </header>

      <div className="dsm-detailTabs" role="tablist" aria-label={tt('detail.tabsLabel')}>
        {DETAIL_TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            className="dsm-detailTab"
            data-active={tab === entry.id ? 'true' : undefined}
            aria-selected={tab === entry.id}
            tabIndex={tab === entry.id ? 0 : -1}
            onClick={() => setTab(entry.id)}
          >
            {tt(entry.labelKey)}
          </button>
        ))}
      </div>

      {tab === 'metadata' ? (
        <SkillMetaSection
          key={`${skill.name}\u0000${skillPath ?? ''}`}
          frontmatter={body?.frontmatter}
          loading={canRead && body === undefined && readError === undefined}
          unavailable={!canRead || readError !== undefined}
          tt={tt}
        />
      ) : (
        <>
          <dl className="dsm-detailProps">
            {rows.map((row) => (
              <div key={row.key} className="dsm-detailProp">
                <dt className="dsm-detailPropLabel">{row.label}</dt>
                <dd className="dsm-detailPropValue" data-mono={row.mono === true ? 'true' : undefined} title={row.title}>
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>

          {hint === null ? null : <p className="dsm-detailHint">{hint}</p>}
        </>
      )}

      <div className="dsm-detailBody">
        {editing ? (
          <>
            <div className="dsm-detailBodyBar dsm-detailBodyBarEnd">
              <button type="button" className="dsm-btn dsm-btnSm" disabled={saving} onClick={cancelEdit}>
                {tt('common.cancel')}
              </button>
              <button
                type="button"
                className="dsm-btn dsm-btnPrimary dsm-btnSm"
                disabled={saving}
                onClick={save}
              >
                {saving ? <span className="dsm-spinner" /> : null}
                {saving ? tt('detail.saving') : tt('detail.save')}
              </button>
            </div>
            {saveError === undefined ? null : <p className="dsm-detailError">{saveError}</p>}
            <textarea
              className="dsm-detailEditor"
              value={draft}
              spellCheck={false}
              aria-label={tt('detail.body')}
              onChange={(event) => setDraft(event.target.value)}
            />
          </>
        ) : readError !== undefined ? (
          <>
            <div className="dsm-detailBodyBar dsm-detailBodyBarEnd">{editButton}</div>
            <div className="dsm-detailBodyState" data-tone="error">
              {tt('detail.bodyFailed', { error: readError })}
            </div>
          </>
        ) : !canRead ? (
          <>
            <div className="dsm-detailBodyBar dsm-detailBodyBarEnd">{editButton}</div>
            <div className="dsm-detailBodyState">{model.readOnlyReason}</div>
          </>
        ) : body === undefined ? (
          <>
            <div className="dsm-detailBodyBar dsm-detailBodyBarEnd">{editButton}</div>
            <div className="dsm-detailBodyState">{tt('detail.bodyLoading')}</div>
          </>
        ) : body.content.trim() === '' ? (
          <>
            <div className="dsm-detailBodyBar dsm-detailBodyBarEnd">{editButton}</div>
            <div className="dsm-detailBodyState">{tt('detail.bodyEmpty')}</div>
          </>
        ) : (
          <div className="dsm-detailMarkdown">
            <MarkdownView text={body.content} leadAction={editButton} />
          </div>
        )}
      </div>

      <AnchoredMenu
        anchor={modeTrigger}
        open={modeMenu.open}
        onClose={modeMenu.close}
        label={tt('detail.switchView')}
        align="start"
      >
        {DETAIL_MODES.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="menuitemradio"
            className="dsm-menuItem dsm-modeItem"
            data-active={mode === entry.id ? 'true' : undefined}
            aria-checked={mode === entry.id}
            title={tt(entry.hintKey)}
            onClick={() => {
              modeMenu.close()
              props.onMode(entry.id)
            }}
          >
            <span className="dsm-modeGlyph" aria-hidden="true">
              <ModeGlyph mode={entry.id} />
            </span>
            <span className="dsm-modeLabel">{tt(entry.labelKey)}</span>
            <span className="dsm-modeTick" aria-hidden="true">
              {mode === entry.id ? <TickGlyph /> : null}
            </span>
          </button>
        ))}
      </AnchoredMenu>
    </section>
  )
}
