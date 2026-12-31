/**
 * Public surface of the scan module.
 *
 * @module dsh-plugin-manager/host/scan
 */

export { resolveProjectRoot, resolveRoots, type RootInput, type RootSpec } from './roots.js'
export {
  locateAgentPresetSkillsDir,
  readEntryConfig,
  resolveBuiltinSkillDirs,
  type BuiltinRootSources,
} from './builtin-roots.js'
export { describeError, scanRoot, type ScanResult } from './scan-root.js'
export { fromProvided, mergeRows, type MergeInput, type ProvidedRow } from './merge.js'
