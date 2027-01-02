/**
 * Assembling the catalog payload the browser renders.
 *
 * Everything the page needs for one workspace is built here in one pass: the
 * scanned roots, the provider-supplied skills, the resolved enablement state and
 * the counters. Keeping it in one module means the header statistics can never
 * disagree with the rows beneath them.
 *
 * @module dsh-plugin-manager/host/catalog
 */

import { stat } from 'node:fs/promises'
import path from 'node:path'
import {
  SOURCE_CATEGORY,
  SOURCE_RANK,
  isSkillSource,
  type ListPayload,
  type RestorableInfo,
  type ScanRow,
  type SkillGroup,
  type SkillRow,
  type SkillSource,
  type WorkspaceEntry,
} from '../shared/types.js'
import { decorateRow, resolveEnablement } from './enablement/resolve.js'
import { mergeRows, type ProvidedRow } from './scan/merge.js'
import { resolveProjectRoot, resolveRoots, scanRoot } from './scan/index.js'
import type { OverrideStore } from './store/override-store.js'
import { canonicalWorkspaceRoot, canonicalWorkspaceRootSync } from './store/override-store.js'

/** Source labels for the group headers. */
const SOURCE_LABELS: Readonly<Record<SkillSource, { zh: string; en: string }>> = {
  'workspace-dsh': { zh: '当前工作区 .dsh/skills', en: 'Workspace .dsh/skills' },
  'workspace-agents': { zh: '当前工作区 .agents/skills', en: 'Workspace .agents/skills' },
  custom: { zh: '自定义目录', en: 'Custom directories' },
  'global-dsh': { zh: '全局 ~/.dsh/skills', en: 'Global ~/.dsh/skills' },
  'global-agents': { zh: '全局 ~/.agents/skills', en: 'Global ~/.agents/skills' },
  builtin: { zh: 'DSH 内置', en: 'DSH built-in' },
  extension: { zh: '拓展', en: 'Extensions' },
}

/** Whether a path is still a readable file. */
async function fileExists(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isFile()
  } catch {
    return false
  }
}

/** Everything the catalog needs from its host. */
export interface CatalogDeps {
  readonly dshHome: string
  readonly agentsHome: string
  readonly customSkillDirs: () => readonly string[]
  /** Harness-owned roots: preset skills and the bundled root, classified builtin. */
  readonly builtinSkillDirs?: (() => readonly string[]) | undefined
  readonly store: OverrideStore
  /** Whether this workspace's overrides are paused pending a restore answer. */
  readonly paused: (workspaceRoot: string) => boolean
  /** The restore question for a workspace, when one is pending. */
  readonly restorable: (workspaceRoot: string) => RestorableInfo | null
  /** Provider rows for a workspace (bundled / extension skills). */
  readonly providedRows: (workspaceRoot: string) => Promise<{ rows: readonly ProvidedRow[]; complete: boolean }>
  /**
   * Workspaces to offer in the picker, in display order.
   *
   * `registered` marks the entries the GUI registry holds; only those appear in
   * the picker, so it always lists exactly what the shell lists on the left.
   */
  readonly listWorkspaces: () => readonly { root: string; name: string; registered: boolean }[]
  /** Whether a directory still has a live session working in it. */
  readonly isLive: (workspaceRoot: string) => boolean
  readonly warn: (message: string) => void
}

/** Catalog builder bound to one host context. */
export interface Catalog {
  build(workspaceRoot: string): Promise<ListPayload>
  /** Resolve one skill by name (and optionally path) against a fresh scan. */
  find(workspaceRoot: string, name: string, skillPath?: string): Promise<SkillRow | undefined>
  /** The workspace rows for the dropdown. */
  workspaces(activeRoot: string): Promise<WorkspaceEntry[]>
}

/**
 * Create the catalog builder.
 *
 * @param deps - host-provided readers.
 * @returns the builder the routes call.
 */
export function createCatalog(deps: CatalogDeps): Catalog {
  const workspaceRows = async (activeRoot: string): Promise<WorkspaceEntry[]> => {
    const seen = new Set<string>()
    const rows: WorkspaceEntry[] = []

    // The picker mirrors the GUI's own workspace list. Sessions are not
    // workspaces: a session working in a directory the registry does not hold is
    // not something the user can pick on the left, and offering it here made the
    // drop-down disagree with the shell (two workspaces on the left, three in the
    // picker).
    for (const entry of deps.listWorkspaces()) {
      if (!entry.registered) continue
      const root = path.resolve(entry.root)
      const key = canonicalWorkspaceRootSync(entry.root)
      if (seen.has(key)) continue
      seen.add(key)
      const exists = await stat(root).then((info) => info.isDirectory()).catch(() => false)
      const activeKey = canonicalWorkspaceRootSync(activeRoot)
      rows.push({
        root,
        name: entry.name !== '' ? entry.name : path.basename(root) || root,
        active: key === activeKey,
        missing: !exists,
      })
    }

    // The workspace in view is offered only while a live session still works
    // there. Re-adding it unconditionally is what kept a workspace the user had
    // just deleted looking selected and locked: the picker could not tell "still
    // registered" from "we are still pointed at a root that no longer exists".
    if (!seen.has(canonicalWorkspaceRootSync(activeRoot)) && deps.isLive(activeRoot)) {
      const exists = await stat(activeRoot).then((info) => info.isDirectory()).catch(() => false)
      rows.unshift({
        root: activeRoot,
        name: path.basename(activeRoot) || activeRoot,
        active: true,
        missing: !exists,
      })
    }

    rows.sort((a, b) => Number(b.active) - Number(a.active))
    return rows
  }

  const build = async (workspaceRoot: string): Promise<ListPayload> => {
    const warnings: string[] = []
    // Override keys are canonical, so a workspace reached through a symlink reads
    // and writes the same records as its target.
    const scope = await canonicalWorkspaceRoot(workspaceRoot)
    // A workspace whose old configuration is waiting for a restore answer is
    // shown as if no override existed: keeping the switch flipped while the user
    // has not decided would answer the question for them.
    const paused = deps.paused(scope)

    // Workspace scope is the nearest `.git` ancestor, matching the harness.
    const projectRoot = await resolveProjectRoot(workspaceRoot)
    const roots = resolveRoots({
      dshHome: deps.dshHome,
      agentsHome: deps.agentsHome,
      customSkillDirs: deps.customSkillDirs(),
      builtinSkillDirs: deps.builtinSkillDirs?.() ?? [],
      workspaceRoot: projectRoot === '' ? workspaceRoot : projectRoot,
    })

    const scanned: ScanRow[] = []
    const rootBySource = new Map<SkillSource, string>()
    for (const spec of roots) {
      rootBySource.set(spec.source, spec.root)
      const result = await scanRoot(spec)
      scanned.push(...result.rows)
      warnings.push(...result.warnings)
    }

    const provided = await deps.providedRows(workspaceRoot)
    const merged = mergeRows({ scanned, provided: provided.rows })

    const grouped = new Map<SkillSource, SkillRow[]>()
    for (const row of merged) {
      const override = paused ? undefined : deps.store.get(scope, row.name)
      const decorated = decorateRow(row, resolveEnablement({ row, override }))
      const bucket = grouped.get(row.source)
      if (bucket === undefined) grouped.set(row.source, [decorated])
      else bucket.push(decorated)
    }

    // A `disabled` override can hide a provider-backed skill from the registry
    // snapshot, leaving no row to click. Rebuild every leftover record from what
    // it remembered, so the switch is always reversible -- and mark the ones
    // whose file is gone as orphaned, because nothing can serve them and the
    // record would otherwise be unreachable.
    const present = new Set<string>()
    for (const bucket of grouped.values()) for (const skill of bucket) present.add(skill.name)
    for (const record of paused ? [] : deps.store.recordsFor(scope)) {
      // The shared store also holds `agent:`, `rule:` and `mcp:` records. None
      // of them is a skill, and rebuilding one here would show a dead skill row
      // (and with an invalid name) for a working module override.
      if (record.name.includes(':')) continue
      if (present.has(record.name)) continue
      const skillPath = typeof record.path === 'string' ? record.path : null
      // A provider-backed record has no file to check; it stays a normal
      // (revertible) row because its body lives in a provider we cannot query
      // while the shadow candidate masks it.
      const orphaned = skillPath !== null && !(await fileExists(skillPath))
      // The remembered source decides the group the row comes back to; a record
      // written before the source was stored falls back to the built-in bucket.
      const source: SkillSource = isSkillSource(record.source) ? record.source : 'builtin'
      const rebuilt: SkillRow = {
        name: record.name,
        description: typeof record.description === 'string' && record.description !== ''
          ? record.description
          : `Skill ${record.name}`,
        whenToUse: typeof record.whenToUse === 'string' ? record.whenToUse : null,
        path: skillPath,
        dir: skillPath === null ? null : path.dirname(skillPath),
        source,
        category: SOURCE_CATEGORY[source] ?? 'builtin',
        rank: SOURCE_RANK[source] ?? 600,
        provider: typeof record.provider === 'string' && record.provider !== '' ? record.provider : 'unknown',
        hasFile: skillPath !== null,
        linked: false,
        modelInvocable: false,
        userInvocable: false,
        workspaceRoot: null,
        workspaceName: null,
        shadowedBy: null,
        root: null,
        globalModelInvocable: false,
        globalUserInvocable: false,
        override: record.value,
        effectiveEnabled: false,
        userOnly: false,
        fileWritable: false,
        // Enabling here needs a readable body the shadow provider can serve.
        overrideWritable: skillPath !== null,
        reason: skillPath === null ? 'providerBacked' : orphaned ? 'noFile' : null,
        orphaned,
      }
      present.add(record.name)
      const bucket = grouped.get(source)
      if (bucket === undefined) grouped.set(source, [rebuilt])
      else bucket.push(rebuilt)
    }

    const groups: SkillGroup[] = []
    for (const [source, skills] of grouped) {
      const rank = SOURCE_RANK[source] ?? 600
      groups.push({
        source,
        category: skills[0]?.category ?? 'global',
        rank,
        root: rootBySource.get(source) ?? null,
        label: SOURCE_LABELS[source] ?? { zh: source, en: source },
        skills: [...skills].sort((a, b) => a.name.localeCompare(b.name)),
      })
    }
    groups.sort((a, b) => a.rank - b.rank || a.source.localeCompare(b.source))

    let total = 0
    let enabled = 0
    for (const group of groups) {
      for (const skill of group.skills) {
        total += 1
        if (skill.effectiveEnabled) enabled += 1
      }
    }

    return {
      complete: provided.complete,
      workspace: workspaceRoot,
      workspaces: await workspaceRows(workspaceRoot),
      stats: { total, enabled, disabled: total - enabled },
      groups,
      warnings,
      restorable: deps.restorable(scope),
    }
  }

  const find = async (workspaceRoot: string, name: string, skillPath?: string): Promise<SkillRow | undefined> => {
    const payload = await build(workspaceRoot)
    for (const group of payload.groups) {
      for (const skill of group.skills) {
        if (skill.name !== name) continue
        if (skillPath !== undefined && skill.path !== skillPath) continue
        return skill
      }
    }
    return undefined
  }

  return { build, find, workspaces: workspaceRows }
}
