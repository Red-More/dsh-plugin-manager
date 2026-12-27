/**
 * Public surface of the rules module.
 *
 * @module dsh-plugin-manager/host/rules
 */

export { findRule, findRuleByPath, readRules, type LoadedRule, type RulesRead } from './catalog.js'
export {
  ancestorsOfTouched,
  chainOf,
  discoverRules,
  displayPathOf,
  findGitRoot,
  globalRulesIn,
  projectRulesIn,
  type RuleFileRef,
} from './discover.js'
export {
  createRuleInjector,
  ruleMessage,
  type PreStepPayload,
  type RuleInjector,
  type RuleInjectorDeps,
  type RuleUserMessage,
  type StepDecision,
  type ToolResultPayload,
} from './inject.js'
export { modeOf, parseRuleDocument, slugOfFile, type ParsedRule } from './parse.js'
export {
  RULES_INTRO,
  renderLoadedRule,
  renderRuleFrame,
  truncateUtf8,
  type RuleFrameEntry,
  type RuleFrameInput,
  type RuleFrameListed,
  type RuleFrameResult,
} from './render.js'
export { createRuleRoutes, type RuleRouteDeps } from './routes.js'
export {
  RuleStoreError,
  assertDraft,
  createRuleStore,
  saveFrontmatter,
  type RuleDraft,
  type RuleStore,
  type RuleStoreDeps,
  type RuleStoreErrorCode,
} from './store.js'
export {
  createRulesLoadTool,
  rulesLoadOutputSchema,
  rulesLoadParametersSchema,
  type RuleToolDeps,
  type RuleToolValue,
} from './tool.js'
