/**
 * The four top entries, rendered as one segmented control.
 *
 * They are peers that switch in place rather than separate blocks, and the
 * selected segment is the sunk one. Only `skills` has content; the others say so
 * plainly when opened instead of silently doing nothing.
 *
 * @module dsh-plugin-manager/client/components/top-nav
 */

import type { ReactNode } from 'react'
import type { TopTab } from '../../shared/types.js'
import type { MessageKey } from '../i18n.js'
import type { Translate } from '../hooks.js'

/** The entries, in display order. */
export const TOP_TABS: ReadonlyArray<{ readonly id: TopTab; readonly labelKey: MessageKey }> = [
  { id: 'extensions', labelKey: 'tab.extensions' },
  { id: 'mcp', labelKey: 'tab.mcp' },
  { id: 'skills', labelKey: 'tab.skills' },
  { id: 'agents', labelKey: 'tab.agents' },
  { id: 'rules', labelKey: 'tab.rules' },
]

/** Props for the segmented control. */
export interface TopNavProps {
  readonly active: TopTab
  readonly tt: Translate
  readonly onChange: (tab: TopTab) => void
  /** Tabs whose module is switched off in settings; they stay visible but cannot be opened. */
  readonly disabled?: readonly TopTab[] | undefined
}

/** Render the segmented control. */
export function TopNav({ active, tt, onChange, disabled }: TopNavProps): ReactNode {
  return (
    <div className="dsm-segments" role="tablist" aria-label={tt('tab.skills')}>
      {TOP_TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          className="dsm-segItem"
          data-active={active === tab.id ? 'true' : undefined}
          aria-selected={active === tab.id}
          tabIndex={active === tab.id ? 0 : -1}
          disabled={disabled?.includes(tab.id) === true}
          title={disabled?.includes(tab.id) === true ? tt('tab.disabledHint') : undefined}
          onClick={() => onChange(tab.id)}
        >
          {tt(tab.labelKey)}
        </button>
      ))}
    </div>
  )
}

/** Props for the explanatory state of a tab with no content yet. */
export interface TabPlaceholderProps {
  readonly tab: Exclude<TopTab, 'skills' | 'rules'>
  readonly tt: Translate
}

/** Render the explanatory state for a tab with no content yet. */
export function TabPlaceholder({ tab, tt }: TabPlaceholderProps): ReactNode {
  const titleKey: MessageKey =
    tab === 'extensions'
      ? 'tab.empty.extensions'
      : tab === 'mcp'
        ? 'tab.empty.mcp'
        : 'tab.empty.agents'
  return (
    <div className="dsm-empty dsm-emptyPanel">
      <span className="dsm-emptyTitle">{tt(titleKey)}</span>
      <span className="dsm-emptyHint">{tt('tab.emptyHint')}</span>
    </div>
  )
}
