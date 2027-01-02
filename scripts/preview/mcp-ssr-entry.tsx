/**
 * Render the self-owned MCP tab to a static page.
 *
 * Same idea as `ssr-entry.tsx`: the markup comes from the shipped components.
 * A pre-rendered payload is supplied because the live panel loads its catalog
 * from the plugin's own `/mcp/*` routes in a browser effect. Run through
 * `scripts/preview/build-mcp-preview.mjs`, which writes
 * `.preview/mcp-manager.html`.
 */

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { TopNav } from '../../src/client/components/top-nav.js'
import { McpPanel } from '../../src/client/mcp-panel.js'
import { CSS } from '../../src/client/styles.js'
import { dictionaryFor, format } from '../../src/client/hooks.js'

const tt = (key, values) => format(key, values, dictionaryFor('zh'))
const noop = () => {}

const makeRow = (name, description, definition, extra = {}) => ({
  name,
  description,
  definition,
  source: 'repo',
  scope: 'global',
  workspaceRoot: null,
  globalEnabled: true,
  workspaceEnabled: false,
  override: 'default',
  effectiveEnabled: true,
  runtime: { state: 'connected', toolCount: 3, lastError: null, tools: [] },
  reason: null,
  ...extra,
})

const payload = {
  available: true,
  workspace: '/work/app',
  workspaces: [],
  stats: { total: 3, enabled: 2, disabled: 1 },
  groups: [
    {
      scope: 'global',
      label: { zh: '自有仓库', en: 'Repository' },
      servers: [
        makeRow('codegraph', 'Code graph index', {
          transport: 'stdio', command: 'npx', args: ['-y', 'codegraph-mcp'], env: [], cwd: '',
        }),
        makeRow('linear', 'Issue tracker', {
          transport: 'streamable-http', url: 'https://mcp.linear.app/mcp', headers: [], auth: 'token', tokenRef: 'LINEAR_TOKEN',
        }, { runtime: { state: 'reconnecting', toolCount: 0, lastError: 'connect timed out', tools: [] } }),
      ],
    },
    {
      scope: 'workspace',
      label: { zh: '仅当前工作区', en: 'This workspace only' },
      servers: [
        makeRow('local-fixture', 'Only in this workspace', {
          transport: 'stdio', command: 'node', args: ['fixture.js'], env: [], cwd: '',
        }, {
          source: 'workspace', scope: 'workspace', workspaceRoot: '/work/app',
          globalEnabled: false, workspaceEnabled: true, override: 'enabled', effectiveEnabled: true,
          runtime: { state: 'disabled', toolCount: 0, lastError: null, tools: [] },
        }),
      ],
    },
  ],
  warnings: [],
  globalEnabled: true,
  workspaceEnabled: true,
  profile: {
    repoFile: '/home/u/.dsh/dsh-plugin-manager/mcp-repo.json',
    globalFile: '/home/u/.dsh/dsh-plugin-manager/mcp.json',
    globalFileExists: true,
    workspaceFile: '/work/app/.agent/mcp.json',
    workspaceFileExists: true,
    workspaceEntryCount: 1,
  },
}

const nav = renderToStaticMarkup(createElement(TopNav, { active: 'mcp', tt, onChange: noop }))
const panel = renderToStaticMarkup(createElement(McpPanel, {
  tt,
  locale: 'zh',
  workspace: '/work/app',
  initialPayload: payload,
}))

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
<html lang="zh-CN"><head><meta charset="utf-8"><title>MCP manager</title>
<style>${tokens}${CSS}</style></head>
<body>
<div class="dsm-view" style="height:100vh">
  <div class="dsm-root">
    <div class="dsm-topbar">
      ${nav}
      <span class="dsm-spacer"></span>
    </div>
    <div class="dsm-body"><div class="dsm-main">${panel}</div></div>
  </div>
</div>
</body></html>
`

process.stdout.write(html)
