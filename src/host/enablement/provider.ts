/**
 * The shadow skill provider that makes workspace overrides real.
 *
 * The harness resolves a duplicate skill name by lowest rank, so a provider at
 * `OVERRIDE_RANK` (50) outranks every shipped source. This provider therefore
 * only has to speak up for skills that carry an override: for everything else it
 * returns nothing and normal discovery is untouched.
 *
 * Two directions are possible:
 * - `disabled` -> a candidate with both switches off. This needs no instruction
 *   body, so it works for provider-backed skills too.
 * - `enabled` -> a candidate that re-reads the file and forces both switches on,
 *   which does need a readable file.
 *
 * The registry validates candidates strictly: `description` must be a non-empty
 * string, `invocation` must carry both booleans, `provider` must equal the
 * registered provider name and `rank` must be a finite number. A rejected
 * candidate would take down the whole provider's contribution and, with it,
 * every conversation that lists skills -- so every field is filled here and the
 * disabled direction carries a fixed neutral description rather than an empty
 * one.
 *
 * @module dsh-plugin-manager/host/enablement/provider
 */

import path from 'node:path'
import { OVERRIDE_PROVIDER_NAME, OVERRIDE_RANK } from '../../shared/constants.js'
import type { OverrideValue } from '../../shared/types.js'
import type { OverrideStore } from '../store/override-store.js'
import { canonicalWorkspaceRoot } from '../store/override-store.js'

/** The neutral description a disabled shadow carries; never empty. */
const DISABLED_DESCRIPTION = 'Disabled for this workspace by the skill manager.'

/** The locator this provider hands back to itself on `get`. */
export interface OverrideLocator {
  readonly kind: 'override'
  readonly name: string
  readonly value: Exclude<OverrideValue, 'default'>
  readonly filePath: string | null
  readonly workspaceRoot: string
}

/** A skill body read from disk. */
export interface SkillBody {
  readonly description: string
  readonly whenToUse?: string | undefined
  readonly content: string
  readonly path: string
}

/** What the provider needs from its host. */
export interface OverrideProviderOptions {
  readonly store: OverrideStore
  /** Read a skill body for the enable direction. */
  readonly readSkill: (name: string, filePath: string) => Promise<SkillBody | undefined>
  /**
   * The global skill roots, in discovery order.
   *
   * The scanner and this provider must look in the same places; reading the
   * environment here instead would miss a root configured on the bundle row and
   * an `enabled` override would silently do nothing.
   */
  readonly homes: () => readonly string[]
  /**
   * Whether a workspace's overrides are paused.
   *
   * A retired configuration that is waiting for a restore answer must not reach
   * the model: the user has not decided yet, and silently applying it would
   * answer the question for them.
   */
  readonly paused: (workspaceRoot: string) => boolean
  /** Await the store's initial load before the first lookup. */
  readonly ready: Promise<void>
  /** Whether the skills module is switched on in settings. */
  readonly enabled?: (() => boolean) | undefined
  readonly warn: (message: string) => void
}

/** A candidate as the registry expects it. */
interface Candidate {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly invocation: { readonly modelInvocable: boolean; readonly userInvocable: boolean }
  readonly source: 'runtime'
  readonly provider: string
  readonly rank: number
  readonly locator: OverrideLocator
  readonly path?: string
  readonly resourceBase?: { readonly kind: 'directory'; readonly path: string }
}

/** The minimal provider surface. */
interface Provider {
  readonly name: string
  list(options: { readonly cwd?: string; readonly signal?: AbortSignal }): Promise<Candidate[]>
  get(candidate: Candidate, options: { readonly cwd?: string; readonly signal?: AbortSignal }): Promise<unknown>
}

/** The registration control handed to a provider factory. */
interface ProviderControl {
  readonly signal: AbortSignal
  readonly invalidate: () => void
}

/** The registry seam this module needs. */
interface SkillsRegistry {
  registerProvider(create: (control: ProviderControl) => Provider): () => void
}

/** Host plugin context, narrowed to what this module uses. */
interface ProviderContext {
  readonly skills: SkillsRegistry
}

/** Handle returned to the plugin entry. */
export interface OverrideProviderHandle {
  readonly dispose: () => void
  readonly invalidate: () => void
}

/** Narrow an unknown locator back to ours. */
function isOverrideLocator(value: unknown): value is OverrideLocator {
  return typeof value === 'object' && value !== null && (value as { kind?: unknown }).kind === 'override'
}

/** Both layers off. */
function invocationOff(): { modelInvocable: boolean; userInvocable: boolean } {
  return { modelInvocable: false, userInvocable: false }
}

/** Both layers on. */
function invocationOn(): { modelInvocable: boolean; userInvocable: boolean } {
  return { modelInvocable: true, userInvocable: true }
}

/**
 * A shadow that switches both layers off; it needs no body.
 *
 * @param name - the skill name.
 * @param workspaceRoot - the workspace the override belongs to.
 * @returns the candidate.
 */
function disabledCandidate(name: string, workspaceRoot: string): Candidate {
  return {
    name,
    description: DISABLED_DESCRIPTION,
    invocation: invocationOff(),
    source: 'runtime',
    provider: OVERRIDE_PROVIDER_NAME,
    rank: OVERRIDE_RANK,
    locator: { kind: 'override', name, value: 'disabled', filePath: null, workspaceRoot },
  }
}

/**
 * A shadow that forces both layers on, backed by the real file.
 *
 * The name is passed explicitly rather than derived from the path: a flat
 * `<root>/<name>.md` layout would otherwise resolve to the root directory name.
 *
 * @param name - the skill name.
 * @param body - the body read from disk.
 * @param workspaceRoot - the workspace the override belongs to.
 * @returns the candidate.
 */
function enabledCandidate(name: string, body: SkillBody, workspaceRoot: string): Candidate {
  const candidate: Candidate = {
    name,
    description: body.description,
    invocation: invocationOn(),
    source: 'runtime',
    provider: OVERRIDE_PROVIDER_NAME,
    rank: OVERRIDE_RANK,
    locator: { kind: 'override', name, value: 'enabled', filePath: body.path, workspaceRoot },
    path: body.path,
    resourceBase: { kind: 'directory', path: path.dirname(body.path) },
  }
  if (typeof body.whenToUse === 'string' && body.whenToUse !== '') {
    return { ...candidate, whenToUse: body.whenToUse }
  }
  return candidate
}

/**
 * Register the shadow provider.
 *
 * @param ctx - host context exposing the skill registry.
 * @param options - the store, the body reader and a readiness barrier.
 * @returns the disposer and an invalidate hook for the plugin entry to call.
 */
export function registerOverrideProvider(
  ctx: ProviderContext,
  options: OverrideProviderOptions,
): OverrideProviderHandle {
  const { store, readSkill, homes: readHomes, paused, ready, warn } = options

  let control: ProviderControl | null = null

  /**
   * Read the body an `enabled` override has to serve.
   *
   * The remembered path is tried first: it is the exact file the override was
   * created from, which covers a skill whose directory name and skill name
   * differ, a custom root, and a home configured on the bundle row. Only when
   * that fails is the conventional layout searched.
   *
   * @param name - the skill name.
   * @param remembered - the path recorded with the override, if any.
   * @param workspaceRoot - the workspace in view.
   * @param globalRoots - the configured global roots, searched when the path is unknown.
   * @returns the body, or null when no readable file backs the override.
   */
  const loadBody = async (
    name: string,
    remembered: string | null,
    workspaceRoot: string,
    globalRoots: readonly string[],
  ): Promise<SkillBody | null> => {
    if (remembered !== null) {
      const body = await readSkill(name, remembered)
      if (body !== undefined) return body
    }
    const located = await findInstructionFile(workspaceRoot, name, globalRoots)
    if (located === null || located === remembered) return null
    return (await readSkill(name, located)) ?? null
  }

  const provider: Provider = {
    name: OVERRIDE_PROVIDER_NAME,

    async list(lookup) {
      if (options.enabled !== undefined && !options.enabled()) return []
      const cwd = lookup.cwd
      // No workspace means no workspace overrides; stay silent rather than throw.
      if (typeof cwd !== 'string' || cwd === '') return []

      try {
        await ready
      } catch {
        // A failed load leaves the store empty, which is the safe answer.
      }

      // Keys are canonical, so a symlinked cwd must resolve before the lookup.
      const root = await canonicalWorkspaceRoot(cwd)
      if (paused(root)) return []

      const records = store.recordsFor(root)
      if (records.length === 0) return []

      const globalRoots = readHomes()
      const candidates: Candidate[] = []
      for (const record of records) {
        // `agent:reviewer`, `rule:style` and `mcp:github` share this store with
        // skills. Skill names are kebab-case and never contain a colon, and the
        // skill registry rejects the whole provider observation when a candidate
        // carries an invalid name, so namespaced records must never be served as
        // skills.
        if (record.name.includes(':')) continue
        if (record.value === 'disabled') {
          candidates.push(disabledCandidate(record.name, root))
          continue
        }

        const body = await loadBody(record.name, record.path ?? null, root, globalRoots)
        if (body === null) {
          warn(`skill-manager-overrides: cannot enable "${record.name}": no readable instruction file`)
          continue
        }
        candidates.push(enabledCandidate(record.name, body, root))
      }
      return candidates
    },

    async get(candidate) {
      if (options.enabled !== undefined && !options.enabled()) return undefined
      const locator = candidate.locator
      if (!isOverrideLocator(locator)) return undefined
      // A workspace override of "off" has no body to serve.
      if (locator.value === 'disabled' || locator.filePath === null) return undefined

      const body = await readSkill(locator.name, locator.filePath)
      if (body === undefined) return undefined
      return {
        name: locator.name,
        description: body.description,
        content: body.content,
        invocation: invocationOn(),
        source: 'runtime',
        provider: OVERRIDE_PROVIDER_NAME,
        path: locator.filePath,
        resourceBase: { kind: 'directory', path: path.dirname(locator.filePath) },
      }
    },
  }

  const dispose = ctx.skills.registerProvider((registrationControl) => {
    control = registrationControl
    return provider
  })

  return {
    dispose,
    invalidate: () => {
      try {
        control?.invalidate()
      } catch (error) {
        warn(`skill-manager-overrides: invalidate failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    },
  }
}

/**
 * Locate the instruction file for a skill the provider had no path for.
 *
 * Workspace roots are tried before the user's own, mirroring discovery order.
 *
 * @param workspaceRoot - the workspace in view.
 * @param name - the skill name.
 * @returns the absolute SKILL.md path, or null.
 */
async function findInstructionFile(
  workspaceRoot: string,
  name: string,
  homes: readonly string[],
): Promise<string | null> {
  const { stat } = await import('node:fs/promises')
  const roots = [
    path.join(workspaceRoot, '.dsh', 'skills'),
    path.join(workspaceRoot, '.agents', 'skills'),
    ...homes,
  ]

  for (const root of roots) {
    for (const candidate of [path.join(root, name, 'SKILL.md'), path.join(root, `${name}.md`)]) {
      const info = await stat(candidate).catch(() => undefined)
      if (info?.isFile() === true) return candidate
    }
  }
  return null
}
