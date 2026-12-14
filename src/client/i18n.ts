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
  | 'upload.nameLabel'
  | 'upload.nameHint'
  | 'upload.targetLabel'
  | 'upload.targetGlobal'
  | 'upload.targetWorkspace'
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

/** One dictionary: every key, no gaps. */
export type Dictionary = { readonly [K in MessageKey]: string }

/** Chinese copy. */
export const zh: Dictionary = {
  'entry.label': '技能管理',
  title: 'Skills',
  'stats.line': '技能总数 {total} · 已启用 {enabled} · 已禁用 {disabled}',
  refresh: '刷新',
  refreshing: '刷新中',
  upload: '上传',

  'tab.extensions': '拓展',
  'tab.mcp': 'MCP',
  'tab.skills': '技能',
  'tab.agents': '智能体',
  'tab.empty.extensions': '暂不支持第三方插件包',
  'tab.empty.mcp': 'MCP 服务器请在「设置 → MCP」中管理',
  'tab.empty.agents': '智能体请在会话的预设中管理',
  'tab.emptyHint': '该入口暂无可管理的内容。',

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
  'settings.timing.file': '如果技能文件是在面板之外被修改或删除的，点刷新、切换页面或重新进入技能管理即可重新扫描；扫描结果不依赖旧缓存。',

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
  'upload.nameLabel': '技能名称',
  'upload.nameHint': '小写字母、数字和连字符',
  'upload.targetLabel': '安装位置',
  'upload.targetGlobal': '全局 ~/.dsh/skills',
  'upload.targetWorkspace': '工作区 .dsh/skills',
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
}

/** English copy. */
export const en: Dictionary = {
  'entry.label': 'Skill manager',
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
  'tab.empty.mcp': 'Manage MCP servers in Settings → MCP',
  'tab.empty.agents': 'Manage agents in the session preset',
  'tab.emptyHint': 'This entry has nothing to manage yet.',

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
  'settings.timing.file': 'If a skill file was changed or deleted outside this panel, press refresh, switch page, or re-enter the skill manager to rescan; the result never comes from a stale cache.',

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
  'upload.nameLabel': 'Skill name',
  'upload.nameHint': 'lowercase letters, digits and hyphens',
  'upload.targetLabel': 'Install to',
  'upload.targetGlobal': 'Global ~/.dsh/skills',
  'upload.targetWorkspace': 'Workspace .dsh/skills',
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
