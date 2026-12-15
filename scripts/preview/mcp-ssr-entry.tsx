/**
 * Render the MCP tab to a static page.
 *
 * Same idea as `ssr-entry.tsx`: the page is composed from the shipped components,
 * so the image cannot drift from what the plugin renders. The data-fetching panel
 * is skipped because it only fills in through effects, which do not run outside a
 * browser; everything below the top bar is real markup from the real components.
 *
 * Run through `scripts/preview/build-mcp-preview.mjs`, which writes
 * `.preview/mcp-manager.html`.
 */

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { FilterRow, SearchBox } from '../../src/client/components/filters.js'
import { McpGroupSection } from '../../src/client/components/mcp-group.js'
import { RestoreBanner } from '../../src/client/components/restore-banner.js'
import { TopNav } from '../../src/client/components/top-nav.js'
import { CSS } from '../../src/client/styles.js'
import { dictionaryFor, format } from '../../src/client/hooks.js'

const tt = (key, values) => format(key, values, dictionaryFor('zh'))
const noop = () => {}

/** A row with sensible defaults. */
function row(overrides) {
  return {
    name: 'demo',
    description: 'Demo MCP server',
    definition: { transport: 'stdio', command: 'npx', args: ['-y', 'demo-mcp'], env: [], cwd: '' },
    scope: 'global',
    workspaceRoot: null,
    globalEnabled: true,
    override: 'default',
    effectiveEnabled: true,
    runtime: { state: 'connected', toolCount: 4, lastError: null, tools: [] },
    reason: null,
    paused: false,
    ...overrides,
  }
}

const globalGroup = {
  scope: 'global',
  label: { zh: '全局 MCP', en: 'Global MCP' },
  servers: [
    row({
      name: 'codegraph',
      description: '本地代码图谱：符号、调用关系与影响面。',
      definition: { transport: 'stdio', command: 'npx', args: ['-y', 'codegraph-mcp'], env: [], cwd: '' },
      runtime: { state: 'connected', toolCount: 6, lastError: null, tools: [] },
    }),
    row({
      name: 'linear',
      description: 'Read and update Linear issues.',
      definition: {
        transport: 'streamable-http',
        url: 'https://mcp.linear.app/sse',
        headers: [],
        auth: 'none',
        toolLoading: 'on-demand',
      },
      runtime: { state: 'connected', toolCount: 12, lastError: null, tools: [] },
    }),
    row({
      name: 'legacy-search',
      description: '旧的内网搜索服务，已停用。',
      definition: { transport: 'stdio', command: 'node', args: ['legacy.js'], env: [], cwd: '' },
      globalEnabled: false,
      effectiveEnabled: false,
      runtime: { state: 'disabled', toolCount: 0, lastError: null, tools: [] },
    }),
    row({
      name: 'broken-server',
      description: '启动失败的示例：命令不存在。',
      definition: { transport: 'stdio', command: 'does-not-exist', args: [], env: [], cwd: '' },
      globalEnabled: false,
      effectiveEnabled: false,
      reason: 'failed',
      runtime: { state: 'failed', toolCount: 0, lastError: 'spawn does-not-exist ENOENT', tools: [] },
    }),
  ],
}

const workspaceGroup = {
  scope: 'workspace',
  label: { zh: '当前工作区 MCP', en: 'Workspace MCP' },
  servers: [
    row({
      name: 'repo-tools',
      description: '只在这个仓库里可见的本地工具集。',
      scope: 'workspace',
      workspaceRoot: 'C:/work/my-app',
      definition: { transport: 'stdio', command: './tools/mcp-server', args: ['--repo', '.'], env: [], cwd: '' },
      override: 'enabled',
      runtime: { state: 'connected', toolCount: 3, lastError: null, tools: [] },
    }),
    row({
      name: 'paused-one',
      description: '工作区旧配置待处理期间的示例。',
      scope: 'workspace',
      workspaceRoot: 'C:/work/my-app',
      definition: { transport: 'stdio', command: 'node', args: ['old.js'], env: [], cwd: '' },
      paused: true,
      effectiveEnabled: false,
    }),
  ],
}

const section = (group) =>
  renderToStaticMarkup(
    createElement(McpGroupSection, {
      group,
      collapsed: false,
      locale: 'zh-CN',
      tt,
      busyKey: null,
      rowErrors: {},
      onToggle: noop,
      onAdd: noop,
      onCommand: noop,
      onEdit: noop,
      onDuplicate: noop,
      onDelete: noop,
      onTest: noop,
      onReconnect: noop,
    }),
  )

const nav = renderToStaticMarkup(createElement(TopNav, { active: 'mcp', tt, onChange: noop }))
const search = renderToStaticMarkup(createElement(SearchBox, { value: '', tt, onChange: noop }))
const filters = renderToStaticMarkup(
  createElement(FilterRow, {
    scope: 'all',
    status: 'all',
    shown: 6,
    tt,
    onScope: noop,
    onStatus: noop,
    scopeFilters: [
      { id: 'all', labelKey: 'mcp.scope.all' },
      { id: 'global', labelKey: 'mcp.scope.global' },
      { id: 'workspace', labelKey: 'mcp.scope.workspace' },
    ],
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

const tokens = `
:root{
 --dsw-alias-bg-base:#ffffff; --dsw-alias-border-l1:#e7e7e9; --dsw-alias-border-l2:#d4d4d8; --dsw-alias-border-l3:#b8b8bf;
 --dsw-alias-label-primary:#18181b; --dsw-alias-label-secondary:#52525b; --dsw-alias-label-tertiary:#8b8b93;
 --dsw-alias-label-primary-foreground:#ffffff; --dsw-alias-interactive-bg-hover:#f4f4f5;
 --dsw-alias-state-success-primary:#0f9d58; --dsw-alias-state-warn-primary:#b45309;
 --dsw-alias-state-error-primary:#dc2626; --dsw-alias-button-primary-fill:#18181b;
 --dsw-alias-button-primary-hover:#27272a; --dsw-font-family:system-ui,-apple-system,'Segoe UI',sans-serif;
 --ds-font-family-code:ui-monospace,Consolas,monospace;
}
html,body{margin:0;height:100%;background:var(--dsw-alias-bg-base)}
`

const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>MCP manager</title>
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
      <div class="dsm-titleRow">
        <h2 class="dsm-title">MCP</h2>
        <span class="dsm-spacer"></span>
        <div class="dsm-actions">
          <button type="button" class="dsm-btn"><span>刷新</span></button>
          <button type="button" class="dsm-btn dsm-btnPrimary"><span>新建 MCP</span></button>
        </div>
      </div>
      <p class="dsm-stats">MCP 总数 6 · 已启用 4 · 已禁用 2</p>
      ${restoreBanner}
      ${search}
      ${filters}
      <div class="dsm-list">
        ${section(globalGroup)}
        ${section(workspaceGroup)}
      </div>
    </div></div>
  </div>
</div>
</body></html>`

process.stdout.write(html)
