/**
 * Host entry point.
 *
 * Wires four collaborators and nothing else: the catalog builder (read side),
 * the override store (durable state), the shadow provider (making overrides
 * real for the model) and the route table (the browser's API). Each owns its own
 * module, so this file stays a wiring diagram rather than a place where logic
 * accumulates.
 *
 * @module dsh-plugin-manager/host
 */

import { homedir } from 'node:os'
import path from 'node:path'
import { OVERRIDE_FILE_NAME, SETTINGS_FILE_NAME, STATE_DIR_NAME } from '../shared/constants.js'
import { RULES_DIR_NAME, ruleOverrideKey } from '../shared/rules-constants.js'
import type { ProvidedRow } from './scan/merge.js'
import { parseFrontmatter } from './frontmatter/index.js'
import { createCatalog } from './catalog.js'
import { registerOverrideProvider, type OverrideProviderHandle, type SkillBody } from './enablement/provider.js'
import {
  getAgents,
  getLoader,
  getWorkingDirectory,
  optionalService,
  type HostContext,
  type RuleAgentLike,
} from './cordis.js'
import { createCleanup } from './cleanup.js'
import { createLifecycle, type Lifecycle } from './lifecycle.js'
import {
  createMcpEnforcement,
  type McpAgentsService,
  type McpEnforcementHandle,
  type McpToolsService,
} from './mcp/enforcement.js'
import { createMcpMountReconciler, type McpConnectorsHostFace, type McpMountReconciler } from './mcp/mount.js'
import { createMcpOverrideRoutes, removeMcpServers } from './mcp/overrides.js'
import { createMcpVisibility, type McpVisibility } from './mcp/visibility.js'
import type { McpEnforcementStatus } from '../shared/mcp-types.js'
import {
  createAgentCatalog,
  createAgentRoutes,
  createAgentStore,
  createDelegateTool,
  registerAgentCatalogContext,
  resolveAgentRoots,
  writableRootFor,
  type AgentRootSpec,
  type PromptAssemblyContext,
  type SubagentsFace,
} from './agents/index.js'
import { getSystemPrompt } from './cordis.js'
import { createRoutes } from './routes/index.js'
import {
  createRuleInjector,
  createRuleRoutes,
  createRuleStore,
  createRulesLoadTool,
  readRules,
} from './rules/index.js'
import { readEntryConfig, resolveBuiltinSkillDirs, resolveRoots } from './scan/index.js'
import { OverrideStore, canonicalWorkspaceRootSync, normalizeWorkspaceRoot } from './store/override-store.js'
import { McpGlobalStore } from './store/mcp-global-store.js'
import { SettingsStore } from './store/settings-store.js'
import { chooseDefaultWorkspace } from './workspace-choice.js'

export const name = 'skill-manager'

/**
 * Services requested before activation. `workspaceRegistry` is the authoritative
 * workspace list the GUI shows; `sessions` is a fallback for compositions without
 * it. Requiring both means the plugin activates only where they exist.
 */
export const inject = ['webServer', 'skills', 'sessions', 'workspaceRegistry']

/** Config the row may carry. */
export interface Config {
  readonly enabled?: boolean
  readonly dshHome?: string
  readonly agentsHome?: string
  readonly customSkillDirs?: readonly string[]
  /** Extra agent roots, ranked with the `custom` source. */
  readonly customAgentDirs?: readonly string[]
  /** Ceiling on the model-facing agent catalog, in characters. */
  readonly agentsPromptMaxChars?: number
  /** Subagent provider the delegation tool targets. Defaults to `spawn`. */
  readonly subagentProvider?: string
  /** Absolute delegation cap; omitted lets the host setting decide. */
  readonly delegateMaxDepth?: number
  /** The Claude Code home the `.claude/agents` roots read. Defaults to `~/.claude`. */
  readonly claudeHome?: string
  /** The global rules directory. Defaults to `<dshHome>/rules`. */
  readonly rulesHome?: string
  /** Ceiling on one injected rule frame, in UTF-8 bytes. */
  readonly rulesBudgetBytes?: number
  /** Retry backoff (ms) for refused official MCP mount switches. */
  readonly mcpMountRetryDelaysMs?: readonly number[]
  /**
   * How long (ms) an official mount switch may wait for the row stream to
   * confirm it before the reconciler stops waiting and retries within the
   * remaining budget. `0` waits forever; the default is 30000.
   */
  readonly mcpMountPendingTimeoutMs?: number
}

/** One row of the official MCP manager roster, only the fields read here. */
interface McpManagerRowLike {
  readonly name?: unknown
  readonly status?: { readonly state?: unknown } | undefined
}

/** The official MCP manager service (`ctx.mcpManager`). */
interface McpManagerServiceLike {
  list(): readonly McpManagerRowLike[]
}

/** Resolve a home directory with an environment fallback. */
function resolveHome(explicit: string | undefined, envName: string, folder: string): string {
  if (typeof explicit === 'string' && explicit !== '') return explicit
  const fromEnv = process.env[envName]
  if (typeof fromEnv === 'string' && fromEnv !== '') return fromEnv
  return path.join(homedir(), folder)
}

/** Build a readable message from an unknown thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Mount the skill manager.
 *
 * @param ctx - the host plugin context.
 * @param config - the row's configuration.
 */
export function apply(ctx: HostContext, config: Config = {}): void {
  if (config.enabled === false) return

  const dshHome = resolveHome(config.dshHome, 'DSH_HOME', '.dsh')
  const agentsHome = resolveHome(config.agentsHome, 'DSH_AGENTS_HOME', '.agents')

  const warn = (error: unknown): void => {
    try {
      ctx.logger?.warn(error)
    } catch {
      // Logging must never break a request.
    }
  }

  // ------------------------------------------------------------ shared state
  const store = new OverrideStore({ filePath: path.join(dshHome, STATE_DIR_NAME, OVERRIDE_FILE_NAME) })
  // `get` is synchronous, so the durable document must be in memory first; every
  // consumer awaits this barrier, and a reload picks up the previous generation.
  const storeReady = store.load().catch((error: unknown) => warn(`skill-manager: cannot load overrides: ${messageOf(error)}`))

  // The logical global switch and visible-workspace bookkeeping for MCP. The
  // official row switch is the mount control; this store keeps the plugin's
  // own global intent independent of it.
  const mcpGlobals = new McpGlobalStore({ filePath: path.join(dshHome, STATE_DIR_NAME, 'mcp-global.json') })
  const mcpGlobalsReady = mcpGlobals.load().catch((error: unknown) =>
    warn(`skill-manager: cannot load MCP global state: ${messageOf(error)}`),
  )

  // Preferences drive host decisions (the default workspace), so they load the
  // same way and never fail the request that needed them.
  const settingsStore = new SettingsStore({ filePath: path.join(dshHome, STATE_DIR_NAME, SETTINGS_FILE_NAME) })
  const settingsReady = settingsStore.load().catch((error: unknown) =>
    warn(`skill-manager: cannot load settings: ${messageOf(error)}`),
  )

  /**
   * Whether a feature module is switched on in the plugin's own settings.
   *
   * Module switches are the plugin's independent on/off configuration, so a
   * user can stop subagents, rules or skills without uninstalling the whole
   * bundle. The configuration is default-on, so a missing settings document
   * keeps every module working.
   */
  const moduleOn = (id: 'mcp' | 'agents' | 'skills' | 'rules'): boolean => settingsStore.get().modules[id] !== false

  // Every module toggle change is broadcast so the panel can react later.
  const notifyModuleChange = (): void => {
    try {
      ctx.emit('skills/change')
    } catch {
      // A stale panel costs a refresh, never the plugin.
    }
  }

  /** Custom skill roots: this plugin's own config plus live filesystem rows. */
  const customSkillDirs = (): string[] => {
    const collected = new Set<string>()
    for (const dir of config.customSkillDirs ?? []) {
      if (typeof dir === 'string' && dir.trim() !== '') collected.add(dir.trim())
    }
    const loader = getLoader(ctx)
    for (const entry of loader?.entries() ?? []) {
      if ((entry.name ?? entry.options?.name) !== '@deepseek-ai/dsh-skill-filesystem') continue
      const dirs = readEntryConfig(entry)?.['customSkillDirs']
      if (!Array.isArray(dirs)) continue
      for (const dir of dirs) if (typeof dir === 'string' && dir !== '') collected.add(dir)
    }
    return [...collected]
  }

  /** Resolution anchors tried for the bundled preset package. */
  const presetResolveBases = (): string[] => {
    const bases: string[] = []
    const push = (value: unknown): void => {
      if (typeof value === 'string' && value.trim() !== '') bases.push(value)
    }
    push(ctx.baseUrl)
    push(process.argv[1])
    push(path.join(process.cwd(), 'package.json'))
    const resources = (process as { resourcesPath?: unknown }).resourcesPath
    if (typeof resources === 'string' && resources !== '') {
      push(path.join(resources, 'app.asar', 'dsh', 'package.json'))
    }
    push(path.join(path.dirname(process.execPath), 'resources', 'app.asar', 'dsh', 'package.json'))
    return bases
  }

  /**
   * Built-in skill roots the harness composition contributes: the preset's
   * bundled skills directory and the filesystem provider's bundled root.
   *
   * Recomputed per read because loader entries change as presets mount; these
   * skills live in the preset's scoped tree, which an unscoped registry
   * snapshot cannot see, so they are scanned from disk as `builtin` rows.
   */
  const builtinSkillDirs = (): string[] =>
    resolveBuiltinSkillDirs({
      entries: getLoader(ctx)?.entries() ?? [],
      env: process.env,
      resolveBases: presetResolveBases(),
    })

  // ------------------------------------------------------------- workspaces
  /** Registered workspaces, in the GUI's display order. */
  const registryEntries = (): Array<{ root: string; name: string; id?: string }> => {
    const rows: Array<{ root: string; name: string; id?: string }> = []
    try {
      const environments = ctx.workspaceRegistry?.environments
      for (const workspace of ctx.workspaceRegistry?.list() ?? []) {
        // A workspace names no directory of its own since DSH 0.4.0: the main
        // directory of its default environment is where its Sessions start.
        // A workspace whose environment cannot be read is skipped rather than
        // taking the whole list (and the lifecycle) down with it.
        const environmentId = workspace.defaultEnvironmentId
        if (environments === undefined || typeof environmentId !== 'string' || environmentId === '') continue
        let root: string
        try {
          root = environments.mainDirectory(environmentId)
        } catch {
          continue
        }
        if (typeof root !== 'string' || root === '') continue
        rows.push({
          root,
          name: typeof workspace.title === 'string' && workspace.title !== '' ? workspace.title : path.basename(root),
          ...(typeof workspace.id === 'string' && workspace.id !== '' ? { id: workspace.id } : {}),
        })
      }
    } catch (error) {
      warn(`skill-manager: cannot list workspaces: ${messageOf(error)}`)
    }
    return rows
  }

  /**
   * The user's workspaces. The registry is the durable project list the GUI
   * shows, so it is the correct source: a workspace exists whether or not a
   * session is currently open in it. Sessions are only a supplement.
   */
  const listWorkspaces = (): Array<{ root: string; name: string; registered: boolean }> => {
    const rows: Array<{ root: string; name: string; registered: boolean }> = []
    const seen = new Set<string>()

    const push = (root: unknown, name: unknown, registered: boolean): void => {
      if (typeof root !== 'string' || root === '') return
      const key = normalizeWorkspaceRoot(root)
      if (seen.has(key)) return
      seen.add(key)
      rows.push({ root, name: typeof name === 'string' && name !== '' ? name : path.basename(root), registered })
    }

    // Registry rows come first: the GUI project list is what the picker offers,
    // and `registered` is what lets a deleted workspace actually disappear.
    for (const entry of registryEntries()) push(entry.root, entry.name, true)
    try {
      for (const session of ctx.sessions?.list() ?? []) push(session.header?.cwd, undefined, false)
    } catch {
      // Session enumeration is best effort; registry rows stand on their own.
    }
    return rows
  }

  /** Whether a directory still has a live session working in it. */
  const isLive = (workspaceRoot: string): boolean => {
    const wanted = canonicalWorkspaceRootSync(workspaceRoot)
    try {
      for (const session of ctx.sessions?.list() ?? []) {
        const cwd = session.header?.cwd
        if (typeof cwd !== 'string' || cwd === '') continue
        if (canonicalWorkspaceRootSync(cwd) === wanted) return true
      }
    } catch {
      // A composition without sessions vouches for nothing.
    }
    return false
  }

  /**
   * The cwd of the newest session, by its header's creation stamp.
   *
   * `SessionHeader` carries `createdAt` but no last-activity stamp, so this is
   * "the workspace of the most recently created session" -- deliberately not
   * called "most recently active".
   */
  const newestSessionCwd = (): string | null => {
    let best: { cwd: string; at: number } | null = null
    try {
      for (const session of ctx.sessions?.list() ?? []) {
        const cwd = session.header?.cwd
        const at = session.header?.createdAt
        if (typeof cwd !== 'string' || cwd === '') continue
        if (typeof at !== 'number' || !Number.isFinite(at)) continue
        if (best === null || at > best.at) best = { cwd, at }
      }
    } catch {
      // A composition without sessions simply has no "latest" hint.
    }
    return best?.cwd ?? null
  }

  /** Every directory a known session works in; used to defer deletion (O1). */
  const sessionCwds = (): readonly string[] => {
    const seen = new Set<string>()
    try {
      for (const session of ctx.sessions?.list() ?? []) {
        const cwd = session.header?.cwd
        if (typeof cwd === 'string' && cwd !== '') seen.add(cwd)
      }
    } catch {
      // A composition without sessions simply defers nothing.
    }
    return [...seen]
  }

  /** The workspace shown when a caller names none, following the settings rule. */
  const defaultWorkspace = (): string => {
    const chosen = chooseDefaultWorkspace({
      rule: settingsStore.get().workspaceRule,
      registry: registryEntries().map((entry) => entry.root),
      sessionCwd: newestSessionCwd(),
    })
    return chosen === null ? process.cwd() : path.resolve(chosen)
  }

  // --------------------------------------------------------- provider skills
  /** Every non-filesystem provider is stock harness capability, so it is builtin. */
  const providedRows = async (workspaceRoot: string): Promise<{ rows: readonly ProvidedRow[]; complete: boolean }> => {
    try {
      const snapshot = await ctx.skills.snapshot({ cwd: workspaceRoot })
      const rows: ProvidedRow[] = []
      for (const skill of snapshot.skills) {
        // Scanned from disk already, and our own shadow provider is derived state.
        if (skill.provider === 'filesystem' || skill.provider === 'skill-manager-overrides') continue
        rows.push({
          name: skill.name,
          description: skill.description,
          whenToUse: skill.whenToUse ?? null,
          path: skill.path ?? null,
          dir: skill.resourceBase?.kind === 'directory' ? skill.resourceBase.path : null,
          source: 'builtin',
          provider: skill.provider,
          modelInvocable: skill.invocation.modelInvocable,
          userInvocable: skill.invocation.userInvocable,
        })
      }
      return { rows, complete: snapshot.complete }
    } catch (error) {
      warn(`skill-manager: registry snapshot failed: ${messageOf(error)}`)
      return { rows: [], complete: false }
    }
  }

  // ----------------------------------------------------------------- roots
  /**
   * The global skill roots, in discovery order.
   *
   * The shadow provider needs the same list the scanner uses: a root configured
   * on this bundle row (or supplied by the filesystem plugin) is not in the
   * environment, so reading `DSH_HOME` there would miss it.
   */
  const skillHomes = (): readonly string[] =>
    resolveRoots({
      dshHome,
      agentsHome,
      customSkillDirs: customSkillDirs(),
      builtinSkillDirs: builtinSkillDirs(),
      workspaceRoot: null,
    }).map((spec) => spec.root)

  // ----------------------------------------------------- MCP workspace layer
  /**
   * The live MCP enforcement handle, once the `tools` service is available.
   * A composition without it cannot truthfully enforce the workspace layer;
   * the panel reads the status below and disables the layer instead of
   * offering switches that would do nothing.
   */
  let mcpEnforcement: McpEnforcementHandle | undefined
  let mcpMountReconciler: McpMountReconciler | undefined
  let mcpEnforcementStatus: McpEnforcementStatus = { available: false, reason: 'not-loaded' }

  /** Recompute every live Agent's MCP visibility mask. */
  const syncMcpEnforcement = (): void => {
    try {
      mcpEnforcement?.syncAll()
    } catch (error) {
      warn(`skill-manager: MCP workspace sync failed: ${messageOf(error)}`)
    }
  }

  /** Re-sync live Agents and the official mount state after an MCP change. */
  const syncMcpState = (): void => {
    syncMcpEnforcement()
    try {
      mcpMountReconciler?.reconcile()
    } catch (error) {
      warn(`skill-manager: MCP mount reconciliation failed: ${messageOf(error)}`)
    }
  }

  // --------------------------------------------------------------- catalog
  const lifecycleBase = createLifecycle({
    store,
    settings: settingsStore,
    registry: () =>
      registryEntries().map((entry) => ({
        root: entry.root,
        title: entry.name,
        ...(entry.id !== undefined ? { id: entry.id } : {}),
      })),
    sessionCwds,
    now: () => Date.now(),
    warn,
  })
  // Every lifecycle pass can retire, pause, restore or purge a workspace whose
  // only records are MCP overrides. Re-sync live Agents after each pass so a
  // paused workspace stops enforcing and a purged one drops its masks.
  const lifecycle: Lifecycle = {
    run: async () => {
      await lifecycleBase.run()
      syncMcpState()
    },
    decide: async (workspaceRoot, restore) => {
      await lifecycleBase.decide(workspaceRoot, restore)
      syncMcpState()
    },
    isPaused: (workspaceRoot) => lifecycleBase.isPaused(workspaceRoot),
    restorable: (workspaceRoot) => lifecycleBase.restorable(workspaceRoot),
  }

  /**
   * The first reconciliation pass.
   *
   * The provider awaits this so a workspace whose configuration is paused can
   * never be served before the restore state has been read.
   */
  const lifecycleReady = Promise.all([storeReady, settingsReady, mcpGlobalsReady])
    .then(() => lifecycle.run())
    .catch((error: unknown) => warn(`skill-manager: lifecycle failed: ${messageOf(error)}`))

  const cleanup = createCleanup({ store, settings: settingsStore, now: () => Date.now() })

  // Official manager rows supply the initial logical global state and the
  // server-name roster used to attribute `mcp__<server>__*` tools.
  const readMcpManagerRows = (): readonly McpManagerRowLike[] | undefined => {
    try {
      const manager = optionalService<McpManagerServiceLike>(ctx, 'mcpManager', (service) => {
        return typeof (service as Partial<McpManagerServiceLike>).list === 'function'
      })
      return manager?.list()
    } catch {
      return undefined
    }
  }
  const mcpManagerRows = (): readonly McpManagerRowLike[] => readMcpManagerRows() ?? []
  const mcpVisibility: McpVisibility = createMcpVisibility({
    overrides: store,
    globals: mcpGlobals,
    paused: (workspaceRoot) => lifecycle.isPaused(workspaceRoot),
    officialEnabled: (name) => {
      for (const row of mcpManagerRows()) {
        if (row.name === name) return row.status?.state !== 'disabled'
      }
      return undefined
    },
    serverNames: () => readMcpManagerRows()?.map((row) => row.name).filter((name): name is string => typeof name === 'string'),
    knownWorkspaces: () => registryEntries().map((entry) => entry.root),
  })

  /** Drop the current enforcement registration, if any. */
  const detachMcpEnforcement = (): void => {
    const handle = mcpEnforcement
    mcpEnforcement = undefined
    mcpEnforcementStatus = { available: false, reason: 'not-loaded' }
    try {
      handle?.dispose()
    } catch (error) {
      warn(`skill-manager: MCP workspace enforcement dispose failed: ${messageOf(error)}`)
    }
  }

  /** Register the guard and per-Agent masks against the `tools` service. */
  const attachMcpEnforcement = (context: HostContext): void => {
    detachMcpEnforcement()
    const tools = optionalService<McpToolsService>(context, 'tools', (service) => {
      const face = service as Partial<McpToolsService>
      return typeof face.guard === 'function' && typeof face.getAll === 'function'
    })
    if (tools === undefined) {
      mcpEnforcementStatus = { available: false, reason: 'no-tools' }
      return
    }
    const workingDirectory = getWorkingDirectory(context)
    if (workingDirectory === undefined) {
      mcpEnforcementStatus = { available: false, reason: 'no-working-directory' }
      return
    }
    if (typeof context.on !== 'function') {
      mcpEnforcementStatus = { available: false, reason: 'no-events' }
      return
    }
    const agents = optionalService<McpAgentsService>(context, 'agents', (service) => {
      const face = service as Partial<McpAgentsService>
      return typeof face.list === 'function' && typeof face.get === 'function'
    })
    try {
      mcpEnforcement = createMcpEnforcement({
        store,
        visibility: mcpVisibility,
        tools,
        workingDirectory,
        ...(agents === undefined ? {} : { agents }),
        ...(context.workspaceRegistry === undefined ? {} : { workspaceRegistry: context.workspaceRegistry }),
        on: (event, listener) => {
          const off = context.on?.(event, listener)
          return typeof off === 'function' ? off : () => undefined
        },
        warn: (message) => warn(message),
      })
      mcpEnforcementStatus = { available: true, reason: null }
    } catch (error) {
      warn(`skill-manager: MCP workspace enforcement unavailable: ${messageOf(error)}`)
      mcpEnforcement = undefined
      mcpEnforcementStatus = { available: false, reason: 'unsupported' }
    }
  }

  /** Drop the current mount reconciler, if any. */
  const detachMcpMount = (): void => {
    const reconciler = mcpMountReconciler
    mcpMountReconciler = undefined
    try {
      reconciler?.dispose()
    } catch (error) {
      warn(`skill-manager: MCP mount reconciliation dispose failed: ${messageOf(error)}`)
    }
  }

  let mountContext: HostContext | undefined
  let mountWanted = false
  /**
   * Attach the official-mount reconciler once both the connectors service and
   * the durable stores are ready. It keeps official rows mounted whenever the
   * logical global switch or a workspace enable needs an instance.
   */
  const tryAttachMcpMount = (): void => {
    if (!mountWanted || mountContext === undefined || mcpMountReconciler !== undefined) return
    const context = mountContext
    const connectors = optionalService<McpConnectorsHostFace>(context, 'connectors', (service) => {
      const face = service as Partial<McpConnectorsHostFace>
      return typeof face.watchServers === 'function' && typeof face.setServerEnabled === 'function'
    })
    if (connectors === undefined) return
    try {
      mcpMountReconciler = createMcpMountReconciler({
        connectors,
        visibility: mcpVisibility,
        globals: mcpGlobals,
        removeServers: (names) =>
          removeMcpServers(
            {
              store,
              removeGlobal: (name) => mcpGlobals.remove(name),
              warn,
            },
            names,
          ),
        ...(config.mcpMountRetryDelaysMs === undefined ? {} : { retryDelaysMs: config.mcpMountRetryDelaysMs }),
        ...(config.mcpMountPendingTimeoutMs === undefined ? {} : { pendingTimeoutMs: config.mcpMountPendingTimeoutMs }),
        onChanged: syncMcpState,
        warn: (message) => warn(message),
      })
    } catch (error) {
      warn(`skill-manager: MCP mount reconciliation unavailable: ${messageOf(error)}`)
      mcpMountReconciler = undefined
    }
  }
  void Promise.all([storeReady, mcpGlobalsReady])
    .then(() => tryAttachMcpMount())
    .catch(() => undefined)

  const catalog = createCatalog({
    dshHome,
    agentsHome,
    customSkillDirs,
    builtinSkillDirs,
    store,
    paused: (workspaceRoot) => lifecycle.isPaused(workspaceRoot),
    restorable: (workspaceRoot) => lifecycle.restorable(workspaceRoot),
    providedRows,
    listWorkspaces,
    isLive,
    warn,
  })

  // -------------------------------------------------------------- provider
  let provider: OverrideProviderHandle | null = null

  /**
   * Drop every discovery cache so the next read re-observes the filesystem.
   *
   * Two caches decide what a read returns, and they need different calls:
   *
   * - this plugin's provider is dropped by its own `control.invalidate()`, which
   *   is what `provider?.invalidate()` does;
   * - the skill registry's per-workspace candidate cache is only dropped inside
   *   its `invalidateCache()`, which bumps an internal revision; the
   *   `skills/change` emission only *notifies* observers and does not clear it.
   *
   * So a read that must show the truth calls both. Skipping the provider call is
   * exactly why a skill edited outside the panel stayed invisible and the refresh
   * button looked dead.
   *
   * Effect on a live session: this call makes the *panel* read the current state
   * immediately. It does not make a session that is already mid-turn pick the
   * change up: the model-facing catalog is published by the harness under its own
   * rules, so an existing conversation sees the new state only at a turn boundary
   * (the agent finishes, or the user interrupts and sends a new instruction), or
   * after a harness restart. New conversations always start from the current
   * state. Overrides live in memory, so none of this needs a file reload.
   */
  const invalidate = (): void => {
    try {
      provider?.invalidate()
    } catch (error) {
      warn(`skill-manager: invalidate failed: ${messageOf(error)}`)
    }
    try {
      ctx.emit('skills/change')
    } catch {
      // Provider invalidation above is the real signal.
    }
  }

  /**
   * Read one skill body for the shadow provider's enable direction.
   *
   * The registry rejects a candidate whose description is empty, so a missing or
   * blank description falls back to the skill name rather than to ''.
   */
  const readSkill = async (skillName: string, filePath: string): Promise<SkillBody | undefined> => {
    try {
      const { readFile } = await import('node:fs/promises')
      const parsed = parseFrontmatter(await readFile(filePath, 'utf8'))

      const rawDescription = parsed.data['description']
      const description = typeof rawDescription === 'string' && rawDescription.trim() !== ''
        ? rawDescription.trim()
        : skillName
      const rawWhenToUse = parsed.data['whenToUse'] ?? parsed.data['when-to-use']
      const whenToUse = typeof rawWhenToUse === 'string' && rawWhenToUse.trim() !== '' ? rawWhenToUse.trim() : undefined

      return { description, whenToUse, content: parsed.body, path: filePath }
    } catch (error) {
      warn(`skill-manager: cannot read '${skillName}' at ${filePath}: ${messageOf(error)}`)
      return undefined
    }
  }

  ctx.effect(() => {
    try {
      provider = registerOverrideProvider(
        { skills: ctx.skills },
        {
          store,
          readSkill,
          homes: skillHomes,
          paused: (workspaceRoot) => lifecycle.isPaused(workspaceRoot),
          ready: lifecycleReady,
          enabled: () => moduleOn('skills'),
          warn,
        },
      )
    } catch (error) {
      warn(`skill-manager: override provider registration failed: ${messageOf(error)}`)
      provider = null
    }
    return () => {
      try {
        provider?.dispose()
      } catch {
        // Disposing a failed registration is a no-op.
      }
      provider = null
    }
  }, 'skill-manager: override provider')

  // The MCP workspace layer needs the tools service, which may activate after
  // this plugin. Wait for it, then register the guard and per-Agent masks. A
  // composition without the tools or working-directory service leaves the
  // status unavailable so the panel can disable the layer honestly.
  const mcpInject = ctx.inject
  if (mcpInject === undefined) {
    ctx.effect(() => {
      attachMcpEnforcement(ctx)
      return () => detachMcpEnforcement()
    }, 'skill-manager: MCP workspace enforcement')
  } else {
    try {
      mcpInject.call(ctx, ['tools'], (child: HostContext) => {
        child.effect(() => {
          attachMcpEnforcement(child)
          return () => detachMcpEnforcement()
        }, 'skill-manager: MCP workspace enforcement')
      })
    } catch (error) {
      warn(`skill-manager: MCP workspace enforcement could not be wired: ${messageOf(error)}`)
      mcpEnforcementStatus = { available: false, reason: 'unsupported' }
    }
  }

  // The official Connectors host service owns the server rows and their mount
  // bit. Wait for it, then keep that mount bit in line with the logical
  // visibility state (a workspace-enabled server stays mounted even when the
  // logical global switch is off).
  const wireMcpMount = (context: HostContext): void => {
    context.effect(() => {
      mountContext = context
      mountWanted = true
      tryAttachMcpMount()
      return () => {
        mountWanted = false
        mountContext = undefined
        detachMcpMount()
      }
    }, 'skill-manager: MCP mount reconciliation')
  }
  const mcpConnectorsInject = ctx.inject
  if (mcpConnectorsInject === undefined) {
    wireMcpMount(ctx)
  } else {
    try {
      mcpConnectorsInject.call(ctx, ['connectors'], (child: HostContext) => {
        wireMcpMount(child)
      })
    } catch (error) {
      warn(`skill-manager: MCP mount reconciliation could not be wired: ${messageOf(error)}`)
    }
  }

  // The shell's workspace registry writes through its domain store, so this is
  // the reliable "a workspace was added, renamed or removed" signal. The catalog
  // cache and the model-facing roster are invalidated with it; the panel's own
  // picker is refreshed by the client, which has no registry event of its own.
  ctx.effect(() => {
    const off = ctx.on?.('domain/changed', (payload: unknown) => {
      const domain = (payload as { domain?: unknown } | null)?.domain
      if (domain !== 'workspace') return
      invalidate()
      // Reconcile immediately rather than waiting for the next panel read. The
      // retention clock must be stamped while the workspace is still absent: if
      // it is deleted and re-created within one polling interval, a lazily
      // reconciled registry never observes the gap and the restore question would
      // never be raised.
      void lifecycle.run()
    })
    return () => {
      if (typeof off === 'function') off()
    }
  }, 'skill-manager: workspace registry changes')

  // ------------------------------------------------------------------ agents
  /**
   * The agent module: cards on disk, the model-facing catalog and delegation.
   *
   * Nothing here is required for the skill manager to work, so every
   * piece is built defensively. A composition without `systemPrompt` has no
   * catalog, one without `subagents` cannot delegate, and both cases leave the
   * rest of this plugin exactly as it was. The catalog is a runtime context, so
   * the official system prompt is never touched.
   */
  const agentRoots = (workspaceRoot: string | null): AgentRootSpec[] =>
    resolveAgentRoots({
      dshHome,
      agentsHome,
      customAgentDirs: config.customAgentDirs ?? [],
      ...(config.claudeHome === undefined ? {} : { claudeHome: config.claudeHome }),
      workspaceRoot,
    })

  const agentCatalog = createAgentCatalog({
    roots: agentRoots,
    warn,
    overrides: store,
    paused: (workspaceRoot) => lifecycle.isPaused(workspaceRoot),
    enabled: () => moduleOn('agents'),
  })

  const agentStore = createAgentStore({
    catalog: agentCatalog,
    rootFor: (scope, workspaceRoot) => writableRootFor(scope, { dshHome, workspaceRoot }),
  })

  /** Flipped once the delegation tool is registered, so the panel can say so. */
  let delegationReady = false

  /**
   * Why delegation is off, if it is.
   *
   * Collected rather than only logged: a user whose delegation silently does not
   * work has no way to tell "no subagent service in this composition" from "the
   * tool failed to register", and those need different fixes.
   */
  const delegationNotes = new Set<string>()

  /** The workspace an assembling or delegating agent works in. */
  const workspaceOfSession = (session: unknown): string | null => {
    const workingDirectory = getWorkingDirectory(ctx)
    if (workingDirectory === undefined) return null
    try {
      return workingDirectory.get(session)
    } catch {
      return null
    }
  }

  const workspaceOfAgent = (context: PromptAssemblyContext): string | null =>
    context.agent === undefined ? null : workspaceOfSession(context.agent.session)

  // 1) The catalog the model may read: metadata only, never a prompt body, and
  //    never part of the official system prompt — the host frames this runtime
  //    context in `<system-reminder>` and records it as a user-role snapshot.
  const promptRegistry = getSystemPrompt(ctx)
  if (promptRegistry !== undefined) {
    ctx.effect(
      () => registerAgentCatalogContext(promptRegistry, {
        cachedFor: (workspaceRoot) => (moduleOn('agents') ? agentCatalog.cachedFor(workspaceRoot) : []),
        workspaceOf: workspaceOfAgent,
        fallbackWorkspace: defaultWorkspace,
        maxChars: config.agentsPromptMaxChars,
        template: () => settingsStore.get().agents.catalogPrompt,
        warn,
        ...(config.delegateMaxDepth === undefined ? {} : { maxDepth: config.delegateMaxDepth }),
      }),
      'skill-manager: agent catalog',
    )
  }

  // 2) The delegation tool: the only path a prompt body enters a child session.
  //    It waits for both services, because they may activate after this plugin.
  const inject = ctx.inject
  if (inject === undefined) {
    delegationNotes.add('this host context has no `inject`, so the delegate tool cannot wait for its services')
  } else {
    try {
      inject.call(ctx, ['tools', 'subagents'], (child: HostContext) => {
        const tools = optionalService<{ register(tool: unknown): () => void }>(
          child,
          'tools',
          (service) => typeof (service as { register?: unknown }).register === 'function',
        )
        const subagents = optionalService<SubagentsFace>(
          child,
          'subagents',
          (service) => typeof (service as SubagentsFace).startActivation === 'function',
        )
        if (tools === undefined) delegationNotes.add('no `tools` service is mounted')
        if (subagents === undefined) delegationNotes.add('no `subagents` service is mounted')
        if (tools === undefined || subagents === undefined) return

        child.effect(
          () => {
            if (!moduleOn('agents')) return () => undefined
            const definition = createDelegateTool({
              cardsFor: (workspaceRoot) => agentCatalog.cardsFor(workspaceRoot),
              bodyOf: (workspaceRoot, cardName) => agentCatalog.bodyOf(workspaceRoot, cardName),
              subagents,
              workspaceFor: (exec) => (exec.agent === undefined ? null : workspaceOfSession(exec.agent.session)),
              fallbackWorkspace: defaultWorkspace,
              injectionPrompt: () => settingsStore.get().agents.delegationPrompt,
              ...(config.subagentProvider === undefined ? {} : { providerName: config.subagentProvider }),
              ...(config.delegateMaxDepth === undefined ? {} : { maxDepth: config.delegateMaxDepth }),
            })
            try {
              const dispose = tools.register(definition)
              delegationReady = true
              // A later successful registration supersedes earlier failures; the
              // panel should only explain why delegation is off when it still is.
              delegationNotes.clear()
              return () => {
                delegationReady = false
                dispose()
              }
            } catch (error) {
              // A rejected registration is the one failure a user cannot see from
              // anywhere else, so it is recorded for the panel rather than only
              // logged.
              delegationNotes.add(`the delegate tool failed to register: ${messageOf(error)}`)
              warn(`skill-manager: delegate tool registration failed: ${messageOf(error)}`)
              return () => undefined
            }
          },
          'skill-manager: delegate tool',
        )
      })
    } catch (error) {
      delegationNotes.add(`the delegate tool could not be wired: ${messageOf(error)}`)
      warn(`skill-manager: delegation unavailable: ${messageOf(error)}`)
    }
  }

  // ------------------------------------------------------------------- rules
  /**
   * The global rules directory.
   *
   * It sits beside the skill and agent homes so a user who overrides `dshHome`
   * gets their rules from the same place as everything else this plugin reads.
   */
  const rulesHome = config.rulesHome !== undefined && config.rulesHome !== ''
    ? path.resolve(config.rulesHome)
    : process.env['DSH_RULES_HOME'] !== undefined && process.env['DSH_RULES_HOME'] !== ''
      ? path.resolve(process.env['DSH_RULES_HOME'])
      : path.join(dshHome, RULES_DIR_NAME)

  /**
   * The directory one agent works in.
   *
   * The working-directory service is authoritative; the session header is only a
   * fallback for a composition that has no such service, because a header
   * records where a session started, not where it works now.
   */
  const cwdOfAgent = (agent: unknown): string => {
    if (typeof agent !== 'object' || agent === null) return defaultWorkspace()
    const session = (agent as RuleAgentLike).session
    const fromService = session === undefined ? null : workspaceOfSession(session)
    if (fromService !== null && fromService !== '') return fromService
    const header = session?.header?.cwd
    return typeof header === 'string' && header !== '' ? header : defaultWorkspace()
  }

  const ruleInjector = createRuleInjector({
    globalDir: rulesHome,
    cwdOf: cwdOfAgent,
    enabled: () => moduleOn('rules'),
    overrideOf: (workspaceRoot, name) => store.get(workspaceRoot, ruleOverrideKey(name)),
    paused: (workspaceRoot) => lifecycle.isPaused(canonicalWorkspaceRootSync(workspaceRoot)),
    ...(config.rulesBudgetBytes === undefined ? {} : { budgetBytes: config.rulesBudgetBytes }),
    warn,
  })

  /**
   * Why injection is off, if it is.
   *
   * A user whose rules silently do nothing has no other way to tell "this
   * composition cannot inject" from "the rules are empty", and the two need
   * different fixes.
   */
  const injectionNotes = new Set<string>()

  /**
   * Why the loader tool is off, if it is.
   *
   * Kept apart from {@link injectionNotes} because the two answer different
   * questions: always-applied rules reach the model without the tool, so a
   * missing tool must never make the panel claim that no rule is injected.
   */
  const toolNotes = new Set<string>()

  /** Whether the pre-step listener is actually subscribed. */
  let ruleInjectionReady = false

  ctx.effect(() => {
    const listeners: Array<() => void> = []
    const subscribe = (
      event: string,
      listener: (...args: unknown[]) => void,
      options?: { prepend?: boolean },
    ): void => {
      try {
        const off = ctx.on?.(event, listener, options)
        if (typeof off === 'function') listeners.push(off)
      } catch (error) {
        warn(`skill-manager: cannot subscribe to '${event}': ${messageOf(error)}`)
        injectionNotes.add(`cannot subscribe to '${event}': ${messageOf(error)}`)
      }
    }

    // This listener only appends a message to the batch a step admits, so it
    // never has to run before another one to be correct: the frame is added
    // after the loop's own decision, and every other waterfall listener sees the
    // same batch it would have seen anyway.
    subscribe('agent/pre-step', (...args: unknown[]) => {
      const payload = args[0] as Parameters<typeof ruleInjector.preStep>[0] | undefined
      const next = args[1]
      // A waterfall listener that returns without calling `next()` ends the
      // chain, so an unexpected payload shape must still delegate.
      if (payload === undefined || typeof next !== 'function') {
        return typeof next === 'function' ? (next as () => Promise<unknown>)() : undefined
      }
      return ruleInjector.preStep(payload, next as () => Promise<never>)
    })
    subscribe('tools/result', (...args: unknown[]) => {
      const exec = args[0] as Parameters<typeof ruleInjector.toolResult>[0] | undefined
      const result = args[1] as { readonly isError?: boolean } | undefined
      if (exec === undefined || result === undefined) return
      ruleInjector.toolResult(exec, result)
    })
    subscribe('agent/disposed', (...args: unknown[]) => {
      const payload = args[0] as { readonly agent?: unknown } | undefined
      if (typeof payload?.agent === 'object' && payload.agent !== null) ruleInjector.forget(payload.agent)
    })

    // Only the step listener decides whether rules reach the model; the other
    // two merely refine what is in scope.
    ruleInjectionReady = ctx.on !== undefined && listeners.length > 0
    if (!ruleInjectionReady) {
      injectionNotes.add('this host context cannot subscribe to `agent/pre-step`, so rules are never injected')
    }

    return () => {
      ruleInjectionReady = false
      for (const off of listeners.splice(0)) off()
    }
  }, 'skill-manager: rule injection')

  /** Flipped once the loader tool is registered, so the panel can say so. */
  let rulesToolReady = false

  /**
   * The `tools` service that will own the loader tool, when it is mounted.
   *
   * The module switch can change after registration, so the tool is registered
   * and disposed with the switch rather than only with the plugin.
   */
  let ruleToolService: { register(tool: unknown): () => void } | undefined
  let disposeRuleTool: (() => void) | undefined

  /** Drop the registered loader tool, if any. */
  const dropRuleTool = (): void => {
    const dispose = disposeRuleTool
    disposeRuleTool = undefined
    rulesToolReady = false
    if (dispose === undefined) return
    try {
      dispose()
    } catch (error) {
      warn(`skill-manager: rule loader tool dispose failed: ${messageOf(error)}`)
    }
  }

  /** Bring the loader tool in line with the module switch and the `tools` service. */
  const syncRuleTool = (): void => {
    if (ruleToolService === undefined) return
    if (!moduleOn('rules')) {
      dropRuleTool()
      return
    }
    if (disposeRuleTool !== undefined) return
    const definition = createRulesLoadTool({
      loadFor: (agent, name) => ruleInjector.loadFor(agent, name),
      markLoaded: (agent, name) => ruleInjector.markLoaded(agent, name),
      availableFor: (agent) => ruleInjector.availableFor(agent),
      enabled: () => moduleOn('rules'),
    })
    try {
      const dispose = ruleToolService.register(definition)
      disposeRuleTool = dispose
      rulesToolReady = true
      toolNotes.clear()
    } catch (error) {
      toolNotes.add(`the rule loader tool failed to register: ${messageOf(error)}`)
      warn(`skill-manager: rule loader tool registration failed: ${messageOf(error)}`)
    }
  }

  /** The loader tool, which waits for `tools` because that service may activate later. */
  const ruleToolInject = ctx.inject
  if (ruleToolInject === undefined) {
    toolNotes.add('this host context has no `inject`, so the rule loader tool cannot wait for its services')
  } else {
    try {
      ruleToolInject.call(ctx, ['tools'], (child: HostContext) => {
        const tools = optionalService<{ register(tool: unknown): () => void }>(
          child,
          'tools',
          (service) => typeof (service as { register?: unknown }).register === 'function',
        )
        if (tools === undefined) {
          toolNotes.add('no `tools` service is mounted, so the model cannot load a smart or manual rule on demand')
          return
        }
        ruleToolService = tools
        child.effect(
          () => {
            syncRuleTool()
            return () => {
              ruleToolService = undefined
              dropRuleTool()
            }
          },
          'skill-manager: rule loader tool',
        )
      })
    } catch (error) {
      toolNotes.add(`the rule loader tool could not be wired: ${messageOf(error)}`)
      warn(`skill-manager: rule loader tool unavailable: ${messageOf(error)}`)
    }
  }

  // Settings changes emit `skills/change`; the module switch must take the
  // loader tool with it (and bring it back when switched on again).
  ctx.effect(() => {
    if (typeof ctx.on !== 'function') return () => undefined
    try {
      const off = ctx.on('skills/change', () => {
        syncRuleTool()
      })
      return () => {
        if (typeof off === 'function') off()
      }
    } catch (error) {
      warn(`skill-manager: cannot subscribe to 'skills/change' for the rule loader tool: ${messageOf(error)}`)
      return () => undefined
    }
  }, 'skill-manager: rule loader tool module switch')

  /** The rules in scope for one directory, read the way the model sees them. */
  const readRulesFor = (workspaceRoot: string, touchedPaths?: readonly string[]) =>
    readRules({
      globalDir: rulesHome,
      cwd: workspaceRoot,
      ...(touchedPaths === undefined ? {} : { touchedPaths }),
      overrideOf: (name) => store.get(workspaceRoot, ruleOverrideKey(name)),
      paused: lifecycle.isPaused(canonicalWorkspaceRootSync(workspaceRoot)),
    })

  /**
   * The directory one session works in, by session id.
   *
   * The mention menu asks for the rules of its own session, which is not
   * necessarily the workspace the panel is showing.
   */
  const cwdOfSessionId = (sessionId: string): string | null => {
    const agents = getAgents(ctx)
    if (agents === undefined) return null
    try {
      const agent = agents.get(sessionId)
      return agent?.session === undefined ? null : cwdOfAgent(agent)
    } catch {
      return null
    }
  }

  const ruleRoutes = createRuleRoutes({
    read: readRulesFor,
    defaultWorkspace,
    cwdOfSession: cwdOfSessionId,
    globalDir: rulesHome,
    overrides: store,
    lifecycle,
    storeFor: (workspaceRoot) =>
      createRuleStore({
        globalDir: rulesHome,
        workspaceRoot,
        read: async () => (await readRulesFor(workspaceRoot)).rules,
        readLayer: async (scopeDir) => (await readRulesFor(workspaceRoot, [scopeDir])).rules,
      }),
    enabled: () => moduleOn('rules'),
    injectionReady: () => ruleInjectionReady,
    injectionNotes: () => [...injectionNotes],
    loaderReady: () => rulesToolReady,
    loaderNotes: () => [...toolNotes],
    ...(config.rulesBudgetBytes === undefined ? {} : { budgetBytes: config.rulesBudgetBytes }),
    warn,
  })

  ctx.effect(() => {
    const routes = createRoutes({
      catalog,
      store,
      storeReady,
      settingsStore,
      settingsReady,
      lifecycle,
      cleanup,
      dshHome,
      agentsHome,
      defaultWorkspace,
      skillsEnabled: () => moduleOn('skills'),
      onSettingsChange: () => {
        notifyModuleChange()
        invalidate()
      },
      onMcpStateChanged: syncMcpState,
      invalidate,
      warn,
    })

    // The agent module owns its own table: a card
    // write must never touch a skill, and the cards live outside both stores.
    const agentRoutes = createAgentRoutes({
      catalog: agentCatalog,
      store: agentStore,
      delegationReady: () => delegationReady,
      delegationNotes: () => [...delegationNotes],
      defaultWorkspace,
      overrides: store,
      lifecycle,
      warn,
      enabled: () => moduleOn('agents'),
    })

    // The MCP workspace layer: only the `mcp:<name>` override records live
    // here; server rows and their switches stay with the official services.
    const mcpOverrideRoutes = createMcpOverrideRoutes({
      store,
      ready: lifecycleReady,
      lifecycle,
      defaultWorkspace,
      enforcement: () => ({
        ...mcpEnforcementStatus,
        visibilityDegraded: mcpEnforcement?.visibilityDegraded() ?? false,
      }),
      visibility: mcpVisibility,
      officialServerNames: () => mcpMountReconciler?.officialNames(),
      mountStatus: (name) => mcpMountReconciler?.status(name),
      clearMountNotice: (name) => mcpMountReconciler?.clearNotice(name),
      onChanged: syncMcpState,
      warn,
    })

    const disposers = [...routes, ...agentRoutes, ...ruleRoutes, ...mcpOverrideRoutes].map((route) =>
      ctx.webServer.register(route),
    )
    return () => {
      for (const dispose of disposers.splice(0)) dispose()
    }
  }, 'skill-manager: routes')
}

export default { name, inject, apply }
