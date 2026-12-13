import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const outfile = path.join(root, 'dist-test/preview-ssr.mjs')

await build({
  entryPoints: [path.join(here, 'ssr-entry.tsx')],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  external: ['node:*', 'react', 'react-dom', 'react/jsx-runtime', 'react-dom/server'],
  jsx: 'automatic',
  logLevel: 'warning',
})

const html = execFileSync(process.execPath, [outfile], { encoding: 'utf8' })
const outDir = path.join(root, '.preview')
fs.mkdirSync(outDir, { recursive: true })
const target = path.join(outDir, 'skill-manager.html')
fs.writeFileSync(target, html, 'utf8')
console.log('preview rendered from the real components:', html.length, 'bytes')