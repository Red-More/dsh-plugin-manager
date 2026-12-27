/**
 * Reading the rules in scope into rows and parsed documents.
 *
 * One read serves both consumers — the model-facing injection and the panel's
 * list — so the panel can never show a rule the model does not see, or the
 * other way round. Discovery order is preserved exactly as `discover.ts`
 * produced it; nothing here re-sorts.
 *
 * @module dsh-plugin-manager/host/rules/catalog
 */

import { lstat, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { RULES_FILE_MAX_BYTES } from '../../shared/rules-constants.js'
import type { RuleRow } from '../../shared/rules-types.js'
import type { OverrideValue } from '../../shared/types.js'
import { discoverRules, type RuleFileRef } from './discover.js'
import { parseRuleDocument, type ParsedRule } from './parse.js'

/** One rule file that was read and parsed. */
export interface LoadedRule {
  readonly ref: RuleFileRef
  readonly parsed: ParsedRule
  /** The metadata row the panel and the routes carry. */
  readonly row: RuleRow
}

/** One read of the rules in scope. */
export interface RulesRead {
  readonly rules: readonly LoadedRule[]
  readonly projectRoot: string | null
  readonly warnings: readonly string[]
  /** The directory the rules were read for. */
  readonly cwd: string
}

/** Readable message from an unknown thrown value. */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Read and parse one rule file.
 *
 * @param ref - the discovered file.
 * @returns the loaded rule, or null plus a warning when it cannot be read.
 */
async function loadOne(
  ref: RuleFileRef,
  projectRoot: string | null,
): Promise<{ rule: LoadedRule | null; warning: string | null }> {
  let text: string
  try {
    // `stat` follows a link, so an oversized target is refused before it is read;
    // `lstat` then answers whether the entry the user sees is the link itself.
    const info = await stat(ref.path)
    if (info.size > RULES_FILE_MAX_BYTES) {
      return { rule: null, warning: `Skipping ${ref.path}: larger than ${RULES_FILE_MAX_BYTES} bytes` }
    }
    text = await readFile(ref.path, 'utf8')
  } catch (error) {
    return { rule: null, warning: `Cannot read ${ref.path}: ${describeError(error)}` }
  }

  const parsed = parseRuleDocument(ref.path, text, ref.origin)
  const row: RuleRow = {
    name: parsed.name,
    duplicate: false,
    shadowedBy: null,
    mode: parsed.mode,
    invalid: parsed.invalid,
    problem: parsed.problem,
    description: parsed.description,
    origin: ref.origin,
    activation: ref.activation,
    scopeDir: ref.scopeDir,
    projectRoot,
    path: ref.path,
    displayPath: ref.displayPath,
    bytes: parsed.bytes,
    writable: true,
    linked: ref.linked || (await lstat(ref.path).then((info) => info.isSymbolicLink(), () => false)),
    globalEnabled: !parsed.disabled,
    override: 'default',
    effectiveEnabled: !parsed.invalid,
  }
  return { rule: { ref, parsed, row }, warning: null }
}

/** How one file ranks against another of the same name. */
interface RankedRule {
  readonly rule: LoadedRule
  readonly index: number
}

/** Depth of a directory below the repository root; 0 at the root itself. */
function depthOf(scopeDir: string, projectRoot: string | null): number {
  if (projectRoot === null) return 0
  const relative = path.relative(projectRoot, scopeDir)
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return 0
  return relative.split(path.sep).filter((segment) => segment !== '').length
}

/**
 * Whether `a` takes precedence over `b` for the same rule name.
 *
 * Priority is by directory layer, not by load order:
 * - a project rule beats a global rule;
 * - a deeper directory (closer to the session or the touched file) beats a
 *   shallower one;
 * - within one directory layer the first file in load order wins, because
 *   there is no more specific layer to appeal to;
 * - two different directories at the same depth fall back to load order, where
 *   the touched directory is appended after the chain and therefore wins.
 */
function outranks(a: RankedRule, b: RankedRule, projectRoot: string | null): boolean {
  const aGlobal = a.rule.ref.origin === 'global'
  const bGlobal = b.rule.ref.origin === 'global'
  if (aGlobal !== bGlobal) return !aGlobal
  if (!aGlobal) {
    const aDepth = depthOf(a.rule.ref.scopeDir, projectRoot)
    const bDepth = depthOf(b.rule.ref.scopeDir, projectRoot)
    if (aDepth !== bDepth) return aDepth > bDepth
  }
  if (a.rule.ref.scopeDir === b.rule.ref.scopeDir) return a.index < b.index
  return a.index > b.index
}

/**
 * Read every rule in scope for one directory.
 *
 * @param options.globalDir - the global rules directory.
 * @param options.cwd - the directory the rules apply to.
 * @param options.touchedPaths - files and directories brought into scope by a
 *   mention or a tool call.
 * @returns the loaded rules in load order, plus the repository root and warnings.
 */
export async function readRules(options: {
  globalDir: string
  cwd: string
  touchedPaths?: readonly string[]
  /** Workspace override for one rule name, when the host has an override store. */
  overrideOf?: (name: string) => Exclude<OverrideValue, 'default'> | undefined
  /** Whether this workspace's configuration is paused awaiting a restore answer. */
  paused?: boolean
}): Promise<RulesRead> {
  const discovered = await discoverRules(options)
  const warnings = [...discovered.warnings]
  const loaded: LoadedRule[] = []

  for (const ref of discovered.refs) {
    const { rule, warning } = await loadOne(ref, discovered.projectRoot)
    if (warning !== null) warnings.push(warning)
    if (rule !== null) loaded.push(rule)
  }

  // Every file of a duplicate name stays listed so the panel can show what lost
  // and why. Priority is by directory layer: the more specific declaration wins
  // and the broader ones are shadowed; a same-layer duplicate keeps the first
  // file in load order and warns.
  const byName = new Map<string, RankedRule[]>()
  loaded.forEach((rule, index) => {
    const group = byName.get(rule.parsed.name)
    if (group === undefined) byName.set(rule.parsed.name, [{ rule, index }])
    else group.push({ rule, index })
  })

  const shadowedByPath = new Map<string, string | null>()
  for (const [name, group] of byName) {
    if (group.length <= 1) continue
    const paths = group.map((entry) => entry.rule.ref.displayPath)
    const usable = group.filter((entry) => !entry.rule.parsed.invalid)
    let winner: RankedRule | undefined
    for (const entry of usable) {
      if (winner === undefined || outranks(entry, winner, discovered.projectRoot)) winner = entry
    }
    for (const entry of group) {
      shadowedByPath.set(
        entry.rule.ref.path,
        entry === winner ? null : (winner?.rule.ref.displayPath ?? null),
      )
    }
    warnings.push(
      `"${name}" is declared by ${paths.join(' and ')}; ${
        winner === undefined
          ? 'no declaration is applied because each is invalid'
          : `using ${winner.rule.ref.displayPath}`
      }`,
    )
    // A same-layer duplicate is the one case a user can create by hand, so it
    // gets its own sentence naming the layer and the file that won.
    const layers = new Map<string, RankedRule[]>()
    for (const entry of group) {
      const list = layers.get(entry.rule.ref.scopeDir)
      if (list === undefined) layers.set(entry.rule.ref.scopeDir, [entry])
      else list.push(entry)
    }
    for (const [scopeDir, entries] of layers) {
      if (entries.length <= 1) continue
      const sameLayerWinner = winner !== undefined && entries.includes(winner)
        ? winner.rule.ref.displayPath
        : entries[0]?.rule.ref.displayPath
      warnings.push(
        `"${name}" has more than one file in layer ${scopeDir}: ${
          entries.map((entry) => entry.rule.ref.displayPath).join(', ')
        }; using ${sameLayerWinner}`,
      )
    }
  }

  const paused = options.paused === true
  const rules = loaded.map((rule) => {
    const duplicate = (byName.get(rule.parsed.name)?.length ?? 0) > 1
    const shadowedBy = shadowedByPath.get(rule.ref.path) ?? null
    const rawOverride = paused ? undefined : options.overrideOf?.(rule.parsed.name)
    const override: OverrideValue = rawOverride ?? 'default'
    const globalEnabled = !rule.parsed.disabled
    const layered = override === 'enabled' ? true : override === 'disabled' ? false : globalEnabled
    const effectiveEnabled = !rule.parsed.invalid && shadowedBy === null && layered
    return {
      ...rule,
      row: {
        ...rule.row,
        duplicate,
        shadowedBy,
        globalEnabled,
        override,
        effectiveEnabled,
        paused,
      },
    }
  })

  for (const rule of rules) {
    for (const warning of rule.parsed.warnings) {
      warnings.push(`${rule.ref.displayPath}: ${warning}`)
    }
  }
  return { rules, projectRoot: discovered.projectRoot, warnings, cwd: options.cwd }
}

/**
 * The rule a name addresses.
 *
 * @param rules - a read, in load order.
 * @param name - the mentioned or requested name.
 * @returns the first rule with that name, or undefined.
 */
export function findRule(rules: readonly LoadedRule[], name: string): LoadedRule | undefined {
  return rules.find(
    (rule) =>
      rule.parsed.name === name
      && !rule.parsed.invalid
      && rule.row.shadowedBy === null
      && rule.row.effectiveEnabled !== false,
  )
}

/**
 * The rule one file path is, when a read contains it.
 *
 * @param rules - a read, in load order.
 * @param filePath - the path to match, after resolution.
 * @returns the rule, or undefined.
 */
export function findRuleByPath(rules: readonly LoadedRule[], filePath: string): LoadedRule | undefined {
  return rules.find((rule) => rule.ref.path === filePath)
}
