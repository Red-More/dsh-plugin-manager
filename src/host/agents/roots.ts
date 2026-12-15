/**
 * Agent root resolution.
 *
 * A card's directory decides both its precedence and the panel's group, exactly
 * as it does for skills, so the table lives in one module the scanner and the UI
 * cannot disagree with.
 *
 * The `.claude/agents` roots are a compatibility path: they are read so an
 * existing Claude Code setup keeps working, ranked below the user's own DSH
 * convention, and never written back to.
 *
 * @module dsh-plugin-manager/host/agents/roots
 */

import { homedir } from 'node:os'
import path from 'node:path'
import {
  AGENT_SOURCE_CATEGORY,
  AGENT_SOURCE_RANK,
  type AgentCategory,
  type AgentSource,
} from '../../shared/agent-types.js'

/** One scannable agent root. */
export interface AgentRootSpec {
  readonly source: AgentSource
  readonly category: AgentCategory
  readonly rank: number
  readonly root: string
  readonly workspaceRoot: string | null
  /** Cards found here may be rewritten in place. */
  readonly writable: boolean
}

/** Inputs for resolving the root list. */
export interface AgentRootInput {
  readonly dshHome: string | null
  readonly agentsHome: string | null
  readonly customAgentDirs: readonly string[]
  /** The Claude Code home; defaults to `~/.claude`, injectable for tests. */
  readonly claudeHome?: string | null
  /** The workspace in view; its own agent folders rank first. */
  readonly workspaceRoot: string | null
}

/** Build one spec, deriving category and rank from the source table. */
function makeSpec(
  source: AgentSource,
  root: string,
  workspaceRoot: string | null,
  writable: boolean,
): AgentRootSpec {
  return {
    source,
    category: AGENT_SOURCE_CATEGORY[source],
    rank: AGENT_SOURCE_RANK[source],
    root: path.resolve(root),
    workspaceRoot,
    writable,
  }
}

/**
 * Resolve the ordered root list for one workspace.
 *
 * @param input - the configured homes and the workspace in view.
 * @returns the roots to scan, lowest rank first.
 */
export function resolveAgentRoots(input: AgentRootInput): AgentRootSpec[] {
  const specs: AgentRootSpec[] = []
  const seen = new Set<string>()

  const push = (spec: AgentRootSpec): void => {
    const key = `${spec.source}\u0000${spec.root}`
    if (seen.has(key)) return
    seen.add(key)
    specs.push(spec)
  }

  const claudeHome = input.claudeHome === undefined
    ? path.join(homedir(), '.claude')
    : input.claudeHome

  if (input.workspaceRoot !== null && input.workspaceRoot !== '') {
    push(makeSpec('workspace-dsh', path.join(input.workspaceRoot, '.dsh', 'agents'), input.workspaceRoot, true))
    push(makeSpec('workspace-agents', path.join(input.workspaceRoot, '.agents', 'agents'), input.workspaceRoot, true))
    push(makeSpec('workspace-claude', path.join(input.workspaceRoot, '.claude', 'agents'), input.workspaceRoot, false))
  }
  for (const dir of input.customAgentDirs) {
    if (typeof dir !== 'string' || dir.trim() === '') continue
    // A configured directory belongs to the user, but we cannot know whether it
    // is a checkout of another tool, so it is read-only from here.
    push(makeSpec('custom', dir.trim(), null, false))
  }
  if (input.dshHome !== null && input.dshHome !== '') {
    push(makeSpec('global-dsh', path.join(input.dshHome, 'agents'), null, true))
  }
  if (input.agentsHome !== null && input.agentsHome !== '') {
    push(makeSpec('global-agents', path.join(input.agentsHome, 'agents'), null, true))
  }
  if (claudeHome !== null && claudeHome !== '') {
    push(makeSpec('global-claude', path.join(claudeHome, 'agents'), null, false))
  }

  specs.sort((a, b) => a.rank - b.rank || a.root.localeCompare(b.root))
  return specs
}

/**
 * The root a freshly written card lands in.
 *
 * Writing is deliberately narrower than reading: new cards go into the user's
 * own DSH homes only, never into a `.claude` directory.
 *
 * @param scope - whether the card belongs to the workspace or the machine.
 * @param input - resolved homes and the workspace in view.
 * @returns the absolute directory, or null when no home is configured.
 */
export function writableRootFor(
  scope: AgentCategory,
  input: Pick<AgentRootInput, 'dshHome' | 'workspaceRoot'>,
): string | null {
  if (scope === 'workspace') {
    if (input.workspaceRoot === null || input.workspaceRoot === '') return null
    return path.join(input.workspaceRoot, '.dsh', 'agents')
  }
  if (input.dshHome === null || input.dshHome === '') return null
  return path.join(input.dshHome, 'agents')
}
