/**
 * Public surface of the install module.
 *
 * Preparing a bundle (source-specific) and writing it (source-agnostic) are
 * separate steps so the writer has exactly one input shape. Scanning sits in
 * front of both: it is what lets one folder or archive install several skills.
 *
 * @module dsh-plugin-manager/host/install
 */

export {
  detectInGithub,
  detectInFolder,
  detectInZip,
  openFolderSource,
  openZipSource,
  parseGithubUrl,
  prepareFromFolder,
  prepareFromGithub,
  prepareFromZip,
  toSkillName,
  SKILL_FILE,
  type BundleFile,
  type GithubLocation,
  type PreparedBundle,
  type SkillSource,
  type SourceScan,
} from './sources.js'
export {
  destinationRoot,
  resolveDestination,
  writeBundle,
  type InstallDestination,
  type InstallRequest,
  type InstallTarget,
} from './writer.js'
