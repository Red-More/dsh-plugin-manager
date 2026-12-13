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
  | 'workspace.all'
  | 'workspace.missing'
  // groups and rows
  | 'group.workspace-dsh'
  | 'group.workspace-agents'
  | 'group.custom'
  | 'group.global-dsh'
  | 'group.global-agents'
  | 'group.builtin'
  | 'group.extension'
  | 'row.enabled'
  | 'row.disabled'
  | 'row.enabledScoped'
  | 'row.disabledScoped'
  | 'row.globalHint'
  | 'row.userOnlyTag'
  | 'row.userOnlyHint'
  | 'row.shadowedTag'
  | 'row.shadowedHint'
  | 'row.workspaceTag'
  | 'row.providerTag'
  | 'row.layersHint'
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
  | 'menu.globalLayer'
  | 'menu.globalOn'
  | 'menu.globalOff'
  | 'menu.workspaceLayer'
  | 'menu.wsDefault'
  | 'menu.wsOn'
  | 'menu.wsOff'
  | 'override.default'
  | 'override.enabled'
  | 'override.disabled'
  | 'reason.providerBacked'
  | 'reason.noFile'
  // row actions
  | 'action.more'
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
  'workspace.all': '全部工作区',
  'workspace.missing': '目录不存在',

  'group.workspace-dsh': '当前工作区 .dsh/skills',
  'group.workspace-agents': '当前工作区 .agents/skills',
  'group.custom': '自定义目录',
  'group.global-dsh': '全局 ~/.dsh/skills',
  'group.global-agents': '全局 ~/.agents/skills',
  'group.builtin': 'DSH 内置',
  'group.extension': '拓展',
  'row.enabled': '已启用',
  'row.disabled': '已禁用',
  'row.enabledScoped': '已启用（工作区）',
  'row.disabledScoped': '已禁用（工作区）',
  'row.globalHint': '全局：{global} · 本工作区：{scoped} · 点击切换全局状态',
  'row.userOnlyTag': '仅手动调用',
  'row.userOnlyHint': '该技能关闭了模型调用，仍可在输入框用 /技能名 手动调用',
  'row.shadowedTag': '被覆盖',
  'row.shadowedHint': '同名的更强来源「{source}」生效，本行不会加载',
  'row.workspaceTag': '工作区',
  'row.providerTag': '插件',
  'row.layersHint': '全局 {global} · 工作区 {override}',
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
  'menu.globalLayer': '全局',
  'menu.globalOn': '全局启用',
  'menu.globalOff': '全局禁用',
  'menu.workspaceLayer': '本工作区',
  'menu.wsDefault': '跟随全局',
  'menu.wsOn': '本工作区启用',
  'menu.wsOff': '本工作区禁用',
  'override.default': '默认',
  'override.enabled': '启用',
  'override.disabled': '禁用',
  'reason.providerBacked': '插件提供的技能只能在本工作区禁用',
  'reason.noFile': '该技能没有可写的文件',

  'action.more': '更多操作',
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
  'workspace.all': 'All workspaces',
  'workspace.missing': 'directory missing',

  'group.workspace-dsh': 'Workspace .dsh/skills',
  'group.workspace-agents': 'Workspace .agents/skills',
  'group.custom': 'Custom directories',
  'group.global-dsh': 'Global ~/.dsh/skills',
  'group.global-agents': 'Global ~/.agents/skills',
  'group.builtin': 'DSH built-in',
  'group.extension': 'Extensions',
  'row.enabled': 'Enabled',
  'row.disabled': 'Disabled',
  'row.enabledScoped': 'Enabled (workspace)',
  'row.disabledScoped': 'Disabled (workspace)',
  'row.globalHint': 'Global: {global} · this workspace: {scoped} · click to toggle global',
  'row.userOnlyTag': 'Manual only',
  'row.userOnlyHint': 'Model invocation is off; it still loads when you type /name',
  'row.shadowedTag': 'Shadowed',
  'row.shadowedHint': 'A stronger source "{source}" wins this name; this row is not loaded',
  'row.workspaceTag': 'Workspace',
  'row.providerTag': 'Provider',
  'row.layersHint': 'Global {global} · workspace {override}',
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
  'menu.globalLayer': 'Global',
  'menu.globalOn': 'Enable globally',
  'menu.globalOff': 'Disable globally',
  'menu.workspaceLayer': 'This workspace',
  'menu.wsDefault': 'Follow global',
  'menu.wsOn': 'Enable here',
  'menu.wsOff': 'Disable here',
  'override.default': 'default',
  'override.enabled': 'on',
  'override.disabled': 'off',
  'reason.providerBacked': 'A provider skill can only be disabled per workspace',
  'reason.noFile': 'This skill has no writable file',

  'action.more': 'More actions',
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
