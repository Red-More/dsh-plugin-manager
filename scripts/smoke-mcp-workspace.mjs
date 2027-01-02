#!/usr/bin/env node
/**
 * 临时 profile 烟测：在隔离的 DSH_HOME 中安装当前 worktree 的插件，确认
 * 官方 profile 组合能解析出本插件与 MCP 相关行。不会读写用户的真实 profile。
 *
 * 用法：
 *   node scripts/smoke-mcp-workspace.mjs            # 安装并检查 --dump-config
 *   node scripts/smoke-mcp-workspace.mjs --keep     # 保留临时 DSH_HOME 供排查
 *   node scripts/smoke-mcp-workspace.mjs --live     # 额外尝试一次 headless 模型会话（需要模型中转站凭据）
 *
 * DSH CLI 查找顺序：环境变量 DSH_CLI → Windows 默认安装路径 → PATH 中的 dsh。
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const packageRoot = resolve(here, '..')
const args = new Set(process.argv.slice(2))

if (args.has('--help') || args.has('-h')) {
  process.stdout.write(readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0].replace(/^#!.*\n\/\*\*?/, '').replace(/^ \* ?/gm, ''))
  process.exit(0)
}

function findDsh() {
  if (process.env.DSH_CLI) return process.env.DSH_CLI
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA
    if (local) {
      const candidates = [
        join(local, 'Programs', 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'),
        join(local, 'Programs', 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.exe'),
      ]
      for (const candidate of candidates) if (existsSync(candidate)) return candidate
    }
    return 'dsh.cmd'
  }
  return 'dsh'
}

const dsh = findDsh()
const pkg = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'))
if (pkg.name !== 'dsh-agent-plugin-manager') {
  console.error(`smoke: unexpected package at ${packageRoot}: ${pkg.name}`)
  process.exit(1)
}
if (!existsSync(join(packageRoot, 'dist', 'host', 'index.js'))) {
  console.error('smoke: dist/host/index.js is missing; run `npm run build` first')
  process.exit(1)
}

function winQuote(value) {
  if (/^[A-Za-z0-9_./:=+-]+$/.test(value)) return value
  return `"${value.replace(/"/g, '\\"')}"`
}

function run(label, cliArgs, options = {}) {
  const env = { ...process.env, DSH_HOME: home, NO_COLOR: '1', ...(options.env ?? {}) }
  let result
  if (process.platform === 'win32') {
    const commandLine = `""${dsh}" ${cliArgs.map(winQuote).join(' ')}"`
    result = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', commandLine], {
      encoding: 'utf8',
      env,
      timeout: options.timeoutMs ?? 180_000,
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true,
      windowsVerbatimArguments: true,
    })
  } else {
    result = spawnSync(dsh, cliArgs, {
      encoding: 'utf8',
      env,
      timeout: options.timeoutMs ?? 180_000,
      maxBuffer: 32 * 1024 * 1024,
    })
  }
  if (result.error) {
    fail(`smoke: ${label} could not start: ${result.error.message}`)
  }
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`
  if (result.status !== 0) {
    fail(`smoke: ${label} failed with exit code ${result.status}\n${output.slice(-4000)}`)
  }
  return output
}

const home = mkdtempSync(join(tmpdir(), 'dsh-mcp-smoke-'))
let keep = args.has('--keep')
const summary = []

function fail(message) {
  console.error(message)
  if (!keep) {
    try {
      rmSync(home, { recursive: true, force: true })
    } catch {
      // The temporary directory is already best-effort cleanup.
    }
  } else {
    console.error(`smoke: kept temporary DSH_HOME at ${home}`)
  }
  process.exit(1)
}

try {
  console.log(`smoke: CLI      ${dsh}`)
  console.log(`smoke: package  ${pkg.name}@${pkg.version}`)
  console.log(`smoke: DSH_HOME ${home}`)

  // 1. 从默认 web 模板生成一次性 profile（只写临时 DSH_HOME）。
  const initial = run('create profile', ['--profile', 'smoke', '--from-default-profile', 'web', '--dump-config'])
  if (!initial.includes('@deepseek-ai/dsh-base')) {
    fail('smoke: generated profile does not include @deepseek-ai/dsh-base')
  }
  summary.push('profile created from default web template')

  // 2. 把当前 worktree 作为本地插件安装进临时 profile。
  run('install local plugin', ['plugin', '--profile', 'smoke', 'add', packageRoot], { timeoutMs: 300_000 })
  const profileJson = JSON.parse(readFileSync(join(home, 'profiles', 'smoke', 'package.json'), 'utf8'))
  if (!profileJson.dependencies?.[pkg.name]) {
    fail(`smoke: profile package.json does not depend on ${pkg.name}`)
  }
  if (!profileJson.dsh?.profile?.bundles?.includes(pkg.name)) {
    fail(`smoke: profile bundles do not include ${pkg.name}`)
  }
  summary.push('plugin linked into temporary profile')

  // 3. 组合后的配置必须包含本插件与 MCP 相关行。
  const composed = run('dump composed config', ['--profile', 'smoke', '--dump-config'])
  const required = [pkg.name, 'skill-manager', 'mcp-manager', 'mcp-resources']
  const missing = required.filter((needle) => !composed.includes(needle))
  if (missing.length > 0) {
    fail(`smoke: composed config is missing: ${missing.join(', ')}`)
  }
  summary.push(`composed config includes ${required.join(', ')}`)

  // 4. 可选：真实模型会话（需要可用的模型凭据；隔离的 DSH_HOME 默认没有）。
  if (args.has('--live')) {
    const live = run('headless live session', ['--profile', 'smoke', 'headless', 'Reply with OK.'], { timeoutMs: 240_000 })
    if (!live.trim()) {
      fail('smoke: live session produced no output')
    }
    summary.push('live headless session returned output')
  } else {
    summary.push('live session skipped (pass --live to run it; needs model credentials)')
  }

  console.log('smoke: PASS')
  for (const line of summary) console.log(`  - ${line}`)
} finally {
  if (keep) {
    console.log(`smoke: kept temporary DSH_HOME at ${home}`)
  } else {
    try {
      rmSync(home, { recursive: true, force: true })
    } catch (error) {
      console.error(`smoke: could not remove ${home}: ${error.message}`)
    }
  }
}
