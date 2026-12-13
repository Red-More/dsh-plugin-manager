/**
 * Public surface of the enablement module.
 *
 * @module dsh-plugin-manager/host/enablement
 */

export { decorateRow, resolveEnablement, type ResolveInput, type ResolvedEnablement } from './resolve.js'
export {
  registerOverrideProvider,
  type OverrideLocator,
  type OverrideProviderHandle,
  type OverrideProviderOptions,
} from './provider.js'
