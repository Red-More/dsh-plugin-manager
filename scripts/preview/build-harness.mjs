/**
 * Bundle the browser harness into one HTML file for a visual check.
 *
 * The plugin's page is a live component tree, so a server render can only prove
 * its structure. This entry bundles the real page with React included and a
 * stubbed `fetch`, producing a page a headless browser can drive through the
 * actual interaction: load, click a card, read the body, switch tabs.
 *
 * The output is a development artifact: it lives under `.preview/`, and nothing
 * it contains ships in `client.js`.
 */

import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const outDir = path.join(root, '.preview')
const bundlePath = path.join(outDir, 'harness.js')

fs.mkdirSync(outDir, { recursive: true })

// Read the stylesheet out of its source rather than importing it: this script
// runs on plain Node, which cannot load a `.ts` module, and the stylesheet is a
// single template literal with no interpolation.
const stylesSource = fs.readFileSync(path.join(root, 'src/client/styles.ts'), 'utf8')
const open = stylesSource.indexOf('export const CSS = `')
const close = stylesSource.lastIndexOf('`')
if (open === -1 || close <= open) throw new Error('could not read the stylesheet out of styles.ts')
const CSS = stylesSource.slice(open + 'export const CSS = `'.length, close)

// React is bundled here on purpose: this page has no host module table to read
// it from, unlike `client.js`, which keeps it external for exactly that reason.
await build({
  entryPoints: [path.join(here, 'harness-entry.tsx')],
  outfile: bundlePath,
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  logLevel: 'warning',
  define: { 'process.env.NODE_ENV': '"development"' },
})

const tokens = `
:root{
 --dsw-alias-bg-base:#ffffff; --dsw-alias-bg-layer-1:#ffffff; --dsw-alias-border-l1:#e7e7e9; --dsw-alias-border-l2:#d4d4d8; --dsw-alias-border-l3:#b8b8bf; --dsw-alias-border-l4:rgba(0,0,0,.16);
 --dsw-alias-label-primary:#18181b; --dsw-alias-label-secondary:#52525b; --dsw-alias-label-tertiary:#8b8b93;
 --dsw-alias-label-primary-foreground:#ffffff; --dsw-alias-label-on-color:#ffffff; --dsw-alias-interactive-bg-hover:#f4f4f5;
 --dsw-alias-state-business-primary:#4176e6; --dsw-alias-state-warn-primary:#b45309;
 --dsw-alias-state-error-primary:#dc2626; --dsw-alias-button-primary-fill:#18181b;
 --dsw-alias-button-primary-hover:#27272a; --dsw-font-family:system-ui,-apple-system,'Segoe UI',sans-serif;
 --ds-font-family-code:ui-monospace,Consolas,monospace; --dsw-alias-bg-mask-1:rgba(0,0,0,.24);
 --dsw-static-neutral-0:#fff; --dsw-static-neutral-1000:#000;
}
html,body{margin:0;height:100%;background:var(--dsw-alias-bg-base)}
/* Stands in for the shell's global header, so the check can prove the preview
   never covers it. */
.shellHead{flex:none;height:44px;display:flex;align-items:center;gap:10px;padding:0 16px;border-bottom:1px solid var(--dsw-alias-border-l1);font:600 13px var(--dsw-font-family)}
.shellBody{flex:1;min-height:0;display:flex}
`

const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>Agent config harness</title>
<style>${tokens}${CSS}</style></head>
<body>
<div style="height:100vh;display:flex;flex-direction:column">
  <div class="shellHead">DeepSeek Harness · 全局头部</div>
  <div class="shellBody"><div id="root" style="flex:1;min-width:0;min-height:0"></div></div>
</div>
<script src="./harness.js"></script>
</body></html>`

fs.writeFileSync(path.join(outDir, 'harness.html'), html, 'utf8')
console.log('harness written to .preview/harness.html')
