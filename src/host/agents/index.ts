/**
 * Public surface of the agent module.
 *
 * @module dsh-plugin-manager/host/agents
 */

export { createAgentCatalog, type AgentCatalog, type AgentCatalogDeps } from './catalog.js'
export { mergeAgentCards, routableCards, type MergedAgents } from './merge.js'
export {
  parseAgentDocument,
  parseModelRoute,
  sequenceLooksLost,
  stringList,
  type CardOrigin,
  type ParsedDocument,
} from './parse-card.js'
export {
  AGENT_CATALOG_CONTEXT,
  AGENT_CATALOG_CONTEXT_OFFSET,
  AGENT_CATALOG_CONTEXT_ORDER,
  registerAgentCatalogContext,
  renderCatalog,
  usableAgentCards,
  type CatalogContextDeps,
  type CatalogRenderOptions,
  type PromptAssemblyContext,
  type RuntimeContextFace,
} from './prompt.js'
export {
  resolveAgentRoots,
  writableRootFor,
  type AgentRootInput,
  type AgentRootSpec,
} from './roots.js'
export { scanAgentRoot, type AgentScanResult } from './scan.js'
export {
  createDelegateTool,
  renderRoleGuidance,
  type AgentFace,
  type DelegateDeps,
  type DelegateValue,
  type PromptBlock,
  type SubagentsFace,
  type ToolDefinitionFace,
  type ToolExecFace,
} from './tool.js'
export {
  AgentStoreError,
  createAgentStore,
  type AgentStore,
  type AgentStoreDeps,
  type AgentStoreErrorCode,
} from './store.js'
export {
  createAgentRoutes,
  type AgentRouteDeps,
} from './routes.js'
