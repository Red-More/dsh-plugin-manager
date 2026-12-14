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
  'detail.openHint': '双击打开预览',
  'detail.tabsLabel': '预览分区',
  'detail.tab.description': '描述',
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
  'detail.openHint': 'Double-click to preview',
  'detail.tabsLabel': 'Preview sections',
  'detail.tab.description': 'Description',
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
