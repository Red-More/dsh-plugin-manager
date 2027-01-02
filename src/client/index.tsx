/**
 * Browser entry point.
 *
 * Registers two seats in the shell: a sidebar row that opens the panel, and the
 * center-column page it shows. Every optional service is guarded, so a shell
 * missing one degrades to "that seat is absent" rather than a crashed slot entry.
 *
 * @module dsh-plugin-manager/client
 */

import type { ReactNode } from 'react'
import { createApi } from './api.js'
import { SidebarIcon } from './components/icons.js'
import { dictionaryFor, format, type Translate } from './hooks.js'
import { SkillManagerPage } from './page.js'
import { ModuleSettingsPage } from './components/module-settings.js'
import { McpSyncController } from './mcp-controller.js'
import { bindMcpRemotes, type McpRemoteScope } from './mcp-remotes.js'
import { requestPanelTab } from './panel-nav.js'
import { createRulesApi } from './rules-api.js'
import { registerRuleMentionSource } from './rules-mention.js'

/** Stable id shared by the sidebar row and the main-slot page. */
const PANEL_ID = 'skill-manager'
/** Row order among the shell's global panel rows. */
const PANEL_ORDER = 40
/** The id of our page in the system settings navigation. */
const SETTINGS_SECTION_ID = 'dsh-plugin-manager-modules'
/** The locale namespace this plugin owns. */
const NS = 'dsh-plugin-manager'

/** The slice of the layout service the panel uses. */
interface LayoutFace {
  selectPanel(panelId: string | null): void
}

/** A slot registration option bag. */
type SlotOptions = Record<string, unknown>

/** The slice of the client context used here. */
interface ClientContext {
  slots: {
    inject(ownerKey: string, callback: () => () => void): () => void
    register(options: Record<string, unknown>, component: (props: never) => ReactNode): () => void
  }
  locale: {
    register(namespace: string, dictionaries: Record<string, unknown>): () => void
    current?: string
  }
  get?(name: string): unknown
  effect?(body: () => () => void, label?: string): () => void
  /**
   * Run a callback once the named services exist. Optional so a minimal shell
   * (or a test) without Cordis can still apply the plugin.
   */
  inject?(deps: readonly string[], callback: (scope: McpRemoteScope) => void): unknown
}

/** Services requested before activation. */
export const inject = ['slots', 'locale', 'layout', 'remote'] as const

/** The active locale, tolerant of a missing locale service. */
function activeLocale(ctx: ClientContext): string {
  try {
    const current = ctx.locale.current
    if (typeof current === 'string' && current !== '') return current
  } catch {
    // Fall through to the document language.
  }
  if (typeof document !== 'undefined' && typeof document.documentElement.lang === 'string') {
    return document.documentElement.lang
  }
  return 'en'
}

/** Access the layout face when the shell provides one. */
function layoutFace(ctx: ClientContext): LayoutFace | undefined {
  try {
    const face = ctx.get?.('layout') as LayoutFace | undefined
    if (face !== undefined && typeof face.selectPanel === 'function') return face
  } catch {
    // A shell without the layout service simply cannot select panels.
  }
  return undefined
}

/** Run an effect body, tolerating a context without `effect`. */
function safeEffect(ctx: ClientContext, body: () => () => void, label: string): void {
  if (typeof ctx.effect === 'function') {
    ctx.effect(body, label)
    return
  }
  try {
    body()
  } catch {
    // Registration failures must not blank the slot.
  }
}

/** Mount the plugin. */
export function apply(ctx: ClientContext): void {
  const api = createApi()
  const mcpController = new McpSyncController()
  // The official Remotes own the server rows; this plugin's own routes own the
  // `mcp:<serverName>` workspace layer the controller reads beside them.
  mcpController.attachOverrides({
    list: (workspace) => api.mcpOverrides(workspace),
    set: (name, override, workspace) => api.mcpSetOverride(name, override, workspace),
    setGlobal: (name, enabled) => api.mcpSetGlobal(name, enabled),
    prune: (keep) => api.mcpPruneOverrides(keep),
  })
  const rulesApi = createRulesApi()

  safeEffect(
    ctx,
    () => {
      try {
        return ctx.locale.register(NS, {
          zh: { meta: { title: 'DSH 插件管理器' } },
          en: { meta: { title: 'DSH plugin manager' } },
        })
      } catch {
        return () => undefined
      }
    },
    'skill-manager: dictionaries',
  )

  // These are plain functions, not hooks: `apply` runs outside React's render
  // pass, so calling useCallback here would break the hook order (#321).
  const openPanel = (): void => {
    layoutFace(ctx)?.selectPanel(PANEL_ID)
  }

  /** The sidebar mark; the shell owns the row button around it. */
  const SidebarRow = ({ size }: { size: number }): ReactNode => (
    <span data-dsh-panel-entry={PANEL_ID} role="presentation">
      <SidebarIcon size={size} />
    </span>
  )

  /** The center-column page. */
  const Page = (): ReactNode => {
    const locale = activeLocale(ctx)
    return <SkillManagerPage api={api} locale={locale} mcpController={mcpController} />
  }

  /** Owner props the settings shell supplies to each `settings.section` entry. */
  interface SettingsSectionProps {
    /** Leave the settings surface: close the dialog, or return to the Plugins view. */
    readonly close?: () => void
  }

  /** The system-settings page: module switches plus inline management lists. */
  const SettingsPage = (props: SettingsSectionProps): ReactNode => {
    const locale = activeLocale(ctx)
    const dictionary = dictionaryFor(locale)
    const tt: Translate = (key, values) => format(key, values, dictionary)
    return (
      <ModuleSettingsPage
        api={api}
        mcpController={mcpController}
        rulesApi={rulesApi}
        tt={tt}
        onOpenPanel={(tab) => {
          requestPanelTab(tab)
          openPanel()
          // Leave the settings surface so the selected panel is visible; a shell
          // that supplies no `close` still switches the panel behind it.
          props.close?.()
        }}
      />
    )
  }

  safeEffect(
    ctx,
    () => {
      const disposers: Array<() => void> = []

      // The `@rule` mention source. It is registered defensively: a shell
      // without the input-trigger service simply has no mention menu, and that
      // must never take the rest of the plugin's seats down with it.
      try {
        const dispose = registerRuleMentionSource(ctx, rulesApi)
        if (typeof dispose === 'function') disposers.push(dispose)
      } catch {
        // A missing or rejecting service costs the mention menu, nothing else.
      }

      try {
        disposers.push(
          ctx.slots.inject('sidebar.panellist', () =>
            ctx.slots.register(
              {
                name: 'sidebar.panellist',
                id: PANEL_ID,
                order: PANEL_ORDER,
                label: () => format('entry.label', undefined, dictionaryFor(activeLocale(ctx))),
                onClick: openPanel,
              },
              SidebarRow as (props: never) => ReactNode,
            ),
          ),
        )
      } catch {
        // A shell without the sidebar seat leaves the row absent.
      }

      try {
        disposers.push(
          ctx.slots.inject('main', () =>
            ctx.slots.register({ name: 'main', key: PANEL_ID }, Page as (props: never) => ReactNode),
          ),
        )
      } catch {
        // A shell without the main seat leaves the page absent.
      }

      // The independent module-management page in the system settings. The slot
      // is guarded the same way as the sidebar/main seats: a shell without a
      // settings section simply does not show the page.
      try {
        disposers.push(
          ctx.slots.inject('settings.section', () =>
            ctx.slots.register(
              {
                name: 'settings.section',
                id: SETTINGS_SECTION_ID,
                order: 60,
                label: () => format('modules.title', undefined, dictionaryFor(activeLocale(ctx))),
              } satisfies SlotOptions,
              SettingsPage as (props: never) => ReactNode,
            ),
          ),
        )
      } catch {
        // A shell without a settings section leaves the page absent.
      }

      return () => {
        for (const dispose of disposers.splice(0)) dispose()
      }
    },
    'skill-manager: ui mounts',
  )

  // The official Connectors page and the official MCP manager expose their
  // namespaces as `remote:connectors` and `remote:mcpManager` services (DSH
  // 0.4). Wait for both before attaching, so our MCP tab degrades to an
  // "unavailable" notice when the official Connectors plugin is missing.
  safeEffect(
    ctx,
    () => bindMcpRemotes(ctx, mcpController),
    'skill-manager: MCP remotes',
  )
}

export default { inject, apply }
