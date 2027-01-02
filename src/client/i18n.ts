/**
 * UI dictionaries.
 *
 * Every visible string lives here so the components carry no copy. The two
 * dictionaries are typed against one key set, which makes a missing translation
 * a compile error rather than an English string leaking into a Chinese UI.
 *
 * @module dsh-plugin-manager/client/i18n
 */

/** Every translation key the UI uses. */
export type MessageKey =
  // entry and header
  | 'entry.label'
  | 'title'
  | 'stats.line'
  | 'refresh'
  | 'refreshing'
  | 'upload'
  // top tabs
  | 'tab.extensions'
  | 'tab.mcp'
  | 'tab.skills'
  | 'tab.agents'
  | 'tab.empty.extensions'
  | 'tab.empty.mcp'
  | 'tab.empty.agents'
  | 'tab.emptyHint'
  | 'tab.disabledHint'
  // search and filters
  | 'search.placeholder'
  | 'search.label'
  | 'search.clear'
  | 'scope.all'
  | 'scope.global'
  | 'scope.workspace'
  | 'scope.extension'
  | 'scope.builtin'
  | 'status.all'
  | 'status.enabled'
  | 'status.disabled'
  | 'status.label'
  | 'filter.scope'
  | 'workspace.label'
  | 'workspace.missing'
  // settings
  | 'settings.title'
  | 'settings.workspaceRule'
  | 'settings.workspaceRuleHint'
  | 'settings.rule.registryFirst'
  | 'settings.rule.registryFirstHint'
  | 'settings.rule.latestSession'
  | 'settings.rule.latestSessionHint'
  | 'settings.storageHint'
  | 'settings.loadFailed'
  | 'settings.saveFailed'
  | 'settings.notices'
  | 'settings.notices.on'
  | 'settings.notices.off'
  | 'settings.notices.hint'
  | 'settings.retention'
  | 'settings.retentionHint'
  | 'settings.retention.keep'
  | 'settings.retention.drop'
  | 'settings.retention.days'
  | 'settings.retention.custom'
  | 'settings.retention.preset'
  | 'settings.retention.forever'
  | 'settings.retention.dropHint'
  | 'settings.cleanup'
  | 'settings.cleanupHint'
  | 'settings.cleanup.loading'
  | 'settings.cleanup.failed'
  | 'settings.cleanup.missingRoots'
  | 'settings.cleanup.staleSkills'
  | 'settings.cleanup.retired'
  | 'settings.cleanup.retiredHint'
  | 'settings.cleanup.retiredEntry'
  | 'settings.cleanup.collapsed'
  | 'settings.cleanup.none'
  | 'settings.cleanup.run'
  | 'settings.cleanup.confirm'
  | 'settings.cleanup.confirmHint'
  | 'settings.cleanup.more'
  | 'settings.cleanup.done'
  | 'settings.timing'
  | 'settings.timing.live'
  | 'settings.timing.file'
  // install defaults
  | 'settings.install'
  | 'settings.installHint'
  | 'settings.install.global'
  | 'settings.install.workspace'
  | 'settings.install.home'
  | 'settings.install.mode'
  | 'settings.install.dsh'
  | 'settings.install.agents'
  | 'settings.install.copy'
  | 'settings.install.link'
  | 'settings.install.copyHint'
  | 'settings.install.linkHint'
  | 'settings.install.globalDefault'
  | 'settings.install.workspaceDefault'
  | 'settings.preview'
  | 'settings.previewHint'
  // notices
  | 'notice.disable.title'
  | 'notice.disable.global'
  | 'notice.disable.workspace'
  | 'notice.disable.hint'
  | 'notice.disable.ack'
  | 'notice.disable.silence'
  // restoring a retired workspace configuration
  | 'restore.title'
  | 'restore.body'
  | 'restore.hint'
  | 'restore.confirm'
  | 'restore.discard'
  | 'restore.banner'
  // groups and rows
  | 'group.workspace-dsh'
  | 'group.workspace-agents'
  | 'group.custom'
  | 'group.global-dsh'
  | 'group.global-agents'
  | 'group.builtin'
  | 'group.extension'
  | 'row.userOnlyTag'
  | 'row.userOnlyHint'
  | 'row.shadowedTag'
  | 'row.shadowedHint'
  | 'row.workspaceTag'
  | 'row.providerTag'
  | 'row.unavailableTag'
  | 'row.unavailableHint'
  | 'row.orphanedPill'
  | 'row.orphanedNote'
  | 'row.clearConfig'
  | 'row.clearConfigHint'
  | 'row.linkedTag'
  | 'row.linkedHint'
  | 'list.noDescription'
  | 'list.count'
  | 'list.incomplete'
  | 'list.warnings'
  | 'list.retry'
  | 'list.expand'
  | 'list.collapse'
  | 'list.error'
  | 'list.empty'
  | 'list.emptyFiltered'
  | 'list.clearFilters'
  // switch menu
  | 'switch.submenu'
  | 'split.enable'
  | 'split.enableWorkspace'
  | 'split.disable'
  | 'split.disableWorkspace'
  | 'statusPill.globalEnabled'
  | 'statusPill.globalDisabled'
  | 'statusPill.workspaceEnabled'
  | 'statusPill.workspaceDisabled'
  | 'reason.providerBacked'
  | 'reason.noFile'
  // row actions
  | 'action.more'
  | 'action.enableGlobal'
  | 'action.disableGlobal'
  | 'action.enableWorkspace'
  | 'action.disableWorkspace'
  | 'action.edit'
  | 'action.duplicate'
  | 'action.delete'
  // dialogs
  | 'upload.title'
  | 'upload.sourceGithub'
  | 'upload.sourceFolder'
  | 'upload.sourceZip'
  | 'upload.githubLabel'
  | 'upload.folderLabel'
  | 'upload.zipLabel'
  | 'upload.pickFolder'
  | 'upload.pickZip'
  | 'upload.folderPlaceholder'
  | 'upload.zipPlaceholder'
  | 'upload.zipEmpty'
  | 'upload.nameLabel'
  | 'upload.targetLabel'
  | 'upload.targetGlobal'
  | 'upload.targetWorkspace'
  | 'upload.homeLabel'
  | 'upload.homeDsh'
  | 'upload.homeAgents'
  | 'upload.resolvedGlobal'
  | 'upload.resolvedWorkspace'
  | 'upload.fromSettings'
  | 'upload.modeLabel'
  | 'upload.modeCopy'
  | 'upload.modeLink'
  | 'upload.modeCopyHint'
  | 'upload.modeLinkHint'
  | 'upload.modeLinkFallback'
  | 'upload.detected'
  | 'upload.detectedFiles'
  | 'upload.detectFailed'
  | 'upload.detectRetry'
  | 'upload.itemsLabel'
  | 'upload.installAll'
  | 'upload.declaredName'
  | 'upload.selectedCount'
  | 'upload.selectAll'
  | 'upload.selectInvert'
  | 'upload.selectRow'
  | 'upload.selectHint'
  | 'upload.submit'
  | 'upload.submitting'
  | 'upload.result'
  | 'upload.skipped'
  | 'upload.warnings'
  | 'create.title'
  | 'create.description'
  | 'create.whenToUse'
  | 'create.content'
  | 'create.submit'
  | 'edit.title'
  | 'edit.submit'
  | 'delete.title'
  | 'delete.confirm'
  | 'delete.confirmLinked'
  | 'common.cancel'
  | 'common.close'
  | 'common.confirm'
  | 'common.nameInvalid'
  | 'browse'
  | 'browse.title'
  | 'browse.up'
  | 'browse.choose'
  | 'browse.empty'
  | 'browse.loading'
  | 'agents.intro'
  | 'agents.noDelegation'
  | 'agents.empty'
  | 'agents.emptyHint'
  | 'agents.new'
  | 'agents.groupWorkspace'
  | 'agents.groupGlobal'
  | 'agents.groupCustom'
  | 'agents.shadowedTag'
  | 'agents.shadowedCount'
  | 'agents.warningsTitle'
  | 'agents.shadowedHint'
  | 'agents.teamTag'
  | 'agents.disabledTag'
  | 'agents.readonlyTag'
  | 'agents.readonlyHint'
  | 'agents.modelTag'
  | 'agents.bodySize'
  | 'agents.preview'
  | 'agents.edit'
  | 'agents.copy'
  | 'agents.delete'
  | 'agents.delete.title'
  | 'agents.delete.confirm'
  | 'agents.copied'
  | 'agents.deleted'
  | 'agents.saved'
  | 'agents.disclaimer.tools'
  | 'agents.disclaimer.notSystem'
  | 'agents.disclaimer.mcp'
  | 'agents.loadFailed'
  | 'agents.dialogNew'
  | 'agents.dialogEdit'
  | 'agents.fieldName'
  | 'agents.fieldNameHint'
  | 'agents.fieldDescription'
  | 'agents.fieldDescriptionHint'
  | 'agents.fieldWhenToUse'
  | 'agents.fieldModel'
  | 'agents.fieldModelHint'
  | 'agents.fieldTeam'
  | 'agents.fieldMembers'
  | 'agents.fieldMembersHint'
  | 'agents.fieldBody'
  | 'agents.fieldBodyHint'
  | 'agents.fieldScope'
  | 'agents.scopeWorkspace'
  | 'agents.scopeGlobal'
  | 'agents.bodyPreviewTitle'
  | 'agents.title'
  | 'agents.stats.line'
  | 'agents.emptyFiltered'
  | 'agents.bodySizeHint'
  | 'agents.infoLabel'
  | 'settings.agents'
  | 'settings.agents.hint'
  | 'settings.agents.behavior'
  | 'settings.agents.catalogPrompt'
  | 'settings.agents.catalogPromptHint'
  | 'settings.agents.delegationPrompt'
  | 'settings.agents.delegationPromptHint'
  | 'settings.agents.reset'
  | 'settings.agents.resetHint'
  | 'settings.agents.invalidEmpty'
  | 'settings.agents.invalidPlaceholder'
  | 'settings.agents.invalidTooLong'
  | 'modules.section'
  | 'modules.title'
  | 'modules.hint'
  | 'modules.mcp'
  | 'modules.agents'
  | 'modules.skills'
  | 'modules.mcpHint'
  | 'modules.agentsHint'
  | 'modules.skillsHint'
  | 'modules.enabled'
  | 'modules.disabled'
  | 'modules.toggleOn'
  | 'modules.toggleOff'
  | 'modules.manage'
  | 'modules.openPanel'
  | 'modules.loading'
  | 'modules.loadFailed'
  | 'modules.saveFailed'
  | 'modules.status.enabled'
  | 'modules.status.disabled'
  | 'modules.moduleDisabledHint'
  | 'modules.mcpEmpty'
  | 'modules.agentsEmpty'
  | 'modules.skillsEmpty'
  | 'modules.columns.name'
  | 'modules.columns.status'
  | 'modules.columns.action'
  // ---- MCP module --------------------------------------------------------
  | 'mcp.title'
  | 'mcp.global.enable'
  | 'mcp.global.disable'
  | 'mcp.global.enabledHint'
  | 'mcp.global.disabledHint'
  | 'mcp.global.confirmDisableTitle'
  | 'mcp.global.confirmDisableBody'
  | 'mcp.workspace.clear'
  | 'mcp.workspace.clearTitle'
  | 'mcp.workspace.clearBody'
  | 'mcp.workspace.enabledHint'
  | 'mcp.workspace.disabledHint'
  | 'mcp.workspace.info'
  | 'mcp.row.workspaceTagHint'
  | 'mcp.add'
  | 'mcp.addGlobal'
  | 'mcp.addWorkspace'
  | 'mcp.stats.line'
  | 'mcp.scope.all'
  | 'mcp.scope.global'
  | 'mcp.scope.workspace'
  | 'mcp.transport.stdio'
  | 'mcp.transport.http'
  | 'mcp.row.workspaceTag'
  | 'mcp.row.lazyTag'
  | 'mcp.row.lazyHint'
  | 'mcp.row.noDescription'
  | 'mcp.row.pausedPill'
  | 'mcp.row.profileTag'
  | 'mcp.row.profileHint'
  | 'mcp.statusPill.profile'
  | 'mcp.split.enable'
  | 'mcp.split.disable'
  | 'mcp.split.enableWorkspace'
  | 'mcp.split.disableWorkspace'
  | 'mcp.statusPill.globalEnabled'
  | 'mcp.statusPill.globalDisabled'
  | 'mcp.statusPill.workspaceEnabled'
  | 'mcp.statusPill.workspaceDisabled'
  | 'mcp.action.enableGlobal'
  | 'mcp.action.disableGlobal'
  | 'mcp.action.enableWorkspace'
  | 'mcp.action.enableWorkspaceOnly'
  | 'mcp.action.disableWorkspace'
  | 'mcp.action.test'
  | 'mcp.action.reconnect'
  | 'mcp.reason.failed'
  | 'mcp.reason.paused'
  | 'mcp.reason.unsupported'
  | 'mcp.reason.notRunning'
  | 'mcp.runtime.connected'
  | 'mcp.runtime.connecting'
  | 'mcp.runtime.reconnecting'
  | 'mcp.runtime.failed'
  | 'mcp.runtime.waiting'
  | 'mcp.runtime.disabled'
  | 'mcp.runtime.unknown'
  | 'mcp.runtime.toolCount'
  | 'mcp.timing.title'
  | 'mcp.timing.live'
  | 'mcp.timing.scope'
  | 'mcp.list.unavailable'
  | 'mcp.list.empty'
  | 'mcp.list.emptyHint'
  | 'mcp.list.emptyFiltered'
  | 'mcp.form.create'
  | 'mcp.form.edit'
  | 'mcp.form.name'
  | 'mcp.form.nameHint'
  | 'mcp.form.description'
  | 'mcp.form.descriptionHint'
  | 'mcp.form.transport'
  | 'mcp.form.stdio'
  | 'mcp.form.http'
  | 'mcp.form.command'
  | 'mcp.form.commandHint'
  | 'mcp.form.args'
  | 'mcp.form.argsHint'
  | 'mcp.form.env'
  | 'mcp.form.envAdd'
  | 'mcp.form.envHint'
  | 'mcp.form.templateHint'
  | 'mcp.form.cwd'
  | 'mcp.form.cwdHint'
  | 'mcp.form.url'
  | 'mcp.form.headers'
  | 'mcp.form.headersAdd'
  | 'mcp.form.headersHint'
  | 'mcp.form.auth'
  | 'mcp.form.authNone'
  | 'mcp.form.authToken'
  | 'mcp.form.authOAuth'
  | 'mcp.form.token'
  | 'mcp.form.tokenHint'
  | 'mcp.form.tokenRefPreview'
  | 'mcp.form.clientId'
  | 'mcp.form.oauthScope'
  | 'mcp.form.toolLoading'
  | 'mcp.form.toolLoadingEager'
  | 'mcp.form.toolLoadingLazy'
  | 'mcp.form.toolLoadingLazyHint'
  | 'mcp.form.rowKey'
  | 'mcp.form.rowValue'
  | 'mcp.form.rowSecret'
  | 'mcp.form.rowSecretPlaceholder'
  | 'mcp.form.rowRemove'
  | 'mcp.form.scope'
  | 'mcp.form.scopeGlobal'
  | 'mcp.form.scopeWorkspace'
  | 'mcp.form.scopeWorkspaceHint'
  | 'mcp.form.problem.name'
  | 'mcp.form.problem.nameTaken'
  | 'mcp.form.problem.command'
  | 'mcp.form.problem.url'
  | 'mcp.form.problem.urlInvalid'
  | 'mcp.form.problem.token'
  | 'mcp.form.problem.rowKey'
  | 'mcp.form.save'
  | 'mcp.form.saving'
  | 'mcp.form.test'
  | 'mcp.form.testing'
  | 'mcp.form.testOk'
  | 'mcp.form.testTools'
  | 'mcp.form.testTruncated'
  | 'mcp.form.testFailed'
  | 'mcp.form.riskTitle'
  | 'mcp.form.riskBody'
  | 'mcp.form.riskAck'
  | 'mcp.form.riskConfirm'
  | 'mcp.delete.title'
  | 'mcp.delete.body'
  | 'mcp.delete.keepConfig'
  // ---- MCP official-sync UI ----------------------------------------------
  | 'mcp.subtitle'
  | 'mcp.addServer'
  | 'mcp.refresh'
  | 'mcp.retry'
  | 'mcp.sync.live'
  | 'mcp.sync.loading'
  | 'mcp.sync.loadingShort'
  | 'mcp.sync.unavailableTitle'
  | 'mcp.sync.unavailableHint'
  | 'mcp.sync.unavailableHost'
  | 'mcp.sync.streamError'
  | 'mcp.sync.streamErrorGeneric'
  | 'mcp.sync.runtimeError'
  | 'mcp.sync.managerUnavailable'
  | 'mcp.sync.conflict'
  | 'mcp.sync.refused'
  | 'mcp.sync.errorAction'
  | 'mcp.row.state.on'
  | 'mcp.row.state.off'
  | 'mcp.row.state.failed'
  | 'mcp.row.state.gone'
  | 'mcp.row.inheritedTag'
  | 'mcp.row.inheritedHint'
  | 'mcp.row.unreadableTag'
  | 'mcp.row.unreadableHint'
  | 'mcp.row.failed'
  | 'mcp.row.editHint'
  | 'mcp.row.editLabel'
  | 'mcp.row.enableLabel'
  | 'mcp.row.probeDisabledOn'
  | 'mcp.row.probeDisabledManager'
  | 'mcp.row.restart'
  | 'mcp.row.restarting'
  | 'mcp.row.restartDisabled'
  | 'mcp.runtime.closed'
  | 'mcp.runtime.waitingCredentials'
  | 'mcp.runtime.waitingAuthorization'
  | 'mcp.runtime.reconnectingDetail'
  | 'mcp.runtime.cleanupUnconfirmed'
  | 'mcp.probe.running'
  | 'mcp.probe.passed'
  | 'mcp.probe.passedTruncated'
  | 'mcp.probe.failed'
  | 'mcp.editor.addTitle'
  | 'mcp.editor.editTitle'
  | 'mcp.editor.back'
  | 'mcp.editor.gone'
  | 'mcp.editor.unreadable'
  | 'mcp.editor.externalChanged'
  | 'mcp.editor.reloadOfficial'
  | 'mcp.editor.mode.label'
  | 'mcp.editor.mode.json'
  | 'mcp.editor.mode.form'
  | 'mcp.editor.jsonLabel'
  | 'mcp.editor.jsonHint'
  | 'mcp.editor.jsonTemplateHint'
  | 'mcp.editor.format'
  | 'mcp.editor.examples'
  | 'mcp.editor.example.stdio'
  | 'mcp.editor.example.http'
  | 'mcp.editor.example.oauth'
  | 'mcp.editor.useExample'
  | 'mcp.editor.secretsTitle'
  | 'mcp.editor.secretsHint'
  | 'mcp.editor.secretStored'
  | 'mcp.editor.secretRequired'
  | 'mcp.editor.secretPlaceholderStored'
  | 'mcp.editor.secretPlaceholderNew'
  | 'mcp.editor.secretRef'
  | 'mcp.editor.secretKindEnv'
  | 'mcp.editor.secretKindHeader'
  | 'mcp.editor.secretKindToken'
  | 'mcp.editor.preservedHint'
  | 'mcp.editor.fixJsonFirst'
  | 'mcp.editor.notReady'
  | 'mcp.editor.saveBlockedStale'
  | 'mcp.editor.probeDirty'
  | 'mcp.editor.delete'
  | 'mcp.editor.newProbeHint'
  | 'mcp.form.nameFixed'
  | 'mcp.form.argsAdd'
  | 'mcp.form.argLabel'
  | 'mcp.form.storedSecret'
  | 'mcp.form.secretValue'
  | 'mcp.form.tokenPlaceholder'
  | 'mcp.form.riskEnableBody'
  | 'mcp.form.riskEnableConfirm'
  | 'mcp.delete.confirm'
  | 'mcp.problem.at'
  | 'mcp.problem.name-invalid'
  | 'mcp.problem.name-taken'
  | 'mcp.problem.url-invalid'
  | 'mcp.problem.command-missing'
  | 'mcp.problem.token-missing'
  | 'mcp.problem.row-key-missing'
  | 'mcp.problem.row-key-duplicate'
  | 'mcp.problem.row-key-reserved'
  | 'mcp.problem.row-secret-missing'
  | 'mcp.problem.authorization-header'
  | 'mcp.problem.name-oauth'
  | 'mcp.problem.rename'
  | 'mcp.problem.ref-shared'
  | 'mcp.problem.oauth-key-shared'
  | 'mcp.problem.secret-ref-new'
  | 'mcp.problem.secret-value-missing'
  | 'mcp.problem.json-empty'
  | 'mcp.problem.json-too-long'
  | 'mcp.problem.json-shape'
  | 'mcp.problem.json-type'
  | 'mcp.problem.json-missing'
  | 'mcp.problem.transport'
  | 'mcp.problem.enabled'
  | 'mcp.problem.other-transport'
  | 'mcp.problem.preserved-new'
  | 'mcp.problem.preserved-change'
  | 'mcp.problem.preserved-missing'
  | 'mcp.problem.oauth-field'
  | 'mcp.problem.oauth-key'
  | 'mcp.problem.oauth-header-conflict'
  | 'mcp.problem.expression'
  | 'mcp.problem.template'
  | 'mcp.problem.syntax-unexpected-token'
  | 'mcp.problem.syntax-unterminated-string'
  | 'mcp.problem.syntax-invalid-escape'
  | 'mcp.problem.syntax-invalid-number'
  | 'mcp.problem.syntax-unexpected-end'
  | 'mcp.problem.syntax-trailing'
  | 'mcp.problem.syntax-duplicate-key'
  | 'mcp.problem.syntax-control-char'
  | 'mcp.problem.syntax-too-deep'
  // MCP workspace layer
  | 'mcp.workspace.hint'
  | 'mcp.split.clearOverride'
  | 'mcp.action.clearOverride'
  | 'mcp.reason.globalDisabled'
  | 'mcp.reason.enforcementUnavailable'
  | 'mcp.reason.workspaceUnavailable'
  | 'mcp.statusPill.effectiveEnabled'
  | 'mcp.statusPill.effectiveDisabled'
  | 'mcp.statusPill.overrideEnabled'
  | 'mcp.statusPill.overrideDisabled'
  | 'mcp.statusPill.overrideIneffective'
  | 'mcp.override.ineffectiveHint'
  | 'mcp.overrides.error'
  | 'mcp.overrides.pausedBanner'
  | 'mcp.overrides.orphans'
  | 'mcp.overrides.clearOrphans'
  | 'mcp.enforcement.unavailable'
  | 'mcp.enforcement.degraded'
  | 'mcp.workspace.infoLabel'
  | 'mcp.row.heldForWorkspace'
  | 'mcp.row.heldForWorkspaceHint'
  | 'mcp.row.mountSyncing'
  | 'mcp.row.mountError'
  | 'mcp.row.mountNoticeReverted'
  | 'mcp.row.mountNoticeAdopted'
  // the side-preview detail page
  | 'detail.back'
  | 'detail.backHint'
  | 'detail.switchView'
  | 'detail.switchHint'
  | 'detail.mode.side'
  | 'detail.mode.sideHint'
  | 'detail.mode.modal'
  | 'detail.mode.modalHint'
  | 'detail.mode.full'
  | 'detail.mode.fullHint'
  | 'detail.layering.squeeze'
  | 'detail.layering.squeezeHint'
  | 'detail.layering.overlay'
  | 'detail.layering.overlayHint'
  | 'detail.openHint'
  | 'detail.tabsLabel'
  | 'detail.tab.description'
  | 'detail.tab.metadata'
  | 'detail.tab.model'
  | 'detail.tab.extension'
  | 'detail.row.description'
  | 'detail.row.whenToUse'
  | 'detail.row.invocation'
  | 'detail.row.modelInvocation'
  | 'detail.row.scope'
  | 'detail.row.globalState'
  | 'detail.row.workspaceOverride'
  | 'detail.row.sourceRoot'
  | 'detail.row.provider'
  | 'detail.row.path'
  | 'detail.row.model'
  | 'detail.row.extension'
  | 'detail.state.enabled'
  | 'detail.state.disabled'
  | 'detail.state.workspaceEnabled'
  | 'detail.state.workspaceDisabled'
  | 'detail.override.enabled'
  | 'detail.override.disabled'
  | 'detail.override.none'
  | 'detail.invocation.both'
  | 'detail.invocation.manualOnly'
  | 'detail.invocation.none'
  | 'detail.modelHint'
  | 'detail.extensionHint'
  | 'detail.meta.title'
  | 'detail.meta.empty'
  | 'detail.meta.loading'
  | 'detail.meta.unavailable'
  | 'detail.meta.expand'
  | 'detail.meta.collapse'
  | 'detail.body'
  | 'detail.edit'
  | 'detail.editHint'
  | 'detail.save'
  | 'detail.saving'
  | 'detail.bodyLoading'
  | 'detail.bodyFailed'
  | 'detail.bodyEmpty'
  | 'detail.saveFailed'
  | 'detail.readOnlyOrphaned'
  | 'detail.readOnlyProvider'
  | 'detail.readOnlyLinked'
  | 'detail.readOnlyNoFile'
  // rules module
  | 'tab.rules'
  | 'tab.empty.rules'
  | 'rules.title'
  | 'rules.new'
  | 'rules.stats.line'
  | 'rules.search.placeholder'
  | 'rules.search.label'
  | 'rules.filter.mode'
  | 'rules.filter.all'
  | 'rules.mode.always'
  | 'rules.mode.smart'
  | 'rules.mode.manual'
  | 'rules.mode.alwaysHint'
  | 'rules.mode.smartHint'
  | 'rules.mode.manualHint'
  | 'rules.injected.always'
  | 'rules.injected.smart'
  | 'rules.injected.manual'
  | 'rules.groupGlobal'
  | 'rules.groupProject'
  | 'rules.groupGlobalHint'
  | 'rules.groupProjectHint'
  | 'rules.groupLayer'
  | 'rules.groupLayerNamed'
  | 'rules.addGlobal'
  | 'rules.addProject'
  | 'rules.intro'
  | 'rules.info.title'
  | 'rules.emptyHint'
  | 'rules.activation.chain'
  | 'rules.activation.touched'
  | 'rules.activation.touchedHint'
  | 'rules.activation.touchedLong'
  | 'rules.duplicateTag'
  | 'rules.duplicateHint'
  | 'rules.invalidTag'
  | 'rules.invalidHint'
  | 'rules.shadowedTag'
  | 'rules.shadowedHint'
  | 'rules.linkedTag'
  | 'rules.linkedHint'
  | 'rules.readonlyTag'
  | 'rules.readonlyHint'
  | 'rules.noDescription'
  | 'rules.bytesHint'
  | 'rules.preview'
  | 'rules.detail.mention'
  | 'rules.detail.mode'
  | 'rules.detail.injected'
  | 'rules.detail.description'
  | 'rules.detail.activation'
  | 'rules.detail.path'
  | 'rules.detail.size'
  | 'rules.detail.duplicate'
  | 'rules.detail.enabled'
  | 'rules.detail.problem'
  | 'rules.detail.shadowed'
  | 'rules.detail.frontmatter'
  | 'rules.detail.body'
  | 'rules.detail.bodyEmpty'
  | 'rules.loadFailed'
  | 'rules.empty'
  | 'rules.emptyFiltered'
  | 'rules.clearFilters'
  | 'rules.budget'
  | 'rules.budgetHint'
  | 'rules.injectionOff'
  | 'rules.loaderOff'
  | 'rules.warningsTitle'
  | 'rules.dialogNew'
  | 'rules.dialogEdit'
  | 'rules.fieldName'
  | 'rules.fieldNameHint'
  | 'rules.fieldMode'
  | 'rules.fieldDescription'
  | 'rules.fieldDescriptionHint'
  | 'rules.descriptionRequired'
  | 'rules.nameTaken'
  | 'rules.globalModeHint'
  | 'rules.advanced'
  | 'rules.fieldFrontmatter'
  | 'rules.fieldFrontmatterHint'
  | 'rules.alwaysApplyInvalid'
  | 'rules.frontmatterNameMismatch'
  | 'rules.fieldScope'
  | 'rules.scopeProject'
  | 'rules.scopeGlobal'
  | 'rules.scopeProjectHint'
  | 'rules.scopeGlobalHint'
  | 'rules.fieldBody'
  | 'rules.fieldBodyHint'
  | 'rules.bodyTooLarge'
  | 'rules.delete.title'
  | 'rules.delete.confirm'
  | 'rules.delete.trash'
  | 'rules.saved'
  | 'rules.deleted'
  | 'rules.action.enableGlobal'
  | 'rules.action.disableGlobal'
  | 'rules.action.enableWorkspace'
  | 'rules.action.disableWorkspace'
  | 'rules.disclaimer.scope'
  | 'rules.disclaimer.mention'
  | 'rules.disclaimer.notSystem'
  | 'modules.rules'
  | 'modules.rulesHint'
  | 'modules.rulesEmpty'

/** One dictionary: every key, no gaps. */
export type Dictionary = { readonly [K in MessageKey]: string }

/** Chinese copy. */
export const zh: Dictionary = {
  'entry.label': '插件管理',
  title: '技能',
  'stats.line': '技能总数 {total} · 已启用 {enabled} · 已禁用 {disabled}',
  refresh: '刷新',
  refreshing: '刷新中',
  upload: '上传',

  'tab.extensions': '拓展',
  'tab.mcp': 'MCP',
  'tab.skills': '技能',
  'tab.agents': '智能体',
  'tab.empty.extensions': '暂不支持第三方插件包',
  'tab.empty.mcp': 'MCP 模块在当前设置中已关闭',
  'tab.empty.agents': '智能体请在会话的预设中管理',
  'tab.emptyHint': '该入口暂无可管理的内容。',
  'tab.disabledHint': '该模块已在「设置 → 模块管理」中关闭',

  'search.placeholder': '搜索名称或描述',
  'search.label': '搜索技能',
  'search.clear': '清空搜索',
  'scope.all': '全部',
  'scope.global': '全局',
  'scope.workspace': '工作区',
  'scope.extension': '拓展',
  'scope.builtin': '内置',
  'status.all': '全部',
  'status.enabled': '已启用',
  'status.disabled': '已禁用',
  'status.label': '状态筛选',
  'filter.scope': '来源筛选',
  'workspace.label': '工作区',
  'workspace.missing': '目录不存在',

  'settings.title': '设置',
  'settings.workspaceRule': '初始工作区',
  'settings.workspaceRuleHint': '面板会先恢复上次停留的工作区；只有在没有记录时（首次使用，或原工作区已不存在），才按下面的规则选择。',
  'settings.rule.registryFirst': '第一个工作区',
  'settings.rule.registryFirstHint': '按 GUI 工作区列表的显示顺序取第一个。',
  'settings.rule.latestSession': '最近会话的工作区',
  'settings.rule.latestSessionHint': '取最近创建的会话所在的工作区；找不到时回退到第一个。',
  'settings.storageHint': '设置保存在 DSH 状态目录的 settings.json，重载插件后依然有效。',
  'settings.loadFailed': '读取设置失败：{error}',
  'settings.saveFailed': '保存失败：{error}',
  'settings.notices': '交互提示',
  'settings.notices.on': '显示',
  'settings.notices.off': '关闭',
  'settings.notices.hint': '关闭后不再弹出这条提示；随时可以在这里重新打开。',
  'settings.retention': '工作区配置保留',
  'settings.retentionHint': '工作区从 GUI 移除后，它的技能配置会保留一段时间；这期间使用该目录的会话仍会应用这些配置。',
  'settings.retention.keep': '保留',
  'settings.retention.drop': '不保留',
  'settings.retention.days': '保留天数',
  'settings.retention.custom': '1–365 天',
  'settings.retention.preset': '{days} 天',
  'settings.retention.forever': '不提供永久保留：到期且没有会话使用该目录后自动删除。',
  'settings.retention.dropHint': '不保留会在工作区被移除后立即删除配置（有会话正在使用该目录时仍会等待）。',
  'settings.cleanup': '清理',
  'settings.cleanupHint': '对账后仍然无效的记录可以在这里清理；保留期内的配置不在此列。',
  'settings.cleanup.loading': '正在检查…',
  'settings.cleanup.failed': '检查失败：{error}',
  'settings.cleanup.missingRoots': '目录已不存在：{roots} 个路径 / {records} 条配置',
  'settings.cleanup.staleSkills': '技能文件已不存在：{skills} 个技能 / {records} 条配置',
  'settings.cleanup.retired': '待回收（保留中）：{roots} 个路径',
  'settings.cleanup.retiredHint': '到期且没有会话使用这些目录后自动删除；工作区重新注册时会询问是否恢复。',
  'settings.cleanup.retiredEntry': '剩余 {days} 天 · {records} 条配置',
  'settings.cleanup.collapsed': '加载时合并了 {count} 条重复记录。',
  'settings.cleanup.none': '没有需要清理的记录。',
  'settings.cleanup.run': '清理',
  'settings.cleanup.confirm': '确认清理',
  'settings.cleanup.confirmHint': '将删除 {count} 条记录：',
  'settings.cleanup.more': '…以及另外 {count} 条',
  'settings.cleanup.done': '已清理 {count} 条记录。',
  'settings.timing': '配置何时生效',
  'settings.timing.live': '在这里切换启用状态会立即写入，面板随即读到新状态，新的对话从一开始就使用它。已经存在的对话不会中途改变：需要等该 agent 结束，或你打断并重新输入指令，才会使用新配置；DSH 重启后同样生效。',
  'settings.timing.file': '如果技能文件是在面板之外被修改或删除的，点刷新、切换页面或重新进入插件管理即可重新扫描；扫描结果不依赖旧缓存。',

  'settings.install': '导入默认值',
  'settings.installHint': '上传技能时对话框会按这里选的目录和方式预填；也可以在对话框里单次改动。',
  'settings.install.global': '导入到全局',
  'settings.install.workspace': '导入到工作区',
  'settings.install.home': '默认目录',
  'settings.install.mode': '导入方式',
  'settings.install.dsh': '.dsh',
  'settings.install.agents': '.agents',
  'settings.install.copy': '复制',
  'settings.install.link': '软链',
  'settings.install.copyHint': '复制：把技能文件写进目标目录，源文件夹之后可以移动或删除。',
  'settings.install.linkHint': '软链：目标目录里只放一个指向源文件夹的链接，改动源文件夹会立刻生效。压缩包和 GitHub 来源没有可保留的文件夹，会自动改为复制。',
  'settings.install.globalDefault': '全局默认 ~/.dsh/skills + 复制',
  'settings.install.workspaceDefault': '工作区默认 .agents/skills + 软链',

  'settings.preview': '技能预览',
  'settings.previewHint': '双击技能卡片打开的预览如何占用工作区：挤压时与列表并排，遮盖时浮在列表上方。两种方式都不会遮挡软件全局头部栏。',

  'notice.disable.title': '工作区禁用的效果',
  'notice.disable.global': '全局禁用只关闭模型调用，仍可在输入框用 /技能名 手动调用。',
  'notice.disable.workspace': '工作区禁用会同时关闭模型调用和手动斜杠命令——被禁用的技能没有正文可供 /技能名 加载。',
  'notice.disable.hint': '这是刻意取舍，避免留下一个点了会报错的调用入口。',
  'notice.disable.ack': '知道了',
  'notice.disable.silence': '不再提示',

  'restore.title': '恢复工作区配置？',
  'restore.body': '这个工作区的旧技能配置还在保留期内，还剩 {days} 天；到期后会自动删除。',
  'restore.hint': '恢复后旧配置立即生效；放弃会永久删除这些配置（不进回收站），工作区按当前状态继续。',
  'restore.confirm': '恢复',
  'restore.discard': '放弃并删除',
  'restore.banner': '该工作区的旧配置待处理（还剩 {days} 天）：',

  'group.workspace-dsh': '当前工作区 .dsh/skills',
  'group.workspace-agents': '当前工作区 .agents/skills',
  'group.custom': '自定义目录',
  'group.global-dsh': '全局 ~/.dsh/skills',
  'group.global-agents': '全局 ~/.agents/skills',
  'group.builtin': 'DSH 内置',
  'group.extension': '拓展',
  'row.userOnlyTag': '仅手动',
  'row.userOnlyHint': '模型不可见，仍可在输入框用 /技能名 手动调用',
  'row.shadowedTag': '被覆盖',
  'row.shadowedHint': '同名的更强来源「{source}」生效，本行不会加载',
  'row.workspaceTag': '工作区',
  'row.providerTag': '插件',
  'row.unavailableTag': '不可调用',
  'row.unavailableHint': '工作区禁用会同时关闭模型调用和 /技能名 手动调用',
  'row.orphanedPill': '配置失效',
  'row.orphanedNote': '技能文件已不存在，只剩覆盖记录',
  'row.clearConfig': '清除配置',
  'row.clearConfigHint': '删除这条工作区覆盖记录',
  'row.linkedTag': '软链',
  'row.linkedHint': '这个技能是指向源文件夹的软链；删除只会移除链接',
  'list.noDescription': '（无描述）',
  'list.count': '{count} 个',
  'list.incomplete': '部分来源读取失败，下列结果可能不完整',
  'list.warnings': '{count} 条提示',
  'list.retry': '重试',
  'list.expand': '展开',
  'list.collapse': '收起',
  'list.error': '加载失败：{error}',
  'list.empty': '没有找到任何技能',
  'list.emptyFiltered': '没有符合筛选条件的技能',
  'list.clearFilters': '清除筛选',

  'switch.submenu': '启用方式',
  'split.enable': '启用',
  'split.enableWorkspace': '启用（工作区）',
  'split.disable': '禁用',
  'split.disableWorkspace': '禁用（工作区）',
  'statusPill.globalEnabled': '全局启用',
  'statusPill.globalDisabled': '全局禁用',
  'statusPill.workspaceEnabled': '当前工作区启用',
  'statusPill.workspaceDisabled': '当前工作区禁用',
  'reason.providerBacked': '插件提供的技能只能在本工作区切换',
  'reason.noFile': '该技能没有可写的文件',

  'action.more': '更多操作',
  'action.enableGlobal': '全局启用此技能',
  'action.disableGlobal': '全局禁用此技能',
  'action.enableWorkspace': '仅在本工作区启用',
  'action.disableWorkspace': '仅在本工作区禁用',
  'action.edit': '编辑',
  'action.duplicate': '复制为模板',
  'action.delete': '删除',

  'upload.title': '上传技能',
  'upload.sourceGithub': 'GitHub',
  'upload.sourceFolder': '本地文件夹',
  'upload.sourceZip': 'ZIP',
  'upload.githubLabel': 'SKILL.md 地址',
  'upload.folderLabel': '文件夹路径',
  'upload.zipLabel': 'ZIP 压缩包',
  'upload.pickFolder': '从本地选择文件夹',
  'upload.pickZip': '选择压缩包',
  'upload.folderPlaceholder': '/absolute/path/to/my-skill',
  'upload.zipPlaceholder': '/absolute/path/to/my-skill.zip',
  'upload.zipEmpty': '尚未选择压缩包',
  'upload.nameLabel': '技能名称',
  'upload.targetLabel': '安装位置',
  'upload.targetGlobal': '全局',
  'upload.targetWorkspace': '工作区',
  'upload.homeLabel': '目录',
  'upload.homeDsh': '.dsh',
  'upload.homeAgents': '.agents',
  'upload.resolvedGlobal': '~/{home}/skills',
  'upload.resolvedWorkspace': '工作区 {home}/skills',
  'upload.fromSettings': '按设置默认值',
  'upload.modeLabel': '导入方式',
  'upload.modeCopy': '复制',
  'upload.modeLink': '软链',
  'upload.modeCopyHint': '文件被复制到目标目录，源文件夹之后可以移动或删除。',
  'upload.modeLinkHint': '目标目录里只放一个指向源文件夹的链接，改动源文件夹会立刻生效。',
  'upload.modeLinkFallback': '该来源没有可保留的文件夹，将改为复制。',
  'upload.detected': '识别到 {count} 个技能',
  'upload.detectedFiles': '{count} 个文件',
  'upload.detectFailed': '识别失败：{error}',
  'upload.detectRetry': '重新识别',
  'upload.itemsLabel': '识别到的技能',
  'upload.installAll': '安装 ({count})',
  'upload.declaredName': 'SKILL.md 里声明的是 {name}',
  'upload.selectedCount': '已选 {selected} / {total}',
  'upload.selectAll': '全选',
  'upload.selectInvert': '反选',
  'upload.selectRow': '选择 {name}',
  'upload.selectHint': '勾选要安装的技能；名称可直接编辑，点整行可切换勾选。',
  'upload.submit': '上传',
  'upload.submitting': '上传中',
  'upload.result': '已安装：{name}',
  'upload.skipped': '已跳过：{name}（{reason}）',
  'upload.warnings': '提示',
  'create.title': '新建技能',
  'create.description': '描述',
  'create.whenToUse': '适用场景',
  'create.content': '正文',
  'create.submit': '创建',
  'edit.title': '编辑技能',
  'edit.submit': '保存',
  'delete.title': '删除技能',
  'delete.confirm': '确定删除「{name}」？文件会移入 .trash，可以恢复。',
  'delete.confirmLinked': '确定删除软链「{name}」？只会移除链接，源文件夹不受影响。',
  'common.cancel': '取消',
  'common.close': '关闭',
  'common.confirm': '确定',
  'common.nameInvalid': '名称必须是小写字母、数字或连字符',
  browse: '浏览',
  'browse.title': '选择文件夹',
  'browse.up': '上一级',
  'browse.choose': '选择此文件夹',
  'browse.empty': '此文件夹下没有子目录',
  'browse.loading': '加载中',

  // ---- MCP --------------------------------------------------------------
  'mcp.title': 'MCP',
  'mcp.global.enable': '全局启用（全部服务器）',
 'mcp.global.disable': '全局禁用（删除 mcp.json）',
 'mcp.global.enabledHint': '全局已启用：{file} 存在，仓库中全部服务器对所有工作区生效。',
 'mcp.global.disabledHint': '全局未启用：{file} 不存在；各工作区仅生效其 .agent/mcp.json 中的服务器。',
 'mcp.global.confirmDisableTitle': '全局禁用 MCP',
 'mcp.global.confirmDisableBody': '将删除全局配置文件 mcp.json，所有工作区不再全局生效；各工作区已启用的 .agent/mcp.json 条目不受影响。',
 'mcp.workspace.clear': '清空本工作区 MCP',
 'mcp.workspace.clearTitle': '清空工作区 MCP 配置',
 'mcp.workspace.clearBody': '将删除当前工作区的 .agent/mcp.json，本工作区启用的 MCP 服务器全部停用；全局配置不受影响。',
 'mcp.workspace.enabledHint': '工作区已启用：{file} 包含 {count} 个服务器。',
 'mcp.workspace.disabledHint': '工作区未启用：{file} 不存在或为空。',
 'mcp.workspace.info': 'MCP 使用插件自有仓库与独立配置文件：全局启用会生成 mcp.json（包含仓库全部服务器），删除即全局禁用；工作区启用会把条目写入该工作区的 .agent/mcp.json，删除文件或移除条目即工作区禁用。两者是并集，完全不读写官方连接器配置。',
  'mcp.add': '新建 MCP',
  'mcp.addGlobal': '新建全局 MCP',
  'mcp.addWorkspace': '新建工作区 MCP',
  'mcp.stats.line': 'MCP 总数 {total} · 本工作区生效 {enabled} · 未生效 {disabled}',
  'mcp.scope.all': '全部',
  'mcp.scope.global': '全局',
  'mcp.scope.workspace': '工作区',
  'mcp.transport.stdio': '本地命令',
  'mcp.transport.http': 'URL',
 'mcp.row.workspaceTag': '仅本工作区',
 'mcp.row.workspaceTagHint': '该服务器只存在于当前工作区的 .agent/mcp.json 中，不在自有仓库内。',
  'mcp.row.lazyTag': '按需加载',
  'mcp.row.lazyHint': '工具不全部下发，模型需要时再加载',
  'mcp.row.noDescription': '（无描述）',
  'mcp.row.pausedPill': '配置已暂停',
  'mcp.row.profileTag': '配置档案',
  'mcp.row.profileHint': '在 profile 配置中声明的自定义 MCP 服务器（由 MCP 管理器运行），本面板只读显示状态',
  'mcp.statusPill.profile': '配置档案（只读）',
  'mcp.split.enable': '启用',
  'mcp.split.disable': '禁用',
  'mcp.split.enableWorkspace': '启用（工作区）',
  'mcp.split.disableWorkspace': '禁用（工作区）',
  'mcp.statusPill.globalEnabled': '全局启用',
  'mcp.statusPill.globalDisabled': '全局禁用',
  'mcp.statusPill.workspaceEnabled': '当前工作区启用',
  'mcp.statusPill.workspaceDisabled': '当前工作区禁用',
  'mcp.action.enableGlobal': '全局启用此 MCP 服务器',
  'mcp.action.disableGlobal': '全局禁用此 MCP 服务器',
  'mcp.action.enableWorkspace': '在本工作区启用（清除工作区禁用）',
  'mcp.action.enableWorkspaceOnly': '仅在本工作区启用：插件会为该工作区保持服务器运行，其他工作区仍隐藏它',
  'mcp.action.disableWorkspace': '仅在本工作区禁用',
  'mcp.action.test': '测试连接',
  'mcp.action.reconnect': '重新连接',
  'mcp.reason.failed': '启动或连接失败，详见上方提示',
  'mcp.reason.paused': '该工作区的旧配置待处理，处理前所有开关暂时无效',
  'mcp.reason.unsupported': '当前运行环境没有 MCP 客户端，无法启动服务器',
  'mcp.reason.notRunning': '服务器未在运行，无需重新连接',
  'mcp.runtime.connected': '已连接',
  'mcp.runtime.connecting': '连接中',
  'mcp.runtime.reconnecting': '重连中',
  'mcp.runtime.failed': '连接失败',
  'mcp.runtime.waiting': '等待授权或凭据',
  'mcp.runtime.disabled': '未运行',
  'mcp.runtime.unknown': '未知状态',
  'mcp.runtime.toolCount': '{count} 个工具',
 'mcp.timing.title': 'MCP 配置与隔离',
 'mcp.timing.live': 'MCP 服务器定义保存在插件自有仓库（mcp-repo.json），启用状态由插件自己的配置文件决定，不再与官方 Connectors 同步。',
 'mcp.timing.scope': '全局启用会把仓库全部内容写入 mcp.json，删除该文件即全局禁用；工作区启用会写入 <工作区>/.agent/mcp.json，删除文件或移除条目即工作区禁用。全局与工作区为并集；官方 MCP 配置、连接器与服务不受影响。',
  'mcp.list.unavailable': '当前运行环境没有 MCP 客户端服务，下面的配置会被保存，但不会启动。',
  'mcp.list.empty': '还没有自定义 MCP 服务器',
  'mcp.list.emptyHint': '可以在官方连接器页添加，也可以点击上方“添加 MCP 服务器”；两边会实时同步。',
  'mcp.list.emptyFiltered': '没有符合筛选条件的 MCP 服务器',
  'mcp.form.create': '新建 MCP 服务器',
  'mcp.form.edit': '编辑 MCP 服务器',
  'mcp.form.name': '名称',
  'mcp.form.nameHint': '字母、数字、- 和 _，最多 32 个字符；工具名会变成 mcp__名称__工具。',
  'mcp.form.description': '描述',
  'mcp.form.descriptionHint': '可选，仅用于在列表里辨认。',
  'mcp.form.transport': '连接方式',
  'mcp.form.stdio': '本地命令',
  'mcp.form.http': 'URL',
  'mcp.form.command': '启动命令',
  'mcp.form.commandHint': '例如 npx 或 node。命令会以你的权限运行。',
  'mcp.form.args': '参数',
  'mcp.form.argsHint': '每行一个参数，按顺序传递。',
  'mcp.form.env': '环境变量',
  'mcp.form.envAdd': '添加环境变量',
  'mcp.form.envHint': '勾选「密钥」后，值会写成凭据引用 ${credential:引用名} 而不是明文；引用名由行名规范化得到（非字母、数字或下划线的字符变为 _，数字开头会加上 MCP_ 前缀），不同行名可能归一为同一引用，请按规范化后的名称保存凭据。',
  'mcp.form.templateHint': '环境变量、请求头、命令、参数、工作目录和 URL 中的 ${...} 都会按凭据模板校验并展开：只接受完整的 ${credential:引用名}，其他 ${...} 写法会被拒绝，且没有转义写法。',
  'mcp.form.cwd': '工作目录',
  'mcp.form.cwdHint': '可选；留空则使用 DSH 的工作目录。',
  'mcp.form.url': 'URL',
  'mcp.form.headers': '请求头',
  'mcp.form.headersAdd': '添加请求头',
  'mcp.form.headersHint': '勾选「密钥」后，值会写成凭据引用 ${credential:引用名} 而不是明文；引用名由行名规范化得到（例如 X-Api-Key → X_Api_Key），不同行名可能归一为同一引用，请按规范化后的名称保存凭据。',
  'mcp.form.auth': '认证方式',
  'mcp.form.authNone': '无',
  'mcp.form.authToken': 'Bearer 令牌',
  'mcp.form.authOAuth': 'OAuth',
  'mcp.form.token': '令牌',
  'mcp.form.tokenHint': '填写已保存的凭据名，请求会带上 Bearer 引用而不是明文；名称中的 - 等字符会按凭据引用规则规范化（如 x-api-key → x_api_key），请按规范化后的名称保存凭据。',
  'mcp.form.tokenRefPreview': '将使用凭据引用 ${credential:{ref}}',
  'mcp.form.clientId': 'Client ID（可选）',
  'mcp.form.oauthScope': 'Scope（可选）',
  'mcp.form.toolLoading': '工具加载',
  'mcp.form.toolLoadingEager': '全部下发',
  'mcp.form.toolLoadingLazy': '按需加载',
  'mcp.form.toolLoadingLazyHint': '工具多时按需加载更省上下文；模型需要时会先取工具清单。',
  'mcp.form.rowKey': '名称',
  'mcp.form.rowValue': '值',
  'mcp.form.rowSecret': '密钥',
  'mcp.form.rowSecretPlaceholder': '凭据引用：${credential:{ref}}',
  'mcp.form.rowRemove': '删除这一行',
  'mcp.form.scope': '保存到',
  'mcp.form.scopeGlobal': '全局',
  'mcp.form.scopeWorkspace': '当前工作区',
  'mcp.form.scopeWorkspaceHint': '只在这个工作区可见；切换工作区后它会从列表里消失。',
  'mcp.form.problem.name': '名称只能包含字母、数字、- 和 _，最多 32 个字符',
  'mcp.form.problem.nameTaken': '已有同名的 MCP 服务器',
  'mcp.form.problem.command': '请填写启动命令',
  'mcp.form.problem.url': '请填写 URL',
  'mcp.form.problem.urlInvalid': '请填写 http 或 https 地址',
  'mcp.form.problem.token': '使用令牌认证时需要填写凭据名',
  'mcp.form.problem.rowKey': '每一行都要填写名称',
  'mcp.form.save': '保存',
  'mcp.form.saving': '保存中',
  'mcp.form.test': '测试连接',
  'mcp.form.testing': '测试中',
  'mcp.form.testOk': '连接成功',
  'mcp.form.testTools': '连接成功，共 {count} 个工具',
  'mcp.form.testTruncated': '工具列表已截断',
  'mcp.form.testFailed': '测试失败：{message}',
  'mcp.form.riskTitle': '运行本地命令',
  'mcp.form.riskBody': '保存后，DSH 会以你的用户权限在本机运行“{command}”，不经过沙箱。只添加你信任的命令。',
  'mcp.form.riskAck': '我了解这个命令会以我的权限运行',
  'mcp.form.riskConfirm': '保存并运行',
  'mcp.delete.title': '删除 MCP 服务器',
  'mcp.delete.body': '确定删除「{name}」？将从配置中删除这个服务器，并删除为它保存的密钥和授权。',
  'mcp.delete.keepConfig': '工作区列表里的其他配置不受影响。',
  'mcp.delete.confirm': '删除',
 'mcp.subtitle': '管理自有 MCP 仓库与独立配置文件：全局 mcp.json（全量启用）与工作区 .agent/mcp.json（按项启用），与官方连接器完全隔离。',
 'mcp.workspace.hint': '全局启用会生成包含仓库全部服务器的 mcp.json，删除即全局禁用；工作区启用会把条目写入该工作区的 .agent/mcp.json。两者是并集，与官方连接器配置完全隔离。',
  'mcp.split.clearOverride': '清除工作区覆盖',
  'mcp.action.clearOverride': '清除本工作区的覆盖记录，恢复为跟随全局层',
  'mcp.reason.globalDisabled': '全局已禁用；只有在工作区启用后该服务器才会运行并在对应工作区可见。',
  'mcp.reason.enforcementUnavailable': '当前运行环境无法在会话中执行工作区覆盖（缺少工具或工作目录服务），工作区开关已停用。',
  'mcp.reason.workspaceUnavailable': '当前没有可用工作区，无法写入工作区覆盖。',
  'mcp.statusPill.effectiveEnabled': '本工作区生效：启用',
  'mcp.statusPill.effectiveDisabled': '本工作区生效：禁用',
  'mcp.statusPill.overrideEnabled': '工作区覆盖：启用',
  'mcp.statusPill.overrideDisabled': '工作区覆盖：禁用',
  'mcp.statusPill.overrideIneffective': '工作区覆盖未生效',
  'mcp.override.ineffectiveHint': '工作区覆盖为启用，但服务器全局已停用、没有挂载实例，因此不会生效。',
  'mcp.overrides.error': '读取工作区覆盖失败：{message}',
  'mcp.overrides.pausedBanner': '该工作区的旧配置正在等待恢复确认；确认前 MCP 工作区覆盖暂停生效。',
  'mcp.overrides.orphans': '发现已不存在服务器的孤立覆盖：{names}',
  'mcp.overrides.clearOrphans': '清除孤立覆盖',
  'mcp.enforcement.unavailable': '当前运行环境无法在会话中执行工作区覆盖（缺少工具或工作目录服务），工作区开关已停用；服务器仍由官方连接器与 MCP 管理器管理。',
  'mcp.enforcement.degraded': '当前运行环境无法枚举已注册的 MCP 工具（可能是 PTC 根）：调用仍会被拦截，但工具可能仍出现在模型清单中。',
 'mcp.workspace.infoLabel': 'MCP 配置文件说明',
  'mcp.row.heldForWorkspace': '为工作区保持运行',
  'mcp.row.heldForWorkspaceHint': '全局已禁用，但以下工作区启用了它：{workspaces}',
  'mcp.row.mountSyncing': '正在同步挂载状态…',
  'mcp.row.mountError': '挂载状态同步失败：{message}',
  'mcp.row.mountNoticeReverted': '官方开关已按插件规则重新对齐',
  'mcp.row.mountNoticeAdopted': '已同步官方开关到全局状态',
  'mcp.addServer': '添加 MCP 服务器',
  'mcp.refresh': '刷新',
  'mcp.retry': '重试',
  'mcp.sync.live': '实时同步',
  'mcp.sync.loading': '正在读取官方连接器数据…',
  'mcp.sync.loadingShort': '同步中…',
  'mcp.sync.unavailableTitle': '官方连接器服务不可用',
  'mcp.sync.unavailableHint': '本页通过官方 Connectors 服务读写 MCP 服务器。请启用官方 Connectors 插件后刷新窗口重试。',
  'mcp.sync.unavailableHost': '当前 profile 不支持自定义 MCP 服务器：官方连接器缺少配置编辑器、凭据或 MCP 管理器。',
  'mcp.sync.streamError': '读取服务器列表失败：{message}',
  'mcp.sync.streamErrorGeneric': '读取服务器列表失败。',
  'mcp.sync.runtimeError': '读取 MCP 运行状态失败：{message}',
  'mcp.sync.managerUnavailable': '官方 MCP 管理器不可用：可以编辑服务器配置，但无法显示运行状态、测试连接或重启。',
  'mcp.sync.conflict': '配置已在别处修改，列表已重新加载，请重试。',
  'mcp.sync.refused': '操作未完成：{message}',
  'mcp.sync.errorAction': '操作失败：{message}',
  'mcp.row.state.on': '已启用',
  'mcp.row.state.off': '已停用',
  'mcp.row.state.failed': '启动失败',
  'mcp.row.state.gone': '不存在',
  'mcp.row.inheritedTag': '继承行',
  'mcp.row.inheritedHint': '由更高层配置提供；可修改和启停，但不能在这里删除。',
  'mcp.row.unreadableTag': '无法识别',
  'mcp.row.unreadableHint': '官方表单无法读取该行配置（缺少 serverName、未知 transport 或含 __jsExpr 表达式），因此不能在这里编辑或启停；请在官方配置中处理。',
  'mcp.row.failed': '启动失败：{message}',
  'mcp.row.editHint': '打开此服务器的设置',
  'mcp.row.editLabel': '编辑 {name}',
  'mcp.row.enableLabel': '启用 {name}',
  'mcp.row.probeDisabledOn': '启用服务器后才能测试连接',
  'mcp.row.probeDisabledManager': '官方 MCP 管理器不可用',
  'mcp.row.restart': '重启',
  'mcp.row.restarting': '重启中…',
  'mcp.row.restartDisabled': '服务器未在官方 MCP 管理器中配置，无法重启',
  'mcp.runtime.closed': '已断开',
  'mcp.runtime.waitingCredentials': '等待凭据',
  'mcp.runtime.waitingAuthorization': '等待授权',
  'mcp.runtime.reconnectingDetail': '第 {attempt}/{maxAttempts} 次重试',
  'mcp.runtime.cleanupUnconfirmed': '关闭未确认',
  'mcp.probe.running': '正在测试…',
  'mcp.probe.passed': '连接成功，共 {count} 个工具',
  'mcp.probe.passedTruncated': '连接成功，共 {count} 个工具（列表已截断）',
  'mcp.probe.failed': '测试失败：{message}',
  'mcp.editor.addTitle': '添加 MCP 服务器',
  'mcp.editor.editTitle': '编辑 {name}',
  'mcp.editor.back': '返回列表',
  'mcp.editor.gone': '该服务器已在别处删除或不再是可编辑行。',
  'mcp.editor.unreadable': '该行配置无法由官方表单读取，不能在这里编辑；可在 profile 配置中处理。',
  'mcp.editor.externalChanged': '官方连接器中的该服务器配置已在别处更新。你的本地修改尚未保存；为避免覆盖外部更改，保存已禁用。',
  'mcp.editor.reloadOfficial': '重新加载官方配置',
  'mcp.editor.mode.label': '编辑视图',
  'mcp.editor.mode.json': 'JSON',
  'mcp.editor.mode.form': '表单',
  'mcp.editor.jsonLabel': '服务器配置（JSON）',
 'mcp.editor.jsonHint': 'JSON 描述一个 MCP 服务器的连接定义，只保存在插件自有仓库中。',
  'mcp.editor.jsonTemplateHint': '凭据只写引用 ${credential:引用名}，不要把真实密钥写入 JSON。整值引用（环境变量/请求头）和 Bearer 引用需要在下方填写“凭据值”；其它位置的引用按原样保留，使用已有凭据。',
  'mcp.editor.format': '格式化',
  'mcp.editor.examples': '示例',
  'mcp.editor.example.stdio': '本地命令示例',
  'mcp.editor.example.http': 'URL + Bearer 示例',
  'mcp.editor.example.oauth': 'OAuth 示例',
  'mcp.editor.useExample': '填入此示例',
  'mcp.editor.secretsTitle': '凭据值',
 'mcp.editor.secretsHint': '密钥以 ${credential:REF} 引用写入配置，不保存明文；这里填写的只是引用名。',
  'mcp.editor.secretStored': '已保存，留空保持不变',
  'mcp.editor.secretRequired': '新凭据，必须填写',
  'mcp.editor.secretPlaceholderStored': '已保存，留空则不变',
  'mcp.editor.secretPlaceholderNew': '请输入凭据值',
  'mcp.editor.secretRef': '凭据 {ref}',
  'mcp.editor.secretKindToken': 'Bearer 令牌',
  'mcp.editor.secretKindEnv': '环境变量 {key}',
  'mcp.editor.secretKindHeader': '请求头 {key}',
  'mcp.editor.preservedHint': '以下字段由官方表单保留，不能在此修改：{fields}。它们只能在 profile 配置中修改；可在 JSON 视图查看。',
  'mcp.editor.fixJsonFirst': '请先修正 JSON 的问题并填写必须的凭据值，再切换到表单视图。',
  'mcp.editor.notReady': '等待官方连接器就绪后才能保存。',
  'mcp.editor.saveBlockedStale': '请先重新加载官方配置。',
  'mcp.editor.probeDirty': '有未保存的修改时将禁用测试连接；请先保存。',
  'mcp.editor.delete': '删除',
  'mcp.editor.newProbeHint': '保存后可测试连接。',
  'mcp.form.nameFixed': '已有服务器不能改名；官方连接器不支持重命名。',
  'mcp.form.argsAdd': '添加参数',
  'mcp.form.argLabel': '第 {index} 个参数',
  'mcp.form.storedSecret': '已保存，留空则不变',
  'mcp.form.secretValue': '凭据值',
  'mcp.form.tokenPlaceholder': '输入令牌值',
  'mcp.form.riskEnableBody': '启用后，DSH 会以你的用户权限在本机运行“{command}”，不经过沙箱。只启用你信任的命令。',
  'mcp.form.riskEnableConfirm': '启用并运行',
  'mcp.problem.at': '第 {line} 行第 {column} 列',
  'mcp.problem.name-invalid': '名称只能包含字母、数字、- 和 _，最多 32 个字符。',
  'mcp.problem.name-taken': '已有同名的服务器，或名称只在大小写、- 和 _ 上不同的服务器。',
  'mcp.problem.url-invalid': '请填写 http 或 https 地址。',
  'mcp.problem.command-missing': '请填写命令。',
  'mcp.problem.token-missing': '请填写令牌。',
  'mcp.problem.row-key-missing': '每行都要填写名称。',
  'mcp.problem.row-key-duplicate': '名称或凭据引用重复（只在大小写、-、_ 上不同也算重复）。',
  'mcp.problem.row-key-reserved': '名称不能是 __jsExpr。',
  'mcp.problem.row-secret-missing': '密钥行需要填写值。',
  'mcp.problem.authorization-header': '使用令牌或 OAuth 时，不能再单独配置 Authorization 请求头。',
  'mcp.problem.name-oauth': '使用 OAuth 时，名称只能以小写字母开头，且只含小写字母、数字和 -。',
  'mcp.problem.rename': '官方连接器不支持重命名已有的服务器；请新建一个再删除旧的。',
  'mcp.problem.ref-shared': '凭据引用 {ref} 同时被其他服务器使用，官方连接器会拒绝共享。',
  'mcp.problem.oauth-key-shared': 'OAuth 凭据键 {key} 已被其他服务器使用。',
  'mcp.problem.secret-ref-new': '凭据引用 {ref} 未在此服务器原有配置中使用；新引用必须使用派生名称 {derived}，并在“凭据值”中填写值。',
  'mcp.problem.secret-value-missing': '请填写凭据 {ref} 的值（仅本次保存，不写入 JSON）。',
  'mcp.problem.json-empty': '配置不能为空。',
  'mcp.problem.json-too-long': '配置太长（最多 64 KB）。',
  'mcp.problem.json-shape': '配置必须是一个 JSON 对象。',
  'mcp.problem.json-type': '字段类型不正确，应为 {expected}。',
  'mcp.problem.json-missing': '缺少必填字段 {field}。',
  'mcp.problem.transport': 'transport 必须是 stdio 或 streamable-http。',
  'mcp.problem.enabled': '服务器行配置不接受 enabled；请使用列表里的开关控制启停。',
  'mcp.problem.other-transport': '当前连接方式（{transport}）不使用这个字段。',
  'mcp.problem.preserved-new': '字段 {field} 是官方表单保留字段，新服务器无法通过官方接口设置；只能在 profile 配置中修改。',
  'mcp.problem.preserved-change': '保留字段 {field} 不能在表单或 JSON 中修改；请恢复原值（只能在 profile 配置中修改）。',
  'mcp.problem.preserved-missing': '保留字段 {field} 在 JSON 中被删除；官方保存仍会保留它。请恢复原值或刷新。',
  'mcp.problem.oauth-field': '新服务器或原配置没有 OAuth 字段 {field}，官方表单不会写入它。',
  'mcp.problem.oauth-key': '新 OAuth 的 credentialKey 必须是 {key}（由名称派生）。',
  'mcp.problem.oauth-header-conflict': '不能同时配置 OAuth 和 Authorization: Bearer 凭据令牌；请二选一。',
  'mcp.problem.expression': '不支持 __jsExpr 表达式字段；官方表单无法编辑含表达式的行。',
  'mcp.problem.template': '模板写法无效：{occurrence} 必须是完整的 ${credential:引用名}。',
  'mcp.problem.syntax-unexpected-token': '意外的字符：{token}',
  'mcp.problem.syntax-unterminated-string': '字符串没有结束。',
  'mcp.problem.syntax-invalid-escape': '无效的转义：{escape}',
  'mcp.problem.syntax-invalid-number': '无效的数字：{token}',
  'mcp.problem.syntax-unexpected-end': 'JSON 意外结束。',
  'mcp.problem.syntax-trailing': 'JSON 结束后还有多余内容：{token}',
  'mcp.problem.syntax-duplicate-key': '键名重复：{key}',
  'mcp.problem.syntax-control-char': '字符串中有未转义的控制字符。',
  'mcp.problem.syntax-too-deep': 'JSON 嵌套太深。',
  'detail.back': '返回',
  'detail.backHint': '关闭预览并回到技能列表',
  'detail.switchView': '切换视图',
  'detail.switchHint': '选择预览的展示方式',
  'detail.mode.side': '侧边预览',
  'detail.mode.sideHint': '预览在列表旁打开，两种层级下都不遮挡全局头部栏',
  'detail.mode.modal': '模态框',
  'detail.mode.modalHint': '预览以模态框浮在工作区上方，按 Esc 或点遮罩关闭',
  'detail.mode.full': '全屏',
  'detail.mode.fullHint': '预览占满整个工作区，列表暂时隐藏',
  'detail.layering.squeeze': '挤压',
  'detail.layering.squeezeHint': '预览与列表并排，各占一部分工作区宽度',
  'detail.layering.overlay': '遮盖',
  'detail.layering.overlayHint': '预览浮在列表上方，列表宽度不变',
  'detail.openHint': '单击打开预览',
  'detail.tabsLabel': '预览分区',
  'detail.tab.description': '描述',
  'detail.tab.metadata': '元数据',
  'detail.tab.model': '所属模型',
  'detail.tab.extension': '所属拓展包',
  'detail.row.description': '描述',
  'detail.row.whenToUse': '适用场景',
  'detail.row.invocation': '斜杠命令',
  'detail.row.modelInvocation': '调用能力',
  'detail.row.scope': '来源范围',
  'detail.row.globalState': '全局状态',
  'detail.row.workspaceOverride': '工作区覆盖',
  'detail.row.sourceRoot': '扫描根目录',
  'detail.row.provider': '提供方',
  'detail.row.path': '技能文件',
  'detail.row.model': '模型',
  'detail.row.extension': '拓展包',
  'detail.state.enabled': '已启用',
  'detail.state.disabled': '已禁用',
  'detail.state.workspaceEnabled': '工作区已启用',
  'detail.state.workspaceDisabled': '工作区已禁用',
  'detail.override.enabled': '已启用（本工作区）',
  'detail.override.disabled': '已禁用（本工作区）',
  'detail.override.none': '无覆盖，跟随全局',
  'detail.invocation.both': '模型可见，也可用 /{name} 手动调用',
  'detail.invocation.manualOnly': '模型不可见，仍可用 /{name} 手动调用',
  'detail.invocation.none': '模型与 /技能名 都不可用',
  'detail.modelHint': '当前版本尚未按技能绑定模型，全部技能都由会话选择的模型调用。',
  'detail.extensionHint': '当前版本尚未支持第三方插件包自带技能，绑定拓展包后此处会显示包名与版本。',
  'detail.meta.title': '元数据（front-matter）',
  'detail.meta.empty': '该 Skill 文件的 YAML 头部没有声明任何字段。',
  'detail.meta.loading': '正在读取元信息…',
  'detail.meta.unavailable': '无法读取该文件的 front-matter 元信息。',
  'detail.meta.expand': '展开全部',
  'detail.meta.collapse': '收起',
  'detail.body': '正文',
  'detail.edit': '编辑',
  'detail.editHint': '编辑这条技能的正文并保存到 SKILL.md',
  'detail.save': '保存',
  'detail.saving': '保存中',
  'detail.bodyLoading': '正在读取正文…',
  'detail.bodyFailed': '读取正文失败：{error}',
  'detail.bodyEmpty': '这条技能还没有正文。',
  'detail.saveFailed': '保存失败：{error}',
  'detail.readOnlyOrphaned': '技能文件已不存在，只剩工作区覆盖记录，没有可编辑的正文。',
  'detail.readOnlyProvider': '技能由插件提供，正文属于该插件包，不能在这里改写。',
  'detail.readOnlyLinked': '这条技能是软链，正文属于源文件夹，请到源目录修改。',
  'detail.readOnlyNoFile': '这条技能没有可写的文件，无法编辑正文。',
  // ---- agents ------------------------------------------------------------
  'agents.intro': "正文只在这个角色被委派时注入子智能体；主模型只看到描述。",
  'agents.noDelegation': "当前组合没有 subagents 服务，委派不可用；卡片仍可查看与编辑。",
  'agents.empty': "还没有子智能体",
  'agents.emptyHint': "在 .dsh/agents 或 .claude/agents 下放一个 .md 文件，或点右上角新建。",
  'agents.new': "新建智能体",
  'agents.groupWorkspace': "工作区",
  'agents.groupGlobal': "全局",
  'agents.groupCustom': "自定义目录",
  'agents.shadowedTag': "被覆盖",
  'agents.shadowedCount': "另有 {count} 张同名卡片被覆盖",
  'agents.warningsTitle': "读取提示",
  'agents.shadowedHint': "同名卡片已由 {source} 提供，这张不生效",
  'agents.teamTag': "团队",
  'agents.disabledTag': "已停用",
  'agents.readonlyTag': "只读",
  'agents.readonlyHint': "来自外部目录，不能直接修改；可以复制到我的目录",
  'agents.modelTag': "推荐 {model}",
  'agents.bodySize': "正文 {size}",
  'agents.preview': "预览",
  'agents.edit': "编辑",
  'agents.copy': "复制到我的目录",
  'agents.delete': "删除",
  'agents.delete.title': "删除子智能体",
  'agents.delete.confirm': "确定删除「{name}」？文件会移入 .trash，可以恢复。",
  'agents.copied': "已复制到我的目录",
  'agents.deleted': "已移入 .trash",
  'agents.saved': "已保存",
  'agents.disclaimer.tools': "tools / disallowedTools 仅作记录，不会被强制执行；子智能体拥有父会话的全部工具。",
  'agents.disclaimer.notSystem': "正文作为子智能体的首条指令注入，不是系统提示词。",
  'agents.disclaimer.mcp': "mcpServers 仅作记录；子智能体使用当前全部 MCP Server。",
  'agents.loadFailed': "读取智能体失败：{error}",
  'agents.dialogNew': "新建子智能体",
  'agents.dialogEdit': "编辑子智能体",
  'agents.fieldName': "名称",
  'agents.fieldNameHint': "小写字母、数字、连字符；也是文件名",
  'agents.fieldDescription': "描述",
  'agents.fieldDescriptionHint': "主模型唯一能看到的文字，写清「什么时候该用这个角色」",
  'agents.fieldWhenToUse': "推荐场景",
  'agents.fieldModel': "推荐模型",
  'agents.fieldModelHint': "provider/model 成对填写，留空则跟随委派方",
  'agents.fieldTeam': "作为智能体团队",
  'agents.fieldMembers': "团队成员",
  'agents.fieldMembersHint': "成员卡片名，逗号分隔",
  'agents.fieldBody': "提示词正文",
  'agents.fieldBodyHint': "只注入子智能体会话，绝不进入主会话上下文",
  'agents.fieldScope': "保存到",
  'agents.scopeWorkspace': "工作区",
  'agents.scopeGlobal': "全局",
  'agents.bodyPreviewTitle': "提示词正文（预览）",
  'agents.title': '子智能体',
  'agents.stats.line': '子智能体总数 {total} · 已启用 {enabled} · 已禁用 {disabled}',
  'agents.emptyFiltered': '没有符合条件的子智能体',
  'agents.bodySizeHint': '正文只在角色被委派时注入子智能体，消耗的是子会话的上下文',
  'agents.infoLabel': '子智能体运行说明',
  'settings.agents': '子智能体',
  'settings.agents.hint': '控制子智能体如何进入模型上下文，以及角色被委派时注入子会话的首条指令。',
  'settings.agents.behavior': '运行时行为',
  'settings.agents.catalogPrompt': '上下文注入提示词',
  'settings.agents.catalogPromptHint': '注入主会话的可用子智能体目录；{{agents}} 会替换为已启用角色的列表。没有已启用的子智能体时不会注入。',
  'settings.agents.delegationPrompt': '委派提示词',
  'settings.agents.delegationPromptHint': '角色被委派时作为子智能体的首条指令注入；可用占位符：{{name}}、{{description}}、{{whenToUse}}、{{body}}、{{team}}、{{members}}。',
  'settings.agents.reset': '恢复默认',
  'settings.agents.resetHint': '已修改为自定义提示词，可随时恢复默认。',
  'settings.agents.invalidEmpty': '提示词不能为空',
  'settings.agents.invalidPlaceholder': '目录注入提示词必须包含 {{agents}} 占位符',
  'settings.agents.invalidTooLong': '提示词过长（上限 {max} 个字符）',
  'modules.section': '模块管理',
  'modules.title': '模块管理',
  'modules.hint': '在这里单独启用或关闭 MCP、子智能体和技能模块，无需卸载整个插件；关闭只停用该模块，已保存的配置会保留。',
  'modules.mcp': 'MCP 管理',
  'modules.agents': '子智能体预设管理',
  'modules.skills': 'Skill 管理',
 'modules.mcpHint': '管理本插件内的 MCP 标签页与自有 MCP 运行时；关闭后不启动插件自有 MCP 服务器，但会保留自有仓库与配置文件，也不影响官方连接器和 MCP 服务器。',
  'modules.agentsHint': '管理子智能体预设卡片及其在全局/当前工作区的启用状态。',
  'modules.skillsHint': '管理技能及其在全局/当前工作区的启用状态。',
  'modules.enabled': '已启用',
  'modules.disabled': '已关闭',
  'modules.toggleOn': '启用模块',
  'modules.toggleOff': '关闭模块',
  'modules.manage': '管理',
  'modules.openPanel': '打开完整管理页',
  'modules.loading': '加载中…',
  'modules.loadFailed': '读取失败：{error}',
  'modules.saveFailed': '保存失败：{error}',
  'modules.status.enabled': '已启用',
  'modules.status.disabled': '已禁用',
  'modules.moduleDisabledHint': '该模块当前在设置中已关闭，重新启用后才会加载数据并生效。',
 'modules.mcpEmpty': '自有 MCP 仓库为空',
  'modules.agentsEmpty': '还没有子智能体',
  'modules.skillsEmpty': '还没有技能',
  'modules.columns.name': '名称',
  'modules.columns.status': '状态',
  'modules.columns.action': '操作',

  'tab.rules': '规则',
  'tab.empty.rules': '规则请在「设置 → 模块管理」中打开',
  'rules.title': '规则',
  'rules.new': '新建规则',
  'rules.stats.line': '规则总数 {total} · 启用 {enabled} · 禁用 {disabled} · 始终 {always} · 智能 {smart} · 手动 {manual}',
  'rules.search.placeholder': '搜索名称、描述或路径',
  'rules.search.label': '搜索规则',
  'rules.filter.mode': '生效方式筛选',
  'rules.filter.all': '全部',
  'rules.mode.always': '始终生效',
  'rules.mode.smart': '智能生效',
  'rules.mode.manual': '手动生效',
  'rules.mode.alwaysHint': '正文整段注入，模型每个步骤都能看到。',
  'rules.mode.smartHint': '正文不注入；模型只看到名字与描述，判断相关时用 rules_load 工具加载。',
  'rules.mode.manualHint': '什么都不注入；只有在输入框里用 @rule:<名字> 提到它，或模型主动加载时才生效。',
  'rules.injected.always': '整段正文',
  'rules.injected.smart': '只有名字与描述（模型按需加载）',
  'rules.injected.manual': '什么都不注入（提到或加载后才出现）',
  'rules.groupGlobal': '全局规则',
  'rules.groupProject': '文件夹规则',
  'rules.groupGlobalHint': '来自全局规则目录，始终生效；这里的 frontmatter 不会被读取。',
  'rules.groupProjectHint': '来自该目录的 .dsh/rules（最多 3 层嵌套）与 RULES.md / .dshrules；生效方式由 frontmatter 决定；同一层不可重名，跨层同名时更具体的层优先。',
  'rules.groupLayer': '文件夹规则',
  'rules.groupLayerNamed': '文件夹规则 · {name}',
  'rules.addGlobal': '在全局规则目录新建',
  'rules.addProject': '在此目录层新建',
  'rules.intro': '规则由宿主在 agent/pre-step 追加为一条 user 角色的 system-reminder，不改动系统提示；同名时按目录层优先级取更具体的一个。',
  'rules.info.title': '规则说明',
  'rules.emptyHint': '在全局规则目录或工作区的 .dsh/rules 里放一个 Markdown 文件，或在面板里新建一条。',
  'rules.activation.chain': '会话目录到仓库根的链上，一开始就在范围内',
  'rules.activation.touched': '被碰到才生效',
  'rules.activation.touchedHint': '这个目录不在会话目录的链上；只有该目录下的文件被提及或被读写后才进入范围。',
  'rules.activation.touchedLong': '不在会话目录的链上：只有该目录下的文件被提及或被读写后才进入范围',
  'rules.duplicateTag': '重名',
  'rules.duplicateHint': '另一个文件也声明了这个名字；两个文件都会列出，但按目录层优先级只有一个生效，同层时取先加载的一个。',
  'rules.invalidTag': '无效',
  'rules.invalidHint': '这个规则文件无法被应用（通常是 alwaysApply 不是 true/false）；它不会注入，请打开编辑修正。',
  'rules.shadowedTag': '被覆盖',
  'rules.shadowedHint': '更具体的目录层或更优先的文件声明了同一个名字（{path}），这条不生效；仍可打开查看或删除。',
  'rules.linkedTag': '链接',
  'rules.linkedHint': '这个规则文件是一个符号链接。',
  'rules.readonlyTag': '只读',
  'rules.readonlyHint': '这个规则文件不能在这里编辑或删除。',
  'rules.noDescription': '（没有描述）',
  'rules.bytesHint': '正文大小；注入时占用上下文预算',
  'rules.preview': '预览',
  'rules.detail.mention': '提及',
  'rules.detail.mode': '生效方式',
  'rules.detail.injected': '模型看到',
  'rules.detail.description': '描述',
  'rules.detail.activation': '生效范围',
  'rules.detail.path': '路径',
  'rules.detail.size': '大小',
  'rules.detail.duplicate': '重名',
  'rules.detail.enabled': '当前工作区生效',
  'rules.detail.problem': '问题',
  'rules.detail.shadowed': '被覆盖',
  'rules.detail.frontmatter': 'frontmatter',
  'rules.detail.body': '规则正文',
  'rules.detail.bodyEmpty': '这个规则文件没有正文。',
  'rules.loadFailed': '读取规则失败：{error}',
  'rules.empty': '这个工作区还没有规则',
  'rules.emptyFiltered': '没有符合条件的规则',
  'rules.clearFilters': '清除筛选',
  'rules.budget': '注入预算 {used} / {budget}',
  'rules.budgetHint': '所有在范围内的规则正文合计占用的字节数，对比一次注入的上限；超出的部分会在注入时被省略或截断。',
  'rules.injectionOff': '当前组合无法注入规则：{notes}',
  'rules.loaderOff': '按需加载工具 rules_load 未注册（tools 服务不可用、注册失败或规则模块被关闭），智能与手动生效的规则模型无法自己加载。{notes}',
  'rules.warningsTitle': '读取规则时的提示',
  'rules.dialogNew': '新建规则',
  'rules.dialogEdit': '编辑规则',
  'rules.fieldName': '名称',
  'rules.fieldNameHint': '小写字母、数字、连字符；同时是文件名与 @rule:<名字> 的解析键',
  'rules.fieldMode': '生效方式',
  'rules.fieldDescription': '描述',
  'rules.fieldDescriptionHint': '智能生效时它是模型判断是否相关的唯一依据，必须写清适用场景',
  'rules.descriptionRequired': '智能生效的规则必须写描述',
  'rules.nameTaken': '同一目录层已有同名规则',
  'rules.globalModeHint': '全局规则始终生效（忽略它的 frontmatter）。',
  'rules.advanced': '直接编辑 frontmatter',
  'rules.fieldFrontmatter': 'frontmatter 原文',
  'rules.fieldFrontmatterHint': '只写两道 --- 围栏之间的部分。手改的 alwaysApply 必须是 true 或 false，否则保存会失败并返回这里修改。',
  'rules.alwaysApplyInvalid': 'alwaysApply 必须是 true 或 false',
  'rules.frontmatterNameMismatch': 'frontmatter 里的 name 必须与规则名一致',
  'rules.fieldScope': '保存到',
  'rules.scopeProject': '工作区',
  'rules.scopeGlobal': '全局',
  'rules.scopeProjectHint': '写入 {dir}/.dsh/rules/{file}，只在包含该目录的会话里生效。',
  'rules.scopeGlobalHint': '写入全局规则目录的 {file}，在所有会话里始终生效。',
  'rules.fieldBody': '规则正文',
  'rules.fieldBodyHint': 'Markdown；始终生效的规则会整段进入模型的上下文',
  'rules.bodyTooLarge': '正文超过大小上限',
  'rules.delete.title': '删除规则',
  'rules.delete.confirm': '确定删除规则「{name}」吗？',
  'rules.delete.trash': '文件会移到同目录的 .trash 里（{path}），不会直接销毁。',
  'rules.saved': '已保存规则',
  'rules.deleted': '已把规则移到 .trash',
  'rules.action.enableGlobal': '全局启用此规则',
  'rules.action.disableGlobal': '全局禁用此规则',
  'rules.action.enableWorkspace': '仅在本工作区启用',
  'rules.action.disableWorkspace': '仅在本工作区禁用',
  'rules.disclaimer.scope': '会话目录到仓库根链上的规则始终在范围内；其它目录的规则只有在其中文件被提及或读、写、改后才进入范围。',
  'rules.disclaimer.mention': '手动与智能规则可以在输入框里用 @rule:<名字> 提及；智能规则也会由模型在相关时用 rules_load 工具加载。',
  'rules.disclaimer.notSystem': '规则正文只作为一条 user 角色的 system-reminder 追加，不会写入系统提示。',
  'modules.rules': '规则管理',
  'modules.rulesHint': '管理全局与文件夹规则：始终生效的规则整段注入上下文，智能与手动生效的按需加载。',
  'modules.rulesEmpty': '还没有规则',

}

/** English copy. */
export const en: Dictionary = {
  'entry.label': 'Plugin manager',
  title: 'Skills',
  'stats.line': '{total} skills · {enabled} enabled · {disabled} disabled',
  refresh: 'Refresh',
  refreshing: 'Refreshing',
  upload: 'Upload',

  'tab.extensions': 'Extensions',
  'tab.mcp': 'MCP',
  'tab.skills': 'Skills',
  'tab.agents': 'Agents',
  'tab.empty.extensions': 'Third-party plugin bundles are not supported yet',
  'tab.empty.mcp': 'The MCP module is switched off in settings',
  'tab.empty.agents': 'Manage agents in the session preset',
  'tab.emptyHint': 'This entry has nothing to manage yet.',
  'tab.disabledHint': 'This module is switched off in Settings → Modules',

  'search.placeholder': 'Search name or description',
  'search.label': 'Search skills',
  'search.clear': 'Clear search',
  'scope.all': 'All',
  'scope.global': 'Global',
  'scope.workspace': 'Workspace',
  'scope.extension': 'Extensions',
  'scope.builtin': 'Built-in',
  'status.all': 'All',
  'status.enabled': 'Enabled',
  'status.disabled': 'Disabled',
  'status.label': 'Status filter',
  'filter.scope': 'Source filter',
  'workspace.label': 'Workspace',
  'workspace.missing': 'directory missing',

  'settings.title': 'Settings',
  'settings.workspaceRule': 'Starting workspace',
  'settings.workspaceRuleHint': 'The panel first restores the workspace you were last on. This rule only decides the first load: a fresh browser, or after that workspace is gone.',
  'settings.rule.registryFirst': 'First in the list',
  'settings.rule.registryFirstHint': 'Follows the order the GUI lists workspaces in.',
  'settings.rule.latestSession': 'Workspace of the latest session',
  'settings.rule.latestSessionHint': 'Uses the workspace of the most recently created session; falls back to the first one.',
  'settings.storageHint': 'Preferences live in settings.json in the DSH state directory and survive a plugin reload.',
  'settings.loadFailed': 'Failed to read settings: {error}',
  'settings.saveFailed': 'Failed to save: {error}',
  'settings.notices': 'Notices',
  'settings.notices.on': 'Show',
  'settings.notices.off': 'Hide',
  'settings.notices.hint': 'When hidden this notice never pops up again until you turn it back on here.',
  'settings.retention': 'Workspace retention',
  'settings.retentionHint': 'When a workspace is removed from the GUI its skill configuration is kept for a while, and sessions working in that directory keep applying it.',
  'settings.retention.keep': 'Keep',
  'settings.retention.drop': 'Do not keep',
  'settings.retention.days': 'Retention (days)',
  'settings.retention.custom': '1–365 days',
  'settings.retention.preset': '{days} days',
  'settings.retention.forever': 'There is no permanent retention: the configuration is deleted once the window passes and no session uses the directory.',
  'settings.retention.dropHint': 'Without retention the configuration is deleted as soon as the workspace is removed (a live session still defers it).',
  'settings.cleanup': 'Cleanup',
  'settings.cleanupHint': 'Records that cannot take effect after reconciliation can be removed here; configurations inside their retention window are not included.',
  'settings.cleanup.loading': 'Checking…',
  'settings.cleanup.failed': 'Check failed: {error}',
  'settings.cleanup.missingRoots': 'Directory is gone: {roots} paths / {records} records',
  'settings.cleanup.staleSkills': 'Skill file is gone: {skills} skills / {records} records',
  'settings.cleanup.retired': 'Awaiting cleanup (retained): {roots} paths',
  'settings.cleanup.retiredHint': 'Deleted automatically once the window passes and no session uses these directories; re-registering the workspace asks whether to restore them.',
  'settings.cleanup.retiredEntry': '{days} days left · {records} records',
  'settings.cleanup.collapsed': 'Collapsed {count} duplicate records while loading.',
  'settings.cleanup.none': 'Nothing to clean up.',
  'settings.cleanup.run': 'Clean up',
  'settings.cleanup.confirm': 'Clean up',
  'settings.cleanup.confirmHint': 'This deletes {count} records:',
  'settings.cleanup.more': '…and {count} more',
  'settings.cleanup.done': 'Removed {count} records.',
  'settings.timing': 'When changes take effect',
  'settings.timing.live': 'A toggle here is written immediately and the panel sees it at once; new conversations start from it. An existing conversation does not change mid-flight: the new configuration applies once that agent finishes, or when you interrupt and send a new instruction; a harness restart also applies it.',
  'settings.timing.file': 'If a skill file was changed or deleted outside this panel, press refresh, switch page, or re-enter the plugin manager to rescan; the result never comes from a stale cache.',

  'settings.install': 'Install defaults',
  'settings.installHint': 'The upload dialog prefills these; each upload can still change them for that one install.',
  'settings.install.global': 'Global installs',
  'settings.install.workspace': 'Workspace installs',
  'settings.install.home': 'Default directory',
  'settings.install.mode': 'Method',
  'settings.install.dsh': '.dsh',
  'settings.install.agents': '.agents',
  'settings.install.copy': 'Copy',
  'settings.install.link': 'Link',
  'settings.install.copyHint': 'Copy: the skill files are written into the target directory, so the source folder can move or be deleted afterwards.',
  'settings.install.linkHint': 'Link: the target directory holds one link to the source folder, so edits to the source apply immediately. An archive or GitHub source has no folder to keep, so it falls back to a copy.',
  'settings.install.globalDefault': 'Global default: ~/.dsh/skills + copy',
  'settings.install.workspaceDefault': 'Workspace default: .agents/skills + link',

  'settings.preview': 'Skill preview',
  'settings.previewHint': 'How a double-clicked skill preview occupies the workspace: squeezing places it beside the list, covering floats it above. Neither ever covers the shell global header.',

  'notice.disable.title': 'What workspace disable does',
  'notice.disable.global': 'A global disable only turns off model invocation; /name still works.',
  'notice.disable.workspace': 'A workspace disable turns off both model invocation and /name: a disabled skill has no body for /name to load.',
  'notice.disable.hint': 'That is deliberate: leaving /name available would open an entry that fails when it loads.',
  'notice.disable.ack': 'Got it',
  'notice.disable.silence': 'Do not show again',

  'restore.title': 'Restore this workspace configuration?',
  'restore.body': 'The old skill configuration for this workspace is still inside its retention window, {days} days left before it is deleted.',
  'restore.hint': 'Restoring re-activates the old configuration; discarding deletes it permanently (no trash) and keeps the workspace as it is now.',
  'restore.confirm': 'Restore',
  'restore.discard': 'Discard and delete',
  'restore.banner': 'This workspace has an old configuration waiting ({days} days left):',

  'group.workspace-dsh': 'Workspace .dsh/skills',
  'group.workspace-agents': 'Workspace .agents/skills',
  'group.custom': 'Custom directories',
  'group.global-dsh': 'Global ~/.dsh/skills',
  'group.global-agents': 'Global ~/.agents/skills',
  'group.builtin': 'DSH built-in',
  'group.extension': 'Extensions',
  'row.userOnlyTag': 'Manual only',
  'row.userOnlyHint': 'The model does not see it; it still loads when you type /name',
  'row.shadowedTag': 'Shadowed',
  'row.shadowedHint': 'A stronger source "{source}" wins this name; this row is not loaded',
  'row.workspaceTag': 'Workspace',
  'row.providerTag': 'Provider',
  'row.unavailableTag': 'Unavailable',
  'row.unavailableHint': 'A workspace disable turns off model invocation and the /name command',
  'row.orphanedPill': 'Stale config',
  'row.orphanedNote': 'The skill file is gone; only the override record remains',
  'row.clearConfig': 'Clear',
  'row.clearConfigHint': 'Delete this workspace override record',
  'row.linkedTag': 'Link',
  'row.linkedHint': 'This skill is a link to its source folder; deleting removes the link only',
  'list.noDescription': '(no description)',
  'list.count': '{count}',
  'list.incomplete': 'Some sources failed to load; results may be incomplete',
  'list.warnings': '{count} notices',
  'list.retry': 'Retry',
  'list.expand': 'Expand',
  'list.collapse': 'Collapse',
  'list.error': 'Failed to load: {error}',
  'list.empty': 'No skills found',
  'list.emptyFiltered': 'No skills match the filters',
  'list.clearFilters': 'Clear filters',

  'switch.submenu': 'How to enable',
  'split.enable': 'Enable',
  'split.enableWorkspace': 'Enable (workspace)',
  'split.disable': 'Disable',
  'split.disableWorkspace': 'Disable (workspace)',
  'statusPill.globalEnabled': 'Globally enabled',
  'statusPill.globalDisabled': 'Globally disabled',
  'statusPill.workspaceEnabled': 'Enabled in this workspace',
  'statusPill.workspaceDisabled': 'Disabled in this workspace',
  'reason.providerBacked': 'A provider skill can only be toggled per workspace',
  'reason.noFile': 'This skill has no writable file',

  'action.more': 'More actions',
  'action.enableGlobal': 'Enable this skill globally',
  'action.disableGlobal': 'Disable this skill globally',
  'action.enableWorkspace': 'Enable it in this workspace only',
  'action.disableWorkspace': 'Disable it in this workspace only',
  'action.edit': 'Edit',
  'action.duplicate': 'Duplicate as template',
  'action.delete': 'Delete',

  'upload.title': 'Upload a skill',
  'upload.sourceGithub': 'GitHub',
  'upload.sourceFolder': 'Local folder',
  'upload.sourceZip': 'ZIP',
  'upload.githubLabel': 'SKILL.md URL',
  'upload.folderLabel': 'Folder path',
  'upload.zipLabel': 'ZIP archive',
  'upload.pickFolder': 'Choose folder',
  'upload.pickZip': 'Choose archive',
  'upload.folderPlaceholder': '/absolute/path/to/my-skill',
  'upload.zipPlaceholder': '/absolute/path/to/my-skill.zip',
  'upload.zipEmpty': 'No archive chosen',
  'upload.nameLabel': 'Skill name',
  'upload.targetLabel': 'Install to',
  'upload.targetGlobal': 'Global',
  'upload.targetWorkspace': 'Workspace',
  'upload.homeLabel': 'Directory',
  'upload.homeDsh': '.dsh',
  'upload.homeAgents': '.agents',
  'upload.resolvedGlobal': '~/{home}/skills',
  'upload.resolvedWorkspace': 'Workspace {home}/skills',
  'upload.fromSettings': 'from the settings default',
  'upload.modeLabel': 'Method',
  'upload.modeCopy': 'Copy',
  'upload.modeLink': 'Link',
  'upload.modeCopyHint': 'The files are copied into the target directory, so the source folder can move or be deleted afterwards.',
  'upload.modeLinkHint': 'The target directory holds one link to the source folder, so edits to the source apply immediately.',
  'upload.modeLinkFallback': 'This source has no lasting folder, so it will be copied.',
  'upload.detected': '{count} skills detected',
  'upload.detectedFiles': '{count} files',
  'upload.detectFailed': 'Detection failed: {error}',
  'upload.detectRetry': 'Detect again',
  'upload.itemsLabel': 'Detected skills',
  'upload.installAll': 'Install ({count})',
  'upload.declaredName': 'SKILL.md declares {name}',
  'upload.selectedCount': '{selected} of {total} selected',
  'upload.selectAll': 'Select all',
  'upload.selectInvert': 'Invert',
  'upload.selectRow': 'Select {name}',
  'upload.selectHint': 'Tick the skills to install; names are editable and a whole row toggles the tick.',
  'upload.submit': 'Upload',
  'upload.submitting': 'Uploading',
  'upload.result': 'Installed: {name}',
  'upload.skipped': 'Skipped: {name} ({reason})',
  'upload.warnings': 'Notices',
  'create.title': 'New skill',
  'create.description': 'Description',
  'create.whenToUse': 'When to use',
  'create.content': 'Body',
  'create.submit': 'Create',
  'edit.title': 'Edit skill',
  'edit.submit': 'Save',
  'delete.title': 'Delete skill',
  'delete.confirm': 'Delete "{name}"? The files move to .trash and can be restored.',
  'delete.confirmLinked': 'Delete the link "{name}"? Only the link is removed; the source folder is untouched.',
  'common.cancel': 'Cancel',
  'common.close': 'Close',
  'common.confirm': 'Confirm',
  'common.nameInvalid': 'The name must use lowercase letters, digits and hyphens',
  browse: 'Browse',
  'browse.title': 'Choose a folder',
  'browse.up': 'Up',
  'browse.choose': 'Use this folder',
  'browse.empty': 'No subfolders here',
  'browse.loading': 'Loading',

  // ---- MCP --------------------------------------------------------------
 'mcp.title': 'MCP',
 'mcp.add': 'New MCP server',
 'mcp.global.enable': 'Enable globally (all servers)',
 'mcp.global.disable': 'Disable globally (delete mcp.json)',
 'mcp.global.enabledHint': 'Globally enabled: {file} exists, so every repository server is enabled for every workspace.',
 'mcp.global.disabledHint': 'Globally disabled: {file} does not exist; each workspace enables only the servers in its .agent/mcp.json.',
 'mcp.global.confirmDisableTitle': 'Disable MCP globally',
 'mcp.global.confirmDisableBody': 'The global config file mcp.json will be deleted. Servers already enabled in a workspace’s .agent/mcp.json are not affected.',
 'mcp.workspace.clear': 'Clear workspace MCP',
 'mcp.workspace.clearTitle': 'Clear workspace MCP config',
 'mcp.workspace.clearBody': 'The current workspace’s .agent/mcp.json will be deleted, disabling its workspace-enabled MCP servers. The global config is not affected.',
 'mcp.workspace.enabledHint': 'Workspace enabled: {file} lists {count} server(s).',
 'mcp.workspace.disabledHint': 'Workspace disabled: {file} does not exist or is empty.',
 'mcp.workspace.info': 'MCP uses this plugin’s own repository and config files: global enable writes mcp.json with every repository server (delete it to disable globally); workspace enable adds entries to that workspace’s .agent/mcp.json (remove entries or delete the file to disable there). The two layers are a union and the official connector config is never read or written.',
  'mcp.addGlobal': 'New global MCP server',
  'mcp.addWorkspace': 'New workspace MCP server',
  'mcp.stats.line': '{total} servers · {enabled} effective here · {disabled} inactive here',
  'mcp.scope.all': 'All',
  'mcp.scope.global': 'Global',
  'mcp.scope.workspace': 'Workspace',
  'mcp.transport.stdio': 'Local command',
  'mcp.transport.http': 'URL',
 'mcp.row.workspaceTag': 'This workspace only',
 'mcp.row.workspaceTagHint': 'This server exists only in the current workspace’s .agent/mcp.json, not in the repository.',
  'mcp.row.lazyTag': 'On demand',
  'mcp.row.lazyHint': 'Tools are not all declared up front; the model loads them when needed',
  'mcp.row.noDescription': '(no description)',
  'mcp.row.pausedPill': 'Configuration paused',
  'mcp.row.profileTag': 'Profile config',
  'mcp.row.profileHint': 'Custom MCP server declared in the profile composition (run by the MCP manager); this panel shows its state read-only',
  'mcp.statusPill.profile': 'Profile config (read-only)',
  'mcp.split.enable': 'Enable',
  'mcp.split.disable': 'Disable',
  'mcp.split.enableWorkspace': 'Enable (workspace)',
  'mcp.split.disableWorkspace': 'Disable (workspace)',
  'mcp.statusPill.globalEnabled': 'Globally enabled',
  'mcp.statusPill.globalDisabled': 'Globally disabled',
  'mcp.statusPill.workspaceEnabled': 'Enabled in this workspace',
  'mcp.statusPill.workspaceDisabled': 'Disabled in this workspace',
  'mcp.action.enableGlobal': 'Enable this MCP server globally',
  'mcp.action.disableGlobal': 'Disable this MCP server globally',
  'mcp.action.enableWorkspace': 'Enable it here (clears the workspace disable)',
  'mcp.action.enableWorkspaceOnly': 'Enable it in this workspace only: the plugin keeps the server running for this workspace while other workspaces keep it hidden',
  'mcp.action.disableWorkspace': 'Disable it in this workspace only',
  'mcp.action.test': 'Test connection',
  'mcp.action.reconnect': 'Reconnect',
  'mcp.reason.failed': 'Failed to start or connect; the notice above says why',
  'mcp.reason.paused': 'This workspace has an old configuration waiting; every switch is paused until it is answered',
  'mcp.reason.unsupported': 'This composition has no MCP client, so no server can start',
  'mcp.reason.notRunning': 'The server is not running, so there is nothing to reconnect',
  'mcp.runtime.connected': 'Connected',
  'mcp.runtime.connecting': 'Connecting',
  'mcp.runtime.reconnecting': 'Reconnecting',
  'mcp.runtime.failed': 'Connection failed',
  'mcp.runtime.waiting': 'Waiting for authorization or credentials',
  'mcp.runtime.disabled': 'Not running',
  'mcp.runtime.unknown': 'Unknown state',
  'mcp.runtime.toolCount': '{count} tools',
 'mcp.timing.title': 'MCP configuration & isolation',
 'mcp.timing.live': 'MCP server definitions live in this plugin’s own repository (mcp-repo.json) and enablement is decided by this plugin’s own config files; nothing syncs with official Connectors.',
 'mcp.timing.scope': 'Global enable writes the whole repository into mcp.json (delete the file to disable globally); workspace enable writes entries into <workspace>/.agent/mcp.json (remove entries or delete the file to disable there). The layers are a union; official MCP config, connectors and services are untouched.',
  'mcp.list.unavailable': 'This composition has no MCP client service. Configurations below are still saved, but nothing will start.',
  'mcp.list.empty': 'No custom MCP servers yet',
  'mcp.list.emptyHint': 'Add one on the official Connectors page, or click “Add MCP server” above; both pages stay in sync.',
  'mcp.list.emptyFiltered': 'No MCP servers match the filters',
  'mcp.form.create': 'New MCP server',
  'mcp.form.edit': 'Edit MCP server',
  'mcp.form.name': 'Name',
  'mcp.form.nameHint': 'Letters, digits, - and _, at most 32 characters; tools become mcp__name__tool.',
  'mcp.form.description': 'Description',
  'mcp.form.descriptionHint': 'Optional; only used to recognise the row in the list.',
  'mcp.form.transport': 'Connection',
  'mcp.form.stdio': 'Local command',
  'mcp.form.http': 'URL',
  'mcp.form.command': 'Command',
  'mcp.form.commandHint': 'For example npx or node. The command runs with your permissions.',
  'mcp.form.args': 'Arguments',
  'mcp.form.argsHint': 'One argument per line, passed in order.',
  'mcp.form.env': 'Environment',
  'mcp.form.envAdd': 'Add variable',
  'mcp.form.envHint': 'A row marked as a secret is stored as the credential reference ${credential:REF}, not as plain text. REF is normalized from the row name: other characters become _, and a leading digit gets an MCP_ prefix. Different names can normalize to the same REF, so store the credential under the normalized name.',
  'mcp.form.templateHint': 'Every ${...} in environment variables, headers, command, arguments, working directory and URL is validated and expanded as a credential template: only a complete ${credential:REF} is accepted, any other ${...} is refused, and there is no escape syntax.',
  'mcp.form.cwd': 'Working directory',
  'mcp.form.cwdHint': 'Optional; empty uses the DSH working directory.',
  'mcp.form.url': 'URL',
  'mcp.form.headers': 'Headers',
  'mcp.form.headersAdd': 'Add header',
  'mcp.form.headersHint': 'A row marked as a secret is stored as the credential reference ${credential:REF}, not as plain text. REF is normalized from the row name (e.g. X-Api-Key → X_Api_Key). Different names can normalize to the same REF, so store the credential under the normalized name.',
  'mcp.form.auth': 'Authentication',
  'mcp.form.authNone': 'None',
  'mcp.form.authToken': 'Bearer token',
  'mcp.form.authOAuth': 'OAuth',
  'mcp.form.token': 'Token',
  'mcp.form.tokenHint': 'Name an existing credential; the request carries a Bearer reference, not the secret. Characters such as - are normalized to the credential reference grammar (e.g. x-api-key → x_api_key), so store the credential under the normalized name.',
  'mcp.form.tokenRefPreview': 'Uses credential reference ${credential:{ref}}',
  'mcp.form.clientId': 'Client ID (optional)',
  'mcp.form.oauthScope': 'Scope (optional)',
  'mcp.form.toolLoading': 'Tool loading',
  'mcp.form.toolLoadingEager': 'Declare all',
  'mcp.form.toolLoadingLazy': 'On demand',
  'mcp.form.toolLoadingLazyHint': 'On-demand loading saves context when a server has many tools; the model fetches the list first.',
  'mcp.form.rowKey': 'Name',
  'mcp.form.rowValue': 'Value',
  'mcp.form.rowSecret': 'Secret',
  'mcp.form.rowSecretPlaceholder': 'Credential reference: ${credential:{ref}}',
  'mcp.form.rowRemove': 'Remove this row',
  'mcp.form.scope': 'Save to',
  'mcp.form.scopeGlobal': 'Global',
  'mcp.form.scopeWorkspace': 'This workspace',
  'mcp.form.scopeWorkspaceHint': 'Visible here only; switching workspace removes it from the list.',
  'mcp.form.problem.name': 'The name may use letters, digits, - and _, at most 32 characters',
  'mcp.form.problem.nameTaken': 'An MCP server with that name already exists',
  'mcp.form.problem.command': 'A command is required',
  'mcp.form.problem.url': 'A URL is required',
  'mcp.form.problem.urlInvalid': 'Use an http or https address',
  'mcp.form.problem.token': 'Token authentication needs a credential name',
  'mcp.form.problem.rowKey': 'Every row needs a name',
  'mcp.form.save': 'Save',
  'mcp.form.saving': 'Saving',
  'mcp.form.test': 'Test connection',
  'mcp.form.testing': 'Testing',
  'mcp.form.testOk': 'Connected',
  'mcp.form.testTools': 'Connected, {count} tools',
  'mcp.form.testTruncated': 'The tool list was truncated',
  'mcp.form.testFailed': 'Test failed: {message}',
  'mcp.form.riskTitle': 'Run a local command',
  'mcp.form.riskBody': 'Saving runs “{command}” on this computer with your user permissions, outside the sandbox. Only add a command you trust.',
  'mcp.form.riskAck': 'I understand this command runs with my permissions',
  'mcp.form.riskConfirm': 'Save and run',
  'mcp.delete.title': 'Delete MCP server',
  'mcp.delete.body': 'Delete “{name}”? This removes the server from the configuration and deletes the secrets and authorization saved for it.',
  'mcp.delete.keepConfig': 'Other configurations in the workspace list are unaffected.',
  'mcp.delete.confirm': 'Delete',
 'mcp.subtitle': 'Manage the plugin’s own MCP repository and config files: global mcp.json (all servers) and workspace .agent/mcp.json (per-server), fully isolated from official connectors.',
 'mcp.workspace.hint': 'Global enable writes every repository server into mcp.json (delete it to disable globally); workspace enable writes entries into that workspace’s .agent/mcp.json. The layers are a union and official connector config is untouched.',
  'mcp.split.clearOverride': 'Clear workspace override',
  'mcp.action.clearOverride': 'Remove this workspace’s override record and follow the global layer again',
  'mcp.reason.globalDisabled': 'Disabled globally; the server only runs and becomes visible in workspaces that enable it.',
  'mcp.reason.enforcementUnavailable': 'This runtime cannot enforce workspace overrides in sessions (the tools or working-directory service is missing), so workspace switches are disabled.',
  'mcp.reason.workspaceUnavailable': 'No workspace is available, so workspace overrides cannot be written.',
  'mcp.statusPill.effectiveEnabled': 'Effective here: enabled',
  'mcp.statusPill.effectiveDisabled': 'Effective here: disabled',
  'mcp.statusPill.overrideEnabled': 'Workspace override: enable',
  'mcp.statusPill.overrideDisabled': 'Workspace override: disable',
  'mcp.statusPill.overrideIneffective': 'Workspace override has no effect',
  'mcp.override.ineffectiveHint': 'The workspace override says enabled, but the server is disabled globally and has no mounted instance, so it has no effect.',
  'mcp.overrides.error': 'Couldn’t read workspace overrides: {message}',
  'mcp.overrides.pausedBanner': 'This workspace has an old configuration waiting for a restore decision; MCP workspace overrides are paused until you answer.',
  'mcp.overrides.orphans': 'Orphan overrides for servers that no longer exist: {names}',
  'mcp.overrides.clearOrphans': 'Clear orphan overrides',
  'mcp.enforcement.unavailable': 'This runtime cannot enforce workspace overrides in sessions (the tools or working-directory service is missing), so workspace switches are disabled; servers stay managed by official Connectors and the MCP manager.',
  'mcp.enforcement.degraded': 'This runtime cannot enumerate registered MCP tools (possibly a PTC root): calls are still blocked, but tools may remain visible in the model tool list.',
 'mcp.workspace.infoLabel': 'About MCP config files',
  'mcp.row.heldForWorkspace': 'Kept running for workspace',
  'mcp.row.heldForWorkspaceHint': 'Disabled globally, but enabled in these workspaces: {workspaces}',
  'mcp.row.mountSyncing': 'Syncing mount state…',
  'mcp.row.mountError': 'Mount sync failed: {message}',
  'mcp.row.mountNoticeReverted': 'Official switch re-aligned by the plugin',
  'mcp.row.mountNoticeAdopted': 'Official switch adopted as the global state',
  'mcp.addServer': 'Add MCP server',
  'mcp.refresh': 'Refresh',
  'mcp.retry': 'Retry',
  'mcp.sync.live': 'Live sync',
  'mcp.sync.loading': 'Reading official connector data…',
  'mcp.sync.loadingShort': 'Syncing…',
  'mcp.sync.unavailableTitle': 'Official Connectors service unavailable',
  'mcp.sync.unavailableHint': 'This page reads and writes MCP servers through the official Connectors service. Enable the official Connectors plugin, then reload this window and try again.',
  'mcp.sync.unavailableHost': 'This profile cannot hold custom MCP servers: the official Connectors service lacks the config editor, credentials, or MCP manager.',
  'mcp.sync.streamError': 'Couldn’t read the server list: {message}',
  'mcp.sync.streamErrorGeneric': 'Couldn’t read the server list.',
  'mcp.sync.runtimeError': 'Couldn’t read MCP runtime status: {message}',
  'mcp.sync.managerUnavailable': 'The official MCP manager is unavailable: server settings can be edited, but runtime status, connection tests and restarts are unavailable.',
  'mcp.sync.conflict': 'The configuration changed elsewhere and the list was reloaded. Try again.',
  'mcp.sync.refused': 'The change didn’t go through: {message}',
  'mcp.sync.errorAction': 'The action failed: {message}',
  'mcp.row.state.on': 'Enabled',
  'mcp.row.state.off': 'Disabled',
  'mcp.row.state.failed': 'Failed to start',
  'mcp.row.state.gone': 'Missing',
  'mcp.row.inheritedTag': 'Inherited',
  'mcp.row.inheritedHint': 'Added by a higher configuration layer; it can be edited and switched, but not removed here.',
  'mcp.row.unreadableTag': 'Unreadable',
  'mcp.row.unreadableHint': 'The official form cannot read this row (missing serverName, unknown transport, or a __jsExpr expression), so it cannot be edited or switched here; maintain it in the official configuration.',
  'mcp.row.failed': 'Failed to start: {message}',
  'mcp.row.editHint': 'Open this server’s settings',
  'mcp.row.editLabel': 'Edit {name}',
  'mcp.row.enableLabel': 'Enable {name}',
  'mcp.row.probeDisabledOn': 'Enable the server before testing its connection',
  'mcp.row.probeDisabledManager': 'The official MCP manager is unavailable',
  'mcp.row.restart': 'Restart',
  'mcp.row.restarting': 'Restarting…',
  'mcp.row.restartDisabled': 'The server is not configured in the official MCP manager, so it cannot be restarted',
  'mcp.runtime.closed': 'Closed',
  'mcp.runtime.waitingCredentials': 'Waiting for credentials',
  'mcp.runtime.waitingAuthorization': 'Waiting for authorization',
  'mcp.runtime.reconnectingDetail': 'retry {attempt}/{maxAttempts}',
  'mcp.runtime.cleanupUnconfirmed': 'closure not confirmed',
  'mcp.probe.running': 'Testing…',
  'mcp.probe.passed': 'Connected, {count} tools',
  'mcp.probe.passedTruncated': 'Connected, {count} tools (list truncated)',
  'mcp.probe.failed': 'Test failed: {message}',
  'mcp.editor.addTitle': 'Add an MCP server',
  'mcp.editor.editTitle': 'Edit {name}',
  'mcp.editor.back': 'Back to list',
  'mcp.editor.gone': 'This server was removed elsewhere or is no longer an editable row.',
  'mcp.editor.unreadable': 'The official form cannot read this row, so it cannot be edited here; maintain it in the profile config.',
  'mcp.editor.externalChanged': 'The server configuration changed elsewhere in the official Connectors page. Your local changes are unsaved; saving is disabled so they cannot overwrite the external change.',
  'mcp.editor.reloadOfficial': 'Reload official configuration',
  'mcp.editor.mode.label': 'Editor view',
  'mcp.editor.mode.json': 'JSON',
  'mcp.editor.mode.form': 'Form',
  'mcp.editor.jsonLabel': 'Server configuration (JSON)',
 'mcp.editor.jsonHint': 'This JSON describes one MCP server’s connection and is stored only in the plugin’s own repository.',
  'mcp.editor.jsonTemplateHint': 'Write only credential references such as ${credential:REF}, never a real secret. Whole-value references (environment/headers) and Bearer references need a value under Credential values; references elsewhere are kept as-is and use existing credentials.',
  'mcp.editor.format': 'Format',
  'mcp.editor.examples': 'Examples',
  'mcp.editor.example.stdio': 'Local command example',
  'mcp.editor.example.http': 'URL + Bearer example',
  'mcp.editor.example.oauth': 'OAuth example',
  'mcp.editor.useExample': 'Use this example',
  'mcp.editor.secretsTitle': 'Credential values',
 'mcp.editor.secretsHint': 'Secrets are written as ${credential:REF} references, never as plain text; the value entered here is only the reference name.',
  'mcp.editor.secretStored': 'Saved; leave empty to keep it',
  'mcp.editor.secretRequired': 'New credential; required',
  'mcp.editor.secretPlaceholderStored': 'Saved; leave empty to keep it',
  'mcp.editor.secretPlaceholderNew': 'Enter the credential value',
  'mcp.editor.secretRef': 'Credential {ref}',
  'mcp.editor.secretKindToken': 'Bearer token',
  'mcp.editor.secretKindEnv': 'Environment {key}',
  'mcp.editor.secretKindHeader': 'Header {key}',
  'mcp.editor.preservedHint': 'These fields are preserved by the official form and cannot be edited here: {fields}. They can only be changed in the profile config; the JSON view shows them.',
  'mcp.editor.fixJsonFirst': 'Fix the JSON problems and fill the required credential values before switching to the form view.',
  'mcp.editor.notReady': 'Wait until the official Connectors service is ready to save.',
  'mcp.editor.saveBlockedStale': 'Reload the official configuration first.',
  'mcp.editor.probeDirty': 'Testing is disabled while there are unsaved changes; save first.',
  'mcp.editor.delete': 'Delete',
  'mcp.editor.newProbeHint': 'Save the server before testing its connection.',
  'mcp.form.nameFixed': 'An existing server cannot be renamed; official Connectors does not support renaming.',
  'mcp.form.argsAdd': 'Add argument',
  'mcp.form.argLabel': 'Argument {index}',
  'mcp.form.storedSecret': 'Saved; leave empty to keep it',
  'mcp.form.secretValue': 'Credential value',
  'mcp.form.tokenPlaceholder': 'Enter the token value',
  'mcp.form.riskEnableBody': 'Enabling runs “{command}” on this computer with your user permissions, outside the sandbox. Only enable a command you trust.',
  'mcp.form.riskEnableConfirm': 'Enable and run',
  'mcp.problem.at': 'line {line}, column {column}',
  'mcp.problem.name-invalid': 'Use letters, digits, - and _ only, up to 32 characters.',
  'mcp.problem.name-taken': 'A server with this name, or one that differs only in case, - or _, already exists.',
  'mcp.problem.url-invalid': 'Enter an http or https address.',
  'mcp.problem.command-missing': 'Enter a command.',
  'mcp.problem.token-missing': 'Enter a token.',
  'mcp.problem.row-key-missing': 'Every row needs a name.',
  'mcp.problem.row-key-duplicate': 'Names or credential references repeat; names that differ only in case, - or _ also collide.',
  'mcp.problem.row-key-reserved': 'A row cannot be named __jsExpr.',
  'mcp.problem.row-secret-missing': 'A secret row needs a value.',
  'mcp.problem.authorization-header': 'A Bearer token or OAuth server cannot also have an Authorization header.',
  'mcp.problem.name-oauth': 'For OAuth, the name must start with a lowercase letter and contain only lowercase letters, digits and -.',
  'mcp.problem.rename': 'Official Connectors cannot rename an existing server; create a new one and delete the old one.',
  'mcp.problem.ref-shared': 'Credential reference {ref} is also used by another server; official Connectors refuses sharing it.',
  'mcp.problem.oauth-key-shared': 'OAuth credential key {key} is already used by another server.',
  'mcp.problem.secret-ref-new': 'Credential reference {ref} is not used by this server’s previous entry; a new reference must use the derived name {derived} and have a value under Credential values.',
  'mcp.problem.secret-value-missing': 'Enter the value of credential {ref} (for this save only; never written into the JSON).',
  'mcp.problem.json-empty': 'The configuration is empty.',
  'mcp.problem.json-too-long': 'The configuration is too long (64 KB max).',
  'mcp.problem.json-shape': 'The configuration must be a JSON object.',
  'mcp.problem.json-type': 'This field has the wrong type; expected {expected}.',
  'mcp.problem.json-missing': 'Missing required field {field}.',
  'mcp.problem.transport': 'transport must be stdio or streamable-http.',
  'mcp.problem.enabled': 'A server-row config does not accept enabled; use the list switch instead.',
  'mcp.problem.other-transport': 'The current transport ({transport}) does not use this field.',
  'mcp.problem.preserved-new': 'Field {field} is preserved by the official form and cannot be set through the official interface for a new server; edit the profile config instead.',
  'mcp.problem.preserved-change': 'Preserved field {field} cannot be changed here; restore its original value (it can only be changed in the profile config).',
  'mcp.problem.preserved-missing': 'Preserved field {field} was removed from the JSON, but official save preserves it anyway. Restore it or reload.',
  'mcp.problem.oauth-field': 'OAuth field {field} is not part of the previous or a new OAuth config, so the official form will not write it.',
  'mcp.problem.oauth-key': 'A new OAuth credentialKey must be {key} (derived from the name).',
  'mcp.problem.oauth-header-conflict': 'OAuth and an Authorization: Bearer credential token cannot both be configured; choose one.',
  'mcp.problem.expression': '__jsExpr expressions are not supported; the official form cannot edit rows that contain expressions.',
  'mcp.problem.template': 'Invalid template: {occurrence} must be a whole ${credential:REF} token.',
  'mcp.problem.syntax-unexpected-token': 'Unexpected character: {token}',
  'mcp.problem.syntax-unterminated-string': 'The string is not terminated.',
  'mcp.problem.syntax-invalid-escape': 'Invalid escape: {escape}',
  'mcp.problem.syntax-invalid-number': 'Invalid number: {token}',
  'mcp.problem.syntax-unexpected-end': 'The JSON ended unexpectedly.',
  'mcp.problem.syntax-trailing': 'Unexpected content after the JSON value: {token}',
  'mcp.problem.syntax-duplicate-key': 'Duplicate key: {key}',
  'mcp.problem.syntax-control-char': 'The string contains an unescaped control character.',
  'mcp.problem.syntax-too-deep': 'The JSON is nested too deeply.',
  'detail.back': 'Back',
  'detail.backHint': 'Close the preview and return to the skill list',
  'detail.switchView': 'Switch view',
  'detail.switchHint': 'Choose how the preview is shown',
  'detail.mode.side': 'Side preview',
  'detail.mode.sideHint': 'Opens beside the list; neither layering covers the global header',
  'detail.mode.modal': 'Dialog',
  'detail.mode.modalHint': 'Floats over the workspace; Escape or the backdrop closes it',
  'detail.mode.full': 'Full screen',
  'detail.mode.fullHint': 'Takes the whole workspace and hides the list',
  'detail.layering.squeeze': 'Squeeze',
  'detail.layering.squeezeHint': 'The preview and the list share the workspace width',
  'detail.layering.overlay': 'Cover',
  'detail.layering.overlayHint': 'The preview floats over the list, which keeps its width',
  'detail.openHint': 'Click to preview',
  'detail.tabsLabel': 'Preview sections',
  'detail.tab.description': 'Description',
  'detail.tab.metadata': 'Metadata',
  'detail.tab.model': 'Model',
  'detail.tab.extension': 'Extension',
  'detail.row.description': 'Description',
  'detail.row.whenToUse': 'When to use',
  'detail.row.invocation': 'Slash command',
  'detail.row.modelInvocation': 'Invocation',
  'detail.row.scope': 'Source scope',
  'detail.row.globalState': 'Global state',
  'detail.row.workspaceOverride': 'Workspace override',
  'detail.row.sourceRoot': 'Scanned root',
  'detail.row.provider': 'Provider',
  'detail.row.path': 'Skill file',
  'detail.row.model': 'Model',
  'detail.row.extension': 'Extension',
  'detail.state.enabled': 'Enabled',
  'detail.state.disabled': 'Disabled',
  'detail.state.workspaceEnabled': 'Enabled in workspace',
  'detail.state.workspaceDisabled': 'Disabled in workspace',
  'detail.override.enabled': 'Enabled (this workspace)',
  'detail.override.disabled': 'Disabled (this workspace)',
  'detail.override.none': 'No override; follows the global layer',
  'detail.invocation.both': 'The model sees it and /{name} loads it',
  'detail.invocation.manualOnly': 'The model does not see it; /{name} still loads it',
  'detail.invocation.none': 'Neither the model nor /name can use it',
  'detail.modelHint': 'This version does not bind a skill to a model yet: every skill is invoked by the model the session chose.',
  'detail.extensionHint': 'Third-party plugin bundles cannot ship skills yet. Once one can, this tab names the bundle and its version.',
  'detail.meta.title': 'Metadata (front-matter)',
  'detail.meta.empty': 'This skill file\u2019s YAML header declares no fields.',
  'detail.meta.loading': 'Reading metadata\u2026',
  'detail.meta.unavailable': 'This file\u2019s front-matter metadata cannot be read.',
  'detail.meta.expand': 'Show all',
  'detail.meta.collapse': 'Collapse',
  'detail.body': 'Body',
  'detail.edit': 'Edit',
  'detail.editHint': 'Edit this skill body and save it to SKILL.md',
  'detail.save': 'Save',
  'detail.saving': 'Saving',
  'detail.bodyLoading': 'Reading the body…',
  'detail.bodyFailed': 'Could not read the body: {error}',
  'detail.bodyEmpty': 'This skill has no body yet.',
  'detail.saveFailed': 'Could not save: {error}',
  'detail.readOnlyOrphaned': 'The skill file is gone; only the workspace override remains, so there is no body to edit.',
  'detail.readOnlyProvider': 'A plugin provides this skill and owns its body, so it cannot be rewritten here.',
  'detail.readOnlyLinked': 'This skill is a link, so its body belongs to the source folder; edit it there.',
  'detail.readOnlyNoFile': 'This skill has no writable file, so its body cannot be edited.',
  // ---- agents ------------------------------------------------------------
  'agents.intro': "A body is injected into a subagent only when that role is delegated to; the main model sees the description alone.",
  'agents.noDelegation': "This composition has no subagents service, so delegation is unavailable; cards can still be viewed and edited.",
  'agents.empty': "No subagents yet",
  'agents.emptyHint': "Drop a .md file into .dsh/agents or .claude/agents, or use the button above.",
  'agents.new': "New agent",
  'agents.groupWorkspace': "Workspace",
  'agents.groupGlobal': "Global",
  'agents.groupCustom': "Custom directories",
  'agents.shadowedTag': "shadowed",
  'agents.shadowedCount': "{count} more card(s) are shadowed by a same-named card",
  'agents.warningsTitle': "Read notices",
  'agents.shadowedHint': "A card with this name comes from {source}, so this one is not in effect",
  'agents.teamTag': "team",
  'agents.disabledTag': "disabled",
  'agents.readonlyTag': "read-only",
  'agents.readonlyHint': "Read from an external directory; copy it into your own to edit",
  'agents.modelTag': "recommends {model}",
  'agents.bodySize': "body {size}",
  'agents.preview': "Preview",
  'agents.edit': "Edit",
  'agents.copy': "Copy to my directory",
  'agents.delete': "Delete",
  'agents.delete.title': "Delete subagent",
  'agents.delete.confirm': 'Delete "{name}"? The file moves to .trash and can be restored.',
  'agents.copied': "Copied into your directory",
  'agents.deleted': "Moved to .trash",
  'agents.saved': "Saved",
  'agents.disclaimer.tools': "tools / disallowedTools are recorded only and never enforced; a subagent has every tool its parent has.",
  'agents.disclaimer.notSystem': "The body is injected as the subagent's first instruction, not as a system prompt.",
  'agents.disclaimer.mcp': "mcpServers is recorded only; a subagent sees every mounted MCP server.",
  'agents.loadFailed': "Cannot load agents: {error}",
  'agents.dialogNew': "New subagent",
  'agents.dialogEdit': "Edit subagent",
  'agents.fieldName': "Name",
  'agents.fieldNameHint': "Lowercase letters, digits and hyphens; also the file name",
  'agents.fieldDescription': "Description",
  'agents.fieldDescriptionHint': "The only text the main model sees — say when to use this role",
  'agents.fieldWhenToUse': "When to use",
  'agents.fieldModel': "Recommended model",
  'agents.fieldModelHint': "Write provider/model together, or leave empty to follow the delegating agent",
  'agents.fieldTeam': "Act as an agent team",
  'agents.fieldMembers': "Members",
  'agents.fieldMembersHint': "Member card names, comma separated",
  'agents.fieldBody': "Prompt body",
  'agents.fieldBodyHint': "Injected into the subagent session only, never into the main context",
  'agents.fieldScope': "Save to",
  'agents.scopeWorkspace': "Workspace",
  'agents.scopeGlobal': "Global",
  'agents.bodyPreviewTitle': "Prompt body (preview)",
  'agents.title': 'Subagents',
  'agents.stats.line': 'Subagents total {total} · enabled {enabled} · disabled {disabled}',
  'agents.emptyFiltered': 'No subagents match the filters',
  'agents.bodySizeHint': 'The body is injected only when the role is delegated, costing the child session context',
  'agents.infoLabel': 'Subagent runtime notes',
  'settings.agents': 'Subagents',
  'settings.agents.hint': 'Control how subagents enter model context and the first instruction injected into a child when a role is delegated.',
  'settings.agents.behavior': 'Runtime behavior',
  'settings.agents.catalogPrompt': 'Context injection prompt',
  'settings.agents.catalogPromptHint': 'Injected into the main session for the available-subagent catalog; {{agents}} is replaced by the list of enabled roles. Nothing is injected when no subagent is enabled.',
  'settings.agents.delegationPrompt': 'Delegation prompt',
  'settings.agents.delegationPromptHint': "Injected as the subagent's first instruction when a role is delegated; placeholders: {{name}}, {{description}}, {{whenToUse}}, {{body}}, {{team}}, {{members}}.",
  'settings.agents.reset': 'Restore default',
  'settings.agents.resetHint': 'A custom prompt is in use; the default can be restored at any time.',
  'settings.agents.invalidEmpty': 'The prompt cannot be empty',
  'settings.agents.invalidPlaceholder': 'The context injection prompt must include the {{agents}} placeholder',
  'settings.agents.invalidTooLong': 'The prompt is too long (at most {max} characters)',
  'modules.section': 'Modules',
  'modules.title': 'Module management',
  'modules.hint': 'Enable or disable the MCP, subagent and skill modules individually without uninstalling the plugin. Disabling only stops that module; saved configuration is kept.',
  'modules.mcp': 'MCP management',
  'modules.agents': 'Subagent preset management',
  'modules.skills': 'Skill management',
 'modules.mcpHint': 'Manage this plugin’s MCP tab and self-owned runtime. Switching this off stops the plugin’s own MCP servers but keeps its repository and config files; official connectors and their MCP servers are unaffected.',
  'modules.agentsHint': 'Manage subagent preset cards and their global/workspace enablement.',
  'modules.skillsHint': 'Manage skills and their global/workspace enablement.',
  'modules.enabled': 'Enabled',
  'modules.disabled': 'Disabled',
  'modules.toggleOn': 'Enable module',
  'modules.toggleOff': 'Disable module',
  'modules.manage': 'Manage',
  'modules.openPanel': 'Open full manager',
  'modules.loading': 'Loading…',
  'modules.loadFailed': 'Failed to load: {error}',
  'modules.saveFailed': 'Failed to save: {error}',
  'modules.status.enabled': 'Enabled',
  'modules.status.disabled': 'Disabled',
  'modules.moduleDisabledHint': 'This module is disabled in settings. Re-enable it to load data and take effect.',
 'modules.mcpEmpty': 'The plugin’s MCP repository is empty',
  'modules.agentsEmpty': 'No subagents yet',
  'modules.skillsEmpty': 'No skills yet',
  'modules.columns.name': 'Name',
  'modules.columns.status': 'Status',
  'modules.columns.action': 'Action',

  'tab.rules': 'Rules',
  'tab.empty.rules': 'Turn rules on in Settings → Modules',
  'rules.title': 'Rules',
  'rules.new': 'New rule',
  'rules.stats.line': 'Rules total {total} · enabled {enabled} · disabled {disabled} · always {always} · smart {smart} · manual {manual}',
  'rules.search.placeholder': 'Search name, description or path',
  'rules.search.label': 'Search rules',
  'rules.filter.mode': 'Filter by how a rule applies',
  'rules.filter.all': 'All',
  'rules.mode.always': 'Always',
  'rules.mode.smart': 'Smart',
  'rules.mode.manual': 'Manual',
  'rules.mode.alwaysHint': 'The whole body is injected, so the model sees it on every step.',
  'rules.mode.smartHint': 'The body is not injected; the model sees only the name and description and loads it with the rules_load tool when relevant.',
  'rules.mode.manualHint': 'Nothing is injected; a rule applies only when mentioned as @rule:<name> or loaded on demand.',
  'rules.injected.always': 'The whole body',
  'rules.injected.smart': 'Name and description only (loaded on demand)',
  'rules.injected.manual': 'Nothing until mentioned or loaded',
  'rules.groupGlobal': 'Global rules',
  'rules.groupProject': 'Folder rules',
  'rules.groupGlobalHint': 'Read from the global rules directory and always applied; their frontmatter is ignored.',
  'rules.groupProjectHint': 'Read from this directory\'s .dsh/rules (up to 3 nested levels) and RULES.md / .dshrules; frontmatter decides how they apply; names are unique per layer, and the more specific layer wins across layers.',
  'rules.groupLayer': 'Folder rules',
  'rules.groupLayerNamed': 'Folder rules · {name}',
  'rules.addGlobal': 'New in the global rules directory',
  'rules.addProject': 'New in this directory layer',
  'rules.intro': 'Rules are appended by the Host as one user-role system-reminder on agent/pre-step; the system prompt is never changed. A same-name rule uses the more specific directory layer.',
  'rules.info.title': 'About rules',
  'rules.emptyHint': 'Put a Markdown file in the global rules directory or in a workspace .dsh/rules, or create one here.',
  'rules.activation.chain': 'On the chain from the session directory to the repository root, in scope from the start',
  'rules.activation.touched': 'Applies once touched',
  'rules.activation.touchedHint': 'This directory is not on the session directory chain; it enters scope only after a file under it is mentioned or read, written or edited.',
  'rules.activation.touchedLong': 'Not on the session directory chain: in scope only after a file under it is mentioned or read, written or edited',
  'rules.duplicateTag': 'Duplicate',
  'rules.duplicateHint': 'Another file declares this name too; both are listed, but only one takes effect by layer priority (the first loaded when in the same layer).',
  'rules.invalidTag': 'Invalid',
  'rules.invalidHint': 'This rule file cannot be applied (usually alwaysApply is not true/false); it is not injected. Open it to fix it.',
  'rules.shadowedTag': 'Shadowed',
  'rules.shadowedHint': 'A more specific directory layer or a higher-priority file declares the same name ({path}); this one is not applied but stays listed.',
  'rules.linkedTag': 'Linked',
  'rules.linkedHint': 'This rule file is a symbolic link.',
  'rules.readonlyTag': 'Read-only',
  'rules.readonlyHint': 'This rule file cannot be edited or deleted here.',
  'rules.noDescription': '(no description)',
  'rules.bytesHint': 'Body size; it counts against the injection budget',
  'rules.preview': 'Preview',
  'rules.detail.mention': 'Mention',
  'rules.detail.mode': 'Applies',
  'rules.detail.injected': 'The model sees',
  'rules.detail.description': 'Description',
  'rules.detail.activation': 'Scope',
  'rules.detail.path': 'Path',
  'rules.detail.size': 'Size',
  'rules.detail.duplicate': 'Duplicate',
  'rules.detail.enabled': 'Active in this workspace',
  'rules.detail.problem': 'Problem',
  'rules.detail.shadowed': 'Shadowed by',
  'rules.detail.frontmatter': 'Frontmatter',
  'rules.detail.body': 'Rule body',
  'rules.detail.bodyEmpty': 'This rule file has no body.',
  'rules.loadFailed': 'Failed to read the rule: {error}',
  'rules.empty': 'This workspace has no rules yet',
  'rules.emptyFiltered': 'No rules match the filters',
  'rules.clearFilters': 'Clear filters',
  'rules.budget': 'Injection budget {used} / {budget}',
  'rules.budgetHint': 'Total body bytes of the rules in scope against the ceiling of one injection; what exceeds it is omitted or truncated when injecting.',
  'rules.injectionOff': 'Rules cannot be injected in this composition: {notes}',
  'rules.loaderOff': 'The on-demand loader tool rules_load is not registered (no tools service, registration failed, or the rules module is switched off), so the model cannot load smart or manual rules itself. {notes}',
  'rules.warningsTitle': 'Notices while reading rules',
  'rules.dialogNew': 'New rule',
  'rules.dialogEdit': 'Edit rule',
  'rules.fieldName': 'Name',
  'rules.fieldNameHint': 'Lowercase letters, digits and hyphens; also the file name and the @rule:<name> key',
  'rules.fieldMode': 'Applies',
  'rules.fieldDescription': 'Description',
  'rules.fieldDescriptionHint': 'For a smart rule this is the only thing the model judges relevance by, so say when it applies',
  'rules.descriptionRequired': 'A smart rule needs a description',
  'rules.nameTaken': 'A rule of this name already exists in this layer',
  'rules.globalModeHint': 'Global rules always apply (their frontmatter is ignored).',
  'rules.advanced': 'Edit frontmatter directly',
  'rules.fieldFrontmatter': 'Frontmatter text',
  'rules.fieldFrontmatterHint': 'Write only what is between the two --- fences. A hand-edited alwaysApply must be true or false; otherwise saving fails and returns here.',
  'rules.alwaysApplyInvalid': 'alwaysApply must be true or false',
  'rules.frontmatterNameMismatch': 'The frontmatter name must match the rule name',
  'rules.fieldScope': 'Save to',
  'rules.scopeProject': 'Workspace',
  'rules.scopeGlobal': 'Global',
  'rules.scopeProjectHint': 'Writes {dir}/.dsh/rules/{file}; it applies only to sessions inside that directory.',
  'rules.scopeGlobalHint': 'Writes {file} in the global rules directory; it always applies to every session.',
  'rules.fieldBody': 'Rule body',
  'rules.fieldBodyHint': 'Markdown; an always-applied rule enters the model context in full',
  'rules.bodyTooLarge': 'The body exceeds the size limit',
  'rules.delete.title': 'Delete rule',
  'rules.delete.confirm': 'Delete the rule "{name}"?',
  'rules.delete.trash': 'The file moves into .trash beside it ({path}); it is not destroyed.',
  'rules.saved': 'Rule saved',
  'rules.deleted': 'Rule moved to .trash',
  'rules.action.enableGlobal': 'Enable this rule globally',
  'rules.action.disableGlobal': 'Disable this rule globally',
  'rules.action.enableWorkspace': 'Enable it in this workspace only',
  'rules.action.disableWorkspace': 'Disable it in this workspace only',
  'rules.disclaimer.scope': 'Rules on the chain from the session directory to the repository root are always in scope; rules elsewhere enter scope only after a file under them is mentioned or read, written or edited.',
  'rules.disclaimer.mention': 'Smart and manual rules can be mentioned as @rule:<name>; a smart rule is also loaded by the model with the rules_load tool when relevant.',
  'rules.disclaimer.notSystem': 'Rule text is appended as one user-role system-reminder; it is never written into the system prompt.',
  'modules.rules': 'Rule management',
  'modules.rulesHint': 'Manage global and folder rules: an always-applied rule is injected in full, while smart and manual rules are loaded on demand.',
  'modules.rulesEmpty': 'No rules yet',

}

/** Values substituted into a message. */
export type MessageValues = Record<string, string | number>

/** Translate one key, substituting `{name}` placeholders. */
export function format(key: MessageKey, values: MessageValues | undefined, dictionary: Dictionary): string {
  const template = dictionary[key]
  if (values === undefined) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = values[name]
    return value === undefined ? match : String(value)
  })
}
