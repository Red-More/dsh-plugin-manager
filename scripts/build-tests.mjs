/**
 * Build the unit- and render-test bundles.
 *
 * The tests import the TypeScript sources, which Node cannot execute directly.
 * This bundles each suite into plain ESM first, then `node --test` runs them.
 */

import { build } from 'esbuild'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const suites = [
  'unit.test.mjs',
  'render.test.mjs',
  'markdown.test.mjs',
  'detail.test.mjs',
  'mcp.unit.test.mjs',
  'mcp.render.test.mjs',
  'mcp.e2e.test.mjs',
  'mcp.runtime.test.mjs',
  'agent.test.mjs',
  'rules.test.mjs',
  'rules.client.test.mjs',
]

for (const suite of suites) {
  const outfile = path.join(root, 'dist-test', suite.replace(/\.mjs$/, '.mjs'))
  await build({
    entryPoints: [path.join(root, 'tests', suite)],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    // React stays external so the test uses the installed single copy. The test
    // renderer must be external too: bundling it would make its own `require`
    // resolve react through esbuild's helper instead of the shared copy.
    external: ['node:*', 'react', 'react-dom', 'react/jsx-runtime', 'react-dom/server', 'react-test-renderer'],
    jsx: 'automatic',
    logLevel: 'warning',
  })
  console.log(`built dist-test/${path.basename(outfile)}`)
}
