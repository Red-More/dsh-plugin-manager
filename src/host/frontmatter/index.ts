/**
 * Public surface of the frontmatter module.
 *
 * @module dsh-plugin-manager/host/frontmatter
 */

export {
  isNestedBlock,
  parseFrontmatter,
  parseYamlBlock,
  splitKeyValue,
  type NestedBlock,
} from './parse.js'

export { frontmatterFields, frontmatterValueText } from './fields.js'

export {
  MODEL_INVOCATION_KEY,
  USER_INVOCATION_KEY,
  invocationOf,
  parseBoolean,
  serializeFrontmatter,
  withModelInvocation,
} from './serialize.js'
