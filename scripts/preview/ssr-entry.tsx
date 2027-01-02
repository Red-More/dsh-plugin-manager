/**
 * Render the real components to a static page for local visual checks only.
 *
 * The page is composed from the shipped presentational components -- the header,
 * the segmented control, the search box, the filter row and the card grid -- so
 * the image cannot drift from what the plugin renders. The data-fetching panel
 * itself is skipped because it only fills in through effects, which do not run
 * outside a browser.
 */

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { FilterRow, SearchBox } from '../../src/client/components/filters.js'
import { PanelHeader } from '../../src/client/components/header.js'
import { RestoreBanner } from '../../src/client/components/restore-banner.js'
import { SkillGroupSection } from '../../src/client/components/skill-group.js'
import { TopNav } from '../../src/client/components/top-nav.js'
import { CSS } from '../../src/client/styles.js'
import { dictionaryFor, format } from '../../src/client/hooks.js'

const tt = (key, values) => format(key, values, dictionaryFor('zh'))
const noop = () => {}

/** A row with sensible defaults. */
function row(overrides) {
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

/** Mark a plugin-backed row: no file, so per-workspace enable is unavailable. */
function providerRow(overrides) {
  return row({
    hasFile: false,
    path: null,
    dir: null,
    provider: 'skill-*',
    fileWritable: false,
    overrideWritable: false,
    reason: 'providerBacked',
    ...overrides,
  })
}

const workspaceGroup = {
  source: 'workspace-dsh',
  category: 'workspace',
  rank: 100,
  root: '.dsh/skills',
  label: { zh: '当前工作区 .dsh/skills', en: 'Workspace' },
  skills: [
    row({
      name: 'release-notes',
      description: 'Draft release notes from the commits since the last tag.',
      source: 'workspace-dsh',
      category: 'workspace',
    }),
    providerRow({
      name: 'diagnose-windows-sandbox-acl',
      description: 'Use on Windows for unexpected DSH sandbox access denials.',
      source: 'builtin',
      category: 'builtin',
      globalModelInvocable: true,
      override: 'disabled',
      effectiveEnabled: false,
    }),
    row({
      name: 'legacy-skill',
      description: 'Deleted from disk; only its workspace override record remains.',
      source: 'workspace-dsh',
      category: 'workspace',
      override: 'enabled',
      effectiveEnabled: false,
      orphaned: true,
      reason: 'noFile',
    }),
  ],
}

const globalGroup = {
  source: 'global-dsh',
  category: 'global',
  rank: 400,
  root: '~/.dsh/skills',
  label: { zh: '全局 ~/.dsh/skills', en: 'Global' },
  skills: [
    row({ name: 'vercel-react-best-practices', description: 'React and Next.js performance guidelines from Vercel Engineering.' }),
    row({ name: 'git-commit', description: 'Execute git commit with conventional commit message analysis.' }),
    row({ name: 'office', description: 'Create, read, edit and validate Word, PowerPoint and Excel files.' }),
    row({ name: 'dsh-doc', description: 'Facts about DeepSeek Harness itself.', shadowedBy: 'workspace-dsh' }),
  ],
}

const section = (group) =>
  renderToStaticMarkup(
    createElement(SkillGroupSection, {
      group,
      collapsed: false,
      locale: 'zh-CN',
      tt,
      busyKey: null,
      rowErrors: {},
      onToggle: noop,
      onCommand: noop,
      onEdit: noop,
      onDuplicate: noop,
      onDelete: noop,
    }),
  )

const header = renderToStaticMarkup(
  createElement(PanelHeader, {
    stats: { total: 22, enabled: 9, disabled: 13 },
    loading: false,
    tt,
    onRefresh: noop,
    onOpenSettings: noop,
    onUpload: noop,
  }),
)

const restoreBanner = renderToStaticMarkup(
  createElement(RestoreBanner, {
    info: { root: '/work/app', title: 'my-app', retiredAt: 1, expiresAt: 2, remainingDays: 5, prompted: false },
    busy: false,
    tt,
    onDecide: noop,
  }),
)

const nav = renderToStaticMarkup(createElement(TopNav, { active: 'skills', tt, onChange: noop }))
const search = renderToStaticMarkup(createElement(SearchBox, { value: '', tt, onChange: noop }))
const filters = renderToStaticMarkup(
  createElement(FilterRow, {
    scope: 'all',
    status: 'all',
    shown: 6,
    tt,
    onScope: noop,
    onStatus: noop,
  }),
)

const tokens = `
:root{
 --dsw-alias-bg-base:#ffffff; --dsw-alias-bg-layer-1:#ffffff; --dsw-alias-border-l1:#e7e7e9; --dsw-alias-border-l2:#d4d4d8; --dsw-alias-border-l3:#b8b8bf; --dsw-alias-border-l4:rgba(0,0,0,.16);
 --dsw-alias-label-primary:#18181b; --dsw-alias-label-secondary:#52525b; --dsw-alias-label-tertiary:#8b8b93;
 --dsw-alias-label-primary-foreground:#ffffff; --dsw-alias-label-on-color:#ffffff; --dsw-alias-interactive-bg-hover:#f4f4f5;
 --dsw-alias-state-business-primary:#4176e6; --dsw-alias-state-warn-primary:#b45309;
 --dsw-alias-state-error-primary:#dc2626; --dsw-alias-button-primary-fill:#18181b;
 --dsw-alias-button-primary-hover:#27272a; --dsw-font-family:system-ui,-apple-system,'Segoe UI',sans-serif;
 --ds-font-family-code:ui-monospace,Consolas,monospace;
 --dsw-static-neutral-0:#fff; --dsw-static-neutral-1000:#000;
}
html,body{margin:0;height:100%;background:var(--dsw-alias-bg-base)}
`

const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>DSH plugin manager</title>
<style>${tokens}${CSS}</style></head>
<body>
<div class="dsm-view" style="height:100vh">
  <div class="dsm-root">
    <div class="dsm-topbar">
      ${nav}
      <span class="dsm-spacer"></span>
      <select class="dsm-select"><option>my-app</option><option>website</option></select>
    </div>
  <div class="dsm-body"><div class="dsm-main">
      ${header}
      ${restoreBanner}
      ${search}
      ${filters}
      <div class="dsm-list">
        ${section(workspaceGroup)}
        ${section(globalGroup)}
      </div>
    </div></div>
  </div>
</div>
</body></html>`

process.stdout.write(html)
