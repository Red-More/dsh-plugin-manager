/**
 * Built-in skill roots that come from the harness composition rather than from
 * this plugin row's own configuration.
 *
 * Two harness mechanisms contribute skills that are not top-level providers:
 * - an agent preset mounts its own `@deepseek-ai/dsh-skill-filesystem` in a
 *   scoped tree, with the preset's bundled `skills` directory passed through
 *   `customSkillDirs` (the registry's preset layer is not visible to an
 *   unscoped `ctx.skills.snapshot()`);
 * - the filesystem provider's bundled root comes from `bundledSkillDir` or
 *   `DSH_BUNDLED_SKILL_DIR`.
 *
 * The host loader exposes preset child rows only when the preset entry carries
 * its plugin list; the bundled package directory is used as a fallback so the
 * panel still finds preset skills when the loader has already folded the
 * expression away.
 *
 * @module dsh-plugin-manager/host/scan/builtin-roots
 */

import { statSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { LoaderEntryLike } from '../cordis.js'

const SKILL_FILESYSTEM_PLUGIN = '@deepseek-ai/dsh-skill-filesystem'
const AGENT_PRESET_PLUGIN = '@deepseek-ai/dsh-agent-preset'

type ConfigRecord = Record<string, unknown>

function isRecord(value: unknown): value is ConfigRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isDirectory(target: string): boolean {
  try {
    return statSync(target).isDirectory()
  } catch {
    return false
  }
}

/**
 * The config a loader entry exposes, across loader versions.
 *
 * Newer loaders resolve the effective config onto `entry.fiber.effectiveConfig`
 * and keep the raw form on `entry.options.config`; an older shape put it on
 * `entry.config`. The resolved one is preferred because `!!js` expressions
 * such as the preset's `customSkillDirs` have already been evaluated there.
 *
 * @param entry - one loader entry.
 * @returns its config object, when it has one.
 */
export function readEntryConfig(entry: LoaderEntryLike): ConfigRecord | undefined {
  if (isRecord(entry.config)) return entry.config
  if (isRecord(entry.fiber?.effectiveConfig)) return entry.fiber.effectiveConfig
  const options = entry.options
  if (isRecord(options) && isRecord(options.config)) return options.config
  return undefined
}

/** Visit every plugin-shaped record nested under a config value. */
function visitPluginRows(value: unknown, visit: (row: ConfigRecord) => void): void {
  const seen = new Set<object>()
  const walk = (node: unknown, depth: number): void => {
    if (depth > 10 || typeof node !== 'object' || node === null || seen.has(node)) return
    seen.add(node)
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1)
      return
    }
    const record = node as ConfigRecord
    if (typeof record['name'] === 'string') visit(record)
    for (const key of ['plugins', 'config']) {
      if (key in record) walk(record[key], depth + 1)
    }
  }
  walk(value, 0)
}

/**
 * Locate the bundled skills directory shipped by the agent preset package.
 *
 * @param bases - module resolution anchors, tried in order (file URLs, file
 *   paths or directory paths).
 * @returns the absolute skills directory, or null when it cannot be resolved.
 */
export function locateAgentPresetSkillsDir(bases: readonly string[]): string | null {
  for (const raw of bases) {
    if (typeof raw !== 'string' || raw.trim() === '') continue
    const base = raw.trim()
    let anchor = base
    try {
      if (base.startsWith('file:')) {
        const pathname = fileURLToPath(base)
        anchor = isDirectory(pathname) ? path.join(pathname, 'package.json') : pathname
      } else {
        const resolved = path.resolve(base)
        anchor = isDirectory(resolved) ? path.join(resolved, 'package.json') : resolved
      }
    } catch {
      anchor = base
    }
    try {
      const require = createRequire(anchor)
      const pkg = require.resolve(`${AGENT_PRESET_PLUGIN}/package.json`)
      const dir = path.join(path.dirname(pkg), 'skills')
      if (isDirectory(dir)) return dir
    } catch {
      // Try the next anchor; an unresolvable base is an ordinary composition.
    }
  }
  return null
}

/** Inputs for {@link resolveBuiltinSkillDirs}. */
export interface BuiltinRootSources {
  /** Loader entries; preset child rows are read from their entry tree when exposed. */
  readonly entries: Iterable<LoaderEntryLike>
  /** Environment, read for `DSH_BUNDLED_SKILL_DIR`. */
  readonly env?: Readonly<Record<string, string | undefined>> | undefined
  /** Resolution anchors for the bundled preset package, in order. */
  readonly resolveBases?: readonly string[] | undefined
}

/**
 * Collect the built-in skill roots the harness composition contributes.
 *
 * Preset-mounted filesystem rows contribute their `customSkillDirs` and
 * `bundledSkillDir`; a top-level filesystem row contributes only its bundled
 * root (its custom dirs stay user-configured and are scanned as `custom`). The
 * preset package's own `skills` directory is added when a preset is mounted and
 * its child rows could not be read back.
 *
 * @param sources - loader entries, environment and resolution anchors.
 * @returns absolute root directories, de-duplicated in discovery order.
 */
export function resolveBuiltinSkillDirs(sources: BuiltinRootSources): string[] {
  const dirs: string[] = []
  const seen = new Set<string>()
  const add = (value: unknown): void => {
    if (typeof value !== 'string') return
    const trimmed = value.trim()
    if (trimmed === '') return
    const resolved = path.resolve(trimmed)
    if (seen.has(resolved)) return
    seen.add(resolved)
    dirs.push(resolved)
  }

  const considerNested = (config: ConfigRecord | undefined, allowCustom: boolean): void => {
    if (config === undefined) return
    visitPluginRows(config, (row) => {
      if (row['disabled'] === true) return
      if (row['name'] !== SKILL_FILESYSTEM_PLUGIN) return
      const rowConfig = row['config']
      if (!isRecord(rowConfig)) return
      if (allowCustom) {
        const custom = rowConfig['customSkillDirs']
        if (Array.isArray(custom)) for (const dir of custom) add(dir)
      }
      add(rowConfig['bundledSkillDir'])
    })
  }

  let presetMounted = false
  for (const entry of sources.entries) {
    if (entry.disabled === true) continue
    const name = entry.name ?? entry.options?.name
    const config = readEntryConfig(entry)
    if (name === AGENT_PRESET_PLUGIN) presetMounted = true
    if (name === SKILL_FILESYSTEM_PLUGIN) {
      add(config?.['bundledSkillDir'])
      // A top-level filesystem row's custom dirs belong to the `custom` root.
      considerNested(config, false)
      continue
    }
    // Preset rows carry their child plugin list in config.plugins.
    if (isRecord(config) && 'plugins' in config) {
      considerNested(config, true)
    }
  }

  add(sources.env?.['DSH_BUNDLED_SKILL_DIR'])
  if (presetMounted) add(locateAgentPresetSkillsDir(sources.resolveBases ?? []))
  return dirs
}
