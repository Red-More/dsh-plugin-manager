/**
 * What the side preview shows about one skill, derived rather than stored.
 *
 * The preview answers three questions and no more: which tags identify the row,
 * which properties each tab lists, and whether the body can be edited. All three
 * are pure functions of a {@link SkillRow}, so the preview and the card behind it
 * can never disagree about the same observation.
 *
 * Two rules keep this honest:
 *
 * 1. Nothing is invented. A field the harness does not model yet -- the model a
 *    skill binds to, the extension bundle it belongs to -- renders as an em dash
 *    placeholder. The design asks for the sections with a placeholder rather than
 *    for the sections to be absent, so the shape is final while the data is not.
 * 2. Nothing is re-derived that the enablement layer already decided. The four
 *    displayed states come from the same precedence the card uses (`override`
 *    first, then the global layer), so a toggle made in the preview reads back
 *    the same way in both places.
 *
 * @module dsh-plugin-manager/client/skill-detail
 */

import type { FrontmatterField, SkillCategory, SkillRow } from '../shared/types.js'
import type { MessageKey } from './i18n.js'
import type { Translate } from './hooks.js'

/** The four sections the preview offers. */
export type DetailTab = 'description' | 'metadata' | 'model' | 'extension'

/** The four sections in display order. */
export const DETAIL_TABS: readonly { readonly id: DetailTab; readonly labelKey: MessageKey }[] = [
  { id: 'description', labelKey: 'detail.tab.description' },
  { id: 'metadata', labelKey: 'detail.tab.metadata' },
  { id: 'model', labelKey: 'detail.tab.model' },
  { id: 'extension', labelKey: 'detail.tab.extension' },
]

/** The four enablement states, named the way a tag reads them. */
export type DetailState = 'enabled' | 'disabled' | 'workspaceEnabled' | 'workspaceDisabled'

/** One tag beside the title. */
export interface SkillDetailTag {
  readonly label: string
  /**
   * Which tone the tag renders with.
   *
   * `category` is the neutral source tag, `on`/`off` the two global states, and
   * `scoped` marks a workspace override, which is a different claim from "the
   * file says so" and therefore looks different.
   */
  readonly tone: 'category' | 'on' | 'off' | 'scoped'
  /** The tooltip: the full claim, which a short tag label cannot carry. */
  readonly title: string
}

/** One property line in a tab. */
export interface SkillDetailRow {
  /** Stable key, also used as the list key. */
  readonly key: string
  readonly label: string
  readonly value: string
  /** Tooltip, when the value may be truncated or needs its long form. */
  readonly title?: string
  /** Render the value in the monospace face (paths, names, identifiers). */
  readonly mono?: boolean
}

/** Everything the header of the preview shows. */
export interface SkillDetailModel {
  readonly name: string
  /** The category the source tag and the scope row both name. */
  readonly categoryLabel: string
  /** The two tags: source category first, enablement state second. */
  readonly tags: readonly SkillDetailTag[]
  readonly description: string
  /** Whether the body can be rewritten from here. */
  readonly canEdit: boolean
  /** Why editing is unavailable, empty when {@link canEdit} is true. */
  readonly readOnlyReason: string
}

/** The placeholder every field the harness does not model yet shows. */
export const PLACEHOLDER = '—'

/** Values longer than this start collapsed in the metadata section. */
export const META_COLLAPSE_CHARS = 96

/** Max explicit lines before a metadata value starts collapsed. */
export const META_COLLAPSE_LINES = 3

/** One front-matter row as the metadata section renders it. */
export interface SkillMetaRow {
  /** The raw YAML key, never translated. */
  readonly key: string
  /** The value text, with nested blocks already flattened to lines. */
  readonly value: string
  /** Whether the value starts clamped behind an expand control. */
  readonly collapsible: boolean
}

/**
 * Turn the host's front-matter fields into rows for the metadata section.
 *
 * Every field the host sent is kept in order and unknown keys pass through
 * verbatim. Fields the file does not declare never appear: the host sends one
 * entry per present key, so the section has no placeholder rows to fill.
 *
 * @param fields - the host's ordered key/value list, or undefined before load.
 * @returns the rows to render.
 */
export function metaRowsOf(fields: readonly FrontmatterField[] | undefined): readonly SkillMetaRow[] {
  if (fields === undefined) return []
  return fields.map((field) => ({
    key: field.key,
    value: field.value,
    collapsible:
      field.value.length > META_COLLAPSE_CHARS || field.value.split('\n').length > META_COLLAPSE_LINES,
  }))
}

/** The canonical fields a read payload carries even when it has no frontmatter list. */
export interface FrontmatterFallback {
  readonly name?: string | undefined
  readonly description?: string | undefined
  readonly whenToUse?: string | null | undefined
}

/**
 * Keep the metadata tab consistent with the description tab.
 *
 * The host usually returns the parsed YAML keys, but an older host may omit the
 * list entirely and a provider-backed row may have a description that did not
 * come from the file header. Those known fields are appended only when the
 * parsed list does not already declare them: the metadata tab can therefore
 * never claim "no fields" while the description tab shows a description.
 *
 * @param fields - the host's parsed front-matter fields, when it sent any.
 * @param fallbacks - canonical fields from the read payload.
 * @returns the merged fields, preserving the host order and unknown keys.
 */
export function withFrontmatterFallbacks(
  fields: readonly FrontmatterField[] | undefined,
  fallbacks: FrontmatterFallback,
): readonly FrontmatterField[] {
  const merged: FrontmatterField[] = Array.isArray(fields) ? [...fields] : []
  const has = (key: string): boolean => merged.some((field) => field.key === key)
  const append = (key: string, value: string | null | undefined): void => {
    if (value === undefined || value === null || value === '' || has(key)) return
    merged.push({ key, value })
  }
  append('name', fallbacks.name)
  append('description', fallbacks.description)
  append('whenToUse', fallbacks.whenToUse)
  return merged
}

/** The copy key naming one source category. */
function categoryKey(category: SkillCategory): MessageKey {
  if (category === 'workspace') return 'scope.workspace'
  if (category === 'global') return 'scope.global'
  if (category === 'builtin') return 'scope.builtin'
  return 'scope.extension'
}

/**
 * Which of the four states the row displays.
 *
 * An override outranks the global layer because it decides the row; without one
 * the skill's own frontmatter does. This is the same precedence the card's split
 * control uses, expressed as the tag vocabulary instead of the button label.
 *
 * @param skill - the row.
 * @returns the displayed state.
 */
export function detailStateOf(skill: SkillRow): DetailState {
  if (skill.override === 'enabled') return 'workspaceEnabled'
  if (skill.override === 'disabled') return 'workspaceDisabled'
  return skill.globalModelInvocable ? 'enabled' : 'disabled'
}

/** The copy key and tone one displayed state renders as. */
function stateTag(state: DetailState): { readonly labelKey: MessageKey; readonly tone: SkillDetailTag['tone'] } {
  if (state === 'workspaceEnabled') return { labelKey: 'detail.state.workspaceEnabled', tone: 'scoped' }
  if (state === 'workspaceDisabled') return { labelKey: 'detail.state.workspaceDisabled', tone: 'off' }
  return state === 'enabled'
    ? { labelKey: 'detail.state.enabled', tone: 'on' }
    : { labelKey: 'detail.state.disabled', tone: 'off' }
}

/**
 * The sentence naming what the model and `/name` actually get.
 *
 * The two switches are read from the row's own resolved fields rather than
 * re-derived from the override: the host computes `effectiveEnabled` and
 * `userOnly` from the effective layer already, so `enabled` means the model
 * sees it and `userOnly` means only `/name` does. Reading the resolved pair is
 * what keeps this row, the card's capsule and the runtime in agreement without
 * a second copy of the shadow-candidate rules.
 *
 * @param skill - the row.
 * @param tt - the translate function.
 * @returns the sentence.
 */
export function invocationSentence(skill: SkillRow, tt: Translate): string {
  if (skill.effectiveEnabled) return tt('detail.invocation.both', { name: skill.name })
  if (skill.userOnly) return tt('detail.invocation.manualOnly', { name: skill.name })
  return tt('detail.invocation.none')
}

/**
 * Why the body cannot be rewritten, or an empty string when it can.
 *
 * The four reasons are ordered from the most fundamental: a leftover record has
 * no skill at all, a provider-backed skill has a body this panel does not own, a
 * link's body belongs to the source folder, and anything else simply has no
 * writable file. Reporting the first condition that holds is what keeps the
 * message specific instead of "cannot edit" for four different situations.
 *
 * @param skill - the row.
 * @param tt - the translate function.
 * @returns the reason sentence, empty when editing is available.
 */
function readOnlyReasonOf(skill: SkillRow, tt: Translate): string {
  if (skill.orphaned) return tt('detail.readOnlyOrphaned')
  if (!skill.hasFile || skill.path === null) return tt('detail.readOnlyProvider')
  if (skill.linked) return tt('detail.readOnlyLinked')
  if (!skill.fileWritable) return tt('detail.readOnlyNoFile')
  return ''
}

/**
 * Derive the identity, tags and editability of one skill.
 *
 * @param skill - the row.
 * @param tt - the translate function.
 * @returns the header model.
 */
export function detailOf(skill: SkillRow, tt: Translate): SkillDetailModel {
  const categoryLabel = tt(categoryKey(skill.category))
  const state = stateTag(detailStateOf(skill))
  const readOnlyReason = readOnlyReasonOf(skill, tt)
  return {
    name: skill.name,
    categoryLabel,
    tags: [
      { label: categoryLabel, tone: 'category', title: categoryLabel },
      { label: tt(state.labelKey), tone: state.tone, title: tt(state.labelKey) },
    ],
    description: skill.description === '' ? tt('list.noDescription') : skill.description,
    canEdit: readOnlyReason === '',
    readOnlyReason,
  }
}

/** A row value that is present, or the placeholder when it is not. */
function orPlaceholder(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return PLACEHOLDER
  return value
}

/** The copy key naming one workspace override. */
function overrideKey(override: SkillRow['override']): MessageKey {
  if (override === 'enabled') return 'detail.override.enabled'
  if (override === 'disabled') return 'detail.override.disabled'
  return 'detail.override.none'
}

/**
 * The property rows of one tab.
 *
 * The three tabs answer three different questions -- what the skill does, which
 * model may call it, and which bundle ships it -- so each tab lists only the
 * fields that answer its own question. Two fields are deliberately shared: the
 * invocation sentence and the provider both matter to more than one section, and
 * repeating a value is honest where pointing at another tab is not.
 *
 * @param skill - the row.
 * @param tt - the translate function.
 * @param tab - the open tab.
 * @returns the rows, in display order.
 */
export function rowsOf(
  skill: SkillRow,
  tt: Translate,
  tab: DetailTab,
): readonly SkillDetailRow[] {
  if (tab === 'metadata') return []
  if (tab === 'model') {
    // Neither binding exists in this version: a skill is called by whichever
    // model the session chose. The rows stay so the section has its final shape.
    return [
      { key: 'model', label: tt('detail.row.model'), value: PLACEHOLDER, title: tt('detail.modelHint') },
      {
        key: 'modelInvocation',
        label: tt('detail.row.modelInvocation'),
        value: invocationSentence(skill, tt),
      },
    ]
  }

  if (tab === 'extension') {
    return [
      {
        key: 'extension',
        label: tt('detail.row.extension'),
        value: PLACEHOLDER,
        title: tt('detail.extensionHint'),
      },
      { key: 'provider', label: tt('detail.row.provider'), value: orPlaceholder(skill.provider), mono: true },
    ]
  }

  const categoryLabel = tt(categoryKey(skill.category))
  const globalLabel = skill.globalModelInvocable ? tt('detail.state.enabled') : tt('detail.state.disabled')
  const sourceRoot = orPlaceholder(skill.root)
  const filePath = orPlaceholder(skill.path)
  const whenToUse = orPlaceholder(skill.whenToUse)
  return [
    {
      key: 'description',
      label: tt('detail.row.description'),
      value: skill.description === '' ? tt('list.noDescription') : skill.description,
    },
    {
      key: 'whenToUse',
      label: tt('detail.row.whenToUse'),
      value: whenToUse,
      // A tooltip only when there is a value to see in full: hovering the
      // placeholder would otherwise pop up the label it already sits beside.
      title: skill.whenToUse === null ? undefined : skill.whenToUse,
    },
    {
      key: 'invocation',
      label: tt('detail.row.invocation'),
      value: `/${skill.name}`,
      mono: true,
    },
    {
      key: 'modelInvocation',
      label: tt('detail.row.modelInvocation'),
      value: invocationSentence(skill, tt),
    },
    {
      key: 'scope',
      label: tt('detail.row.scope'),
      value: categoryLabel,
    },
    {
      key: 'globalState',
      label: tt('detail.row.globalState'),
      value: globalLabel,
    },
    {
      key: 'workspaceOverride',
      label: tt('detail.row.workspaceOverride'),
      value: tt(overrideKey(skill.override)),
    },
    // The three path-shaped rows carry their value as the tooltip only when the
    // value is real: a placeholder has nothing more to show than it already
    // shows, and a title of "—" would just echo the dash.
    {
      key: 'sourceRoot',
      label: tt('detail.row.sourceRoot'),
      value: sourceRoot,
      title: skill.root === null ? undefined : sourceRoot,
      mono: true,
    },
    { key: 'provider', label: tt('detail.row.provider'), value: orPlaceholder(skill.provider), mono: true },
    {
      key: 'path',
      label: tt('detail.row.path'),
      value: filePath,
      title: skill.path === null ? undefined : filePath,
      mono: true,
    },
  ]
}

/**
 * The one-line explanation shown under a section's rows.
 *
 * A section whose data does not exist yet needs to say why it is empty,
 * otherwise an em dash reads as a bug. The description section needs no
 * explanation: its rows are all real.
 *
 * @param tab - the open tab.
 * @param tt - the translate function.
 * @returns the hint, or null when the section does not need one.
 */
export function hintFor(tab: DetailTab, tt: Translate): string | null {
  if (tab === 'model') return tt('detail.modelHint')
  if (tab === 'extension') return tt('detail.extensionHint')
  return null
}
