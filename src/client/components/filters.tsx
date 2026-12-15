/**
 * Search box and the two filter controls.
 *
 * Filtering is client-side on purpose: the catalog is already in memory, so a
 * keystroke must never cost a round trip.
 *
 * @module dsh-plugin-manager/client/components/filters
 */

import type { ReactNode } from 'react'
import type { ScopeFilter, StatusFilter } from '../../shared/types.js'
import type { MessageKey } from '../i18n.js'
import type { Translate } from '../hooks.js'
import { SearchGlyph } from './icons.js'

/** The scope chips, in display order. */
export const SCOPE_FILTERS: ReadonlyArray<{ readonly id: ScopeFilter; readonly labelKey: MessageKey }> = [
  { id: 'all', labelKey: 'scope.all' },
  { id: 'global', labelKey: 'scope.global' },
  { id: 'workspace', labelKey: 'scope.workspace' },
  { id: 'extension', labelKey: 'scope.extension' },
  { id: 'builtin', labelKey: 'scope.builtin' },
]

/** The status options. */
export const STATUS_FILTERS: ReadonlyArray<{ readonly id: StatusFilter; readonly labelKey: MessageKey }> = [
  { id: 'all', labelKey: 'status.all' },
  { id: 'enabled', labelKey: 'status.enabled' },
  { id: 'disabled', labelKey: 'status.disabled' },
]

/** Props for the search field. */
export interface SearchBoxProps {
  readonly value: string
  readonly tt: Translate
  readonly onChange: (value: string) => void
}

/** Render the search field. */
export function SearchBox({ value, tt, onChange }: SearchBoxProps): ReactNode {
  return (
    <div className="dsm-searchWrap">
      <span className="dsm-searchIcon" aria-hidden="true">
        <SearchGlyph />
      </span>
      <input
        className="dsm-search"
        type="search"
        value={value}
        spellCheck={false}
        placeholder={tt('search.placeholder')}
        aria-label={tt('search.label')}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value !== '') {
            event.stopPropagation()
            onChange('')
          }
        }}
      />
      {value === '' ? null : (
        <button
          type="button"
          className="dsm-searchClear"
          aria-label={tt('search.clear')}
          title={tt('search.clear')}
          onClick={() => onChange('')}
        >
          ×
        </button>
      )}
    </div>
  )
}

/** Props for the filter row. */
export interface FilterRowProps {
  readonly scope: ScopeFilter
  readonly status: StatusFilter
  readonly shown: number
  readonly tt: Translate
  readonly onScope: (value: ScopeFilter) => void
  readonly onStatus: (value: StatusFilter) => void
  /**
   * The scope chips to offer.
   *
   * The skills tab offers five buckets and the MCP tab offers two, because a
   * custom MCP server is either global or owned by one workspace. Passing the list
   * in keeps one filter row for both, so the two tabs cannot drift apart in
   * spacing or behaviour while still showing only controls that mean something.
   */
  readonly scopeFilters?: ReadonlyArray<{ readonly id: ScopeFilter; readonly labelKey: MessageKey }>
}

/** Render the scope chips, the visible count and the status select. */
export function FilterRow({ scope, status, shown, tt, onScope, onStatus, scopeFilters }: FilterRowProps): ReactNode {
  const chips = scopeFilters ?? SCOPE_FILTERS
  return (
    <div className="dsm-filterRow">
      <div className="dsm-chipGroup" role="group" aria-label={tt('filter.scope')}>
        {chips.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className="dsm-chip"
            data-active={scope === entry.id ? 'true' : undefined}
            aria-pressed={scope === entry.id}
            onClick={() => onScope(entry.id)}
          >
            {tt(entry.labelKey)}
          </button>
        ))}
      </div>

      <span className="dsm-spacer" />
      <span className="dsm-countLabel">{tt('list.count', { count: shown })}</span>

      <select
        className="dsm-select"
        aria-label={tt('status.label')}
        title={tt('status.label')}
        value={status}
        onChange={(event) => onStatus(event.target.value as StatusFilter)}
      >
        {STATUS_FILTERS.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {tt(entry.labelKey)}
          </option>
        ))}
      </select>
    </div>
  )
}