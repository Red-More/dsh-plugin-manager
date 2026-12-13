/**
 * Public surface of the install module.
 *
 * Preparing a bundle (source-specific) and writing it (source-agnostic) are
 * separate steps so the writer has exactly one input shape.
 *
 * @module dsh-plugin-manager/host/install
 */

export {
  parseGithubUrl,
  prepareFromFolder,
  prepareFromGithub,
  prepareFromZip,
  type BundleFile,
  type GithubLocation,
  type PreparedBundle,
} from './sources.js'
export { destinationRoot, writeBundle, type InstallRequest, type InstallTarget } from './writer.js'
