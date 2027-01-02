/**
 * Render the official-sync MCP tab to a static page.
 *
 * Same idea as `ssr-entry.tsx`: the markup comes from the shipped components.
 * The controller is a tiny stub with a ready snapshot because the real one
 * follows the official Remote streams inside the browser; the panel's server
 * render only reads the snapshot. Run through
 * `scripts/preview/build-mcp-preview.mjs`, which writes
 * `.preview/mcp-manager.html`.
 */

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { TopNav } from '../../src/client/components/top-nav.js'
import { McpPanel } from '../../src/client/mcp-panel.js'
import { EMPTY_MCP_SYNC_STATE } from '../../src/client/mcp-controller.js'
import { CSS } from '../../src/client/styles.js'
import { dictionaryFor, format } from '../../src/client/hooks.js'

const tt = (key, values) => format(key, values, dictionaryFor('zh'))
const noop = () => {}

const servers = [
  {
    id: 'mcp-server-codegraph',
    name: 'codegraph',
    state: 'on',
    inherited: false,
    raw: {
      serverName: 'codegraph',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', 'codegraph-mcp'],
      env: { API_KEY: '${credential:MCP_CODEGRAPH_ENV_API_KEY}' },
    },
  },
  {
    id: 'mcp-server-linear',
    name: 'linear',
    state: 'on',
    inherited: false,
    raw: {
      serverName: 'linear',
      transport: 'streamable-http',
      url: 'https://mcp.linear.app/mcp',
      headers: { Authorization: 'Bearer ${credential:MCP_LINEAR_TOKEN}' },
    },
  },
  {
    id: 'mcp-server-legacy-search',
    name: 'legacy-search',
    state: 'off',
    inherited: false,
    raw: {
      serverName: 'legacy-search',
      transport: 'stdio',
      command: 'node',
      args: ['legacy.js'],
    },
  },
  {
    id: 'mcp-server-broken',
    name: 'broken-server',
    state: 'failed',
    error: 'spawn does-not-exist ENOENT',
    inherited: false,
    raw: { serverName: 'broken-server', transport: 'stdio', command: 'does-not-exist' },
  },
  {
    id: 'mcp-server-inherited',
    name: 'bundle-provided',
    state: 'on',
    inherited: true,
    raw: {
      serverName: 'bundle-provided',
      transport: 'streamable-http',
      url: 'https://mcp.example.com/mcp',
      toolLoading: 'on-demand',
    },
  },
]

const runtime = [
  { name: 'codegraph', configured: true, status: { state: 'connected', toolCount: 6, connectedAt: 1 } },
  { name: 'linear', configured: true, status: { state: 'reconnecting', attempt: 2, maxAttempts: 10, nextRetryAtMs: 2, lastError: 'connect timed out' } },
  { name: 'legacy-search', configured: false, status: { state: 'disabled' } },
  { name: 'broken-server', configured: true, status: { state: 'failed', reason: 'gave-up', lastError: 'spawn does-not-exist ENOENT' } },
  { name: 'bundle-provided', configured: true, status: { state: 'connected', toolCount: 2, connectedAt: 1 } },
]

const snapshot = {
  ...EMPTY_MCP_SYNC_STATE,
  status: 'ready',
  connectorsAttached: true,
  managerAttached: true,
  runtimeStatus: 'ready',
  revision: 'preview-revision',
  servers,
  runtime,
}

const controller = {
  subscribe: () => noop,
  getSnapshot: () => snapshot,
  ensure: noop,
  refresh: noop,
  retry: noop,
  dismissFailure: noop,
}

const nav = renderToStaticMarkup(createElement(TopNav, { active: 'mcp', tt, onChange: noop }))
const panel = renderToStaticMarkup(createElement(McpPanel, { controller, tt }))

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
</body></html>`

process.stdout.write(html)
