/**
 * 规则模块的纯视图逻辑。
 *
 * 和 `agent-view.ts`、`mcp-view.ts` 一样刻意不依赖 React：分组的语义、搜索的命中
 * 顺序、计数、启停状态与动作、以及「由名字推导文件名」这类规则都能直接单测。
 *
 * 这里有一个和技能/MCP 模块不同、必须写清楚的决定：**列表不重排**。宿主按
 * 「全局 → 仓库根 → 各级子目录（越靠近 cwd 越靠后）」给出加载顺序，而「更具体的
 * 规则排在后面、同名时更具体的优先」正是规则的优先级。面板按搜索命中名次重排就会
 * 让屏幕上的先后和模型看到的先后不一致，所以命中名次只用来**过滤**，不用来排序。
 *
 * @module dsh-plugin-manager/client/rules-view
 */

import { RULE_MODES, type RuleMode, type RuleRow } from '../shared/rules-types.js'
import type { ScopeFilter, StatusFilter } from '../shared/types.js'
import type { MessageKey } from './i18n.js'
import type { Translate } from './hooks.js'

/** 一个规则分组：全局目录，或某个项目目录层。 */
export interface RuleGroup {
  /** 折叠状态与 React key 用的稳定标识。 */
  readonly key: string
  /** 这一组属于哪个来源桶。 */
  readonly scope: 'global' | 'workspace'
  /** 项目层的绝对目录（`scopeDir`）；全局组为 null。 */
  readonly dir: string | null
  /** 组内规则，保持宿主的加载顺序。 */
  readonly rows: readonly RuleRow[]
}

/** 生效方式的过滤器：全部，或三种模式之一。 */
export type RuleModeFilter = 'all' | RuleMode

/** 当前的过滤条件。 */
export interface RuleFilter {
  readonly query: string
  readonly scope: ScopeFilter
  readonly status: StatusFilter
  readonly mode: RuleModeFilter
}

/**
 * 按目录层分组，保持宿主的加载顺序。
 *
 * 一组就是「一个目录层的规则」：全局目录、仓库根、各级子目录。分组顺序按规则首次
 * 出现的顺序，正好是宿主给出的加载顺序（广到窄）。面板因此能直接看出同层规则在
 * 哪里，以及哪一层的规则会盖过哪一层。
 *
 * @param rules - 宿主给出的规则，按加载顺序。
 * @returns 非空的分组，顺序固定。
 */
export function groupRules(rules: readonly RuleRow[]): RuleGroup[] {
  const groups: RuleGroup[] = []
  const byKey = new Map<string, { scope: 'global' | 'workspace'; dir: string | null; rows: RuleRow[] }>()
  for (const row of rules) {
    const key = row.origin === 'global' ? 'global' : `layer:${row.scopeDir}`
    const existing = byKey.get(key)
    if (existing !== undefined) {
      existing.rows.push(row)
      continue
    }
    const created = {
      scope: row.origin === 'global' ? 'global' as const : 'workspace' as const,
      dir: row.origin === 'global' ? null : row.scopeDir,
      rows: [row],
    }
    byKey.set(key, created)
    groups.push({ key, ...created })
  }
  return groups
}

/**
 * 搜索命中名次：0 名字，1 描述，2 展示路径，未命中为 undefined。
 *
 * 展示路径也参与匹配，因为「那条放在 packages/api 下的规则」是用户真正会输入的
 * 检索词，而这个名字在列表里没有任何别的位置。
 *
 * @param row - 一条规则。
 * @param needle - 已转小写的查询串。
 * @returns 名次，或 undefined。
 */
export function ruleMatchRank(row: RuleRow, needle: string): number | undefined {
  if (needle === '') return 0
  if (row.name.toLowerCase().includes(needle)) return 0
  if (row.description.toLowerCase().includes(needle)) return 1
  if (row.displayPath.toLowerCase().includes(needle)) return 2
  return undefined
}

/** 一条规则是否通过来源过滤。 */
function inScope(row: RuleRow, scope: ScopeFilter): boolean {
  if (scope === 'all') return true
  if (scope === 'global') return row.origin === 'global'
  if (scope === 'workspace') return row.origin === 'project'
  return false
}

/** 一条规则是否通过生效方式过滤。 */
function inMode(row: RuleRow, mode: RuleModeFilter): boolean {
  return mode === 'all' || row.mode === mode
}

/** 一条规则在当前工作区是否生效。 */
export function ruleEnabledOf(row: RuleRow): boolean {
  if (typeof row.effectiveEnabled === 'boolean') return row.effectiveEnabled
  // 兼容没有新字段的旧载荷：没有覆盖层时由全局开关与是否可用决定。
  return row.globalEnabled !== false && row.invalid !== true
}

/** 一条规则是否通过状态过滤。 */
function inStatus(row: RuleRow, status: StatusFilter): boolean {
  if (status === 'all') return true
  return status === 'enabled' ? ruleEnabledOf(row) : !ruleEnabledOf(row)
}

/**
 * 过滤规则列表。
 *
 * 命中只决定「留不留下」，不决定顺序（见文件头的说明）：结果始终保持宿主的加载
 * 顺序，这样屏幕上相邻的两条规则，在模型看到的那段文本里同样相邻。
 *
 * @param rules - 宿主给出的规则。
 * @param filter - 搜索串、来源、状态与生效方式。
 * @returns 幸存的规则，顺序不变。
 */
export function filterRules(rules: readonly RuleRow[], filter: RuleFilter): RuleRow[] {
  const needle = filter.query.trim().toLowerCase()
  return rules.filter(
    (row) =>
      inScope(row, filter.scope)
      && inStatus(row, filter.status)
      && inMode(row, filter.mode)
      && ruleMatchRank(row, needle) !== undefined,
  )
}

/** 统计计数：总数、启停数与每种模式的条数。 */
export interface RuleStats {
  readonly total: number
  readonly enabled: number
  readonly disabled: number
  readonly always: number
  readonly smart: number
  readonly manual: number
}

/**
 * 统计一批规则的计数。
 *
 * 计数直接对原始列表算，而不是对过滤后的列表：头部那行「始终 3 · 智能 2」回答的
 * 是「这个工作区里有什么」，搜索只是当前在看哪几条。
 *
 * @param rules - 规则列表。
 * @returns 计数。
 */
export function ruleStatsOf(rules: readonly RuleRow[]): RuleStats {
  const stats = { total: rules.length, enabled: 0, disabled: 0, always: 0, smart: 0, manual: 0 }
  for (const row of rules) {
    if (ruleEnabledOf(row)) stats.enabled += 1
    else stats.disabled += 1
    if (row.mode === 'always') stats.always += 1
    else if (row.mode === 'smart') stats.smart += 1
    else stats.manual += 1
  }
  return stats
}

/** 模式在选择器里的顺序：注入得越多的越靠前。 */
export const RULE_MODE_ORDER: readonly RuleMode[] = RULE_MODES

/** 模式徽标的文案键。 */
export function ruleModeLabelKey(mode: RuleMode): MessageKey {
  if (mode === 'always') return 'rules.mode.always'
  if (mode === 'smart') return 'rules.mode.smart'
  return 'rules.mode.manual'
}

/** 模式的解释文案键，表单里紧跟在选择器下面。 */
export function ruleModeHintKey(mode: RuleMode): MessageKey {
  if (mode === 'always') return 'rules.mode.alwaysHint'
  if (mode === 'smart') return 'rules.mode.smartHint'
  return 'rules.mode.manualHint'
}

/** 模式徽标的语气：始终生效是肯定的，手动是中性，智能介于两者之间。 */
export function ruleModeTone(mode: RuleMode): 'ok' | 'muted' | undefined {
  if (mode === 'always') return 'ok'
  if (mode === 'manual') return 'muted'
  return undefined
}

/** 模式过滤器里的选项，含「全部」。 */
export const RULE_MODE_FILTERS: ReadonlyArray<{
  readonly id: RuleModeFilter
  readonly labelKey: MessageKey
}> = [
  { id: 'all', labelKey: 'rules.filter.all' },
  { id: 'always', labelKey: 'rules.mode.always' },
  { id: 'smart', labelKey: 'rules.mode.smart' },
  { id: 'manual', labelKey: 'rules.mode.manual' },
]

/** 规则页签提供的来源筛选：和 MCP、子智能体一样只有全局与工作区两个桶。 */
export const RULE_SCOPE_FILTERS: ReadonlyArray<{
  readonly id: ScopeFilter
  readonly labelKey: MessageKey
}> = [
  { id: 'all', labelKey: 'scope.all' },
  { id: 'global', labelKey: 'scope.global' },
  { id: 'workspace', labelKey: 'scope.workspace' },
]

/** 记住的来源筛选落在本页签的哪个桶里。 */
export function ruleScopeOf(scope: ScopeFilter): ScopeFilter {
  return scope === 'global' || scope === 'workspace' ? scope : 'all'
}

/** 一条规则在四格启停状态里属于哪一格。 */
export type RuleRowState = 'global-enabled' | 'workspace-enabled' | 'global-disabled' | 'workspace-disabled'

/** 由启停两层推出四格状态。 */
export function ruleRowStateOf(row: RuleRow): RuleRowState {
  if (row.override === 'enabled') return 'workspace-enabled'
  if (row.override === 'disabled') return 'workspace-disabled'
  return row.globalEnabled ? 'global-enabled' : 'global-disabled'
}

/** 启停控件可执行的一项动作。 */
export interface RuleAction {
  readonly key: string
  readonly label: string
  readonly title: string
  readonly disabled: boolean
  /** 写规则文件自身的 `disabled`，清除工作区覆盖。 */
  readonly global?: boolean
  /** 写工作区覆盖，`default` 表示清除。 */
  readonly override?: 'enabled' | 'disabled' | 'default'
  /** 这次动作是全局层翻转；面板据此决定调用哪个路由。 */
  readonly layer?: 'global' | 'override'
}

/** 启停控件显示的全部内容。 */
export interface RuleActions {
  readonly state: RuleRowState
  readonly main: RuleAction
  readonly choices: readonly RuleAction[]
}

/**
 * 为一条规则推导主按钮与下拉菜单。
 *
 * 与技能、MCP、子智能体同一套四格逻辑：主按钮永远表示当前状态的反向，全局层
 * 可写时作用在规则文件的 `disabled` 上并清除覆盖，不可写时退回工作区层。被覆盖
 * 或配置无效的行没有可翻转的意义，动作全部禁用并说明原因。
 */
export function ruleRowActions(row: RuleRow, tt: Translate): RuleActions {
  const state = ruleRowStateOf(row)
  const enabled = ruleEnabledOf(row)
  const canWriteGlobal = row.writable && !row.invalid && row.shadowedBy === null
  const usable = !row.invalid && row.shadowedBy === null

  if (!usable) {
    const reason = row.invalid
      ? (row.problem ?? '')
      : tt('rules.shadowedHint', { path: row.shadowedBy ?? '' })
    const blocked: RuleAction = {
      key: 'blocked',
      label: tt('split.disable'),
      title: reason === '' ? tt('rules.readonlyHint') : reason,
      disabled: true,
    }
    return { state, main: { ...blocked, key: 'main' }, choices: [] }
  }

  const disableGlobal: RuleAction = {
    key: 'global-off',
    label: tt('split.disable'),
    title: canWriteGlobal ? tt('rules.action.disableGlobal') : tt('rules.readonlyHint'),
    disabled: !canWriteGlobal,
    global: false,
    layer: 'global',
  }
  const enableGlobal: RuleAction = {
    key: 'global-on',
    label: tt('split.enable'),
    title: canWriteGlobal ? tt('rules.action.enableGlobal') : tt('rules.readonlyHint'),
    disabled: !canWriteGlobal,
    global: true,
    layer: 'global',
  }
  const disableHere: RuleAction = {
    key: 'workspace-off',
    label: tt('split.disableWorkspace'),
    title: tt('rules.action.disableWorkspace'),
    disabled: false,
    override: 'disabled',
    layer: 'override',
  }
  const enableHere: RuleAction = {
    key: 'workspace-on',
    label: tt('split.enableWorkspace'),
    title: tt('rules.action.enableWorkspace'),
    disabled: false,
    override: 'enabled',
    layer: 'override',
  }

  const choices = enabled ? [disableHere, disableGlobal] : [enableGlobal, enableHere]
  const main: RuleAction = enabled
    ? canWriteGlobal
      ? { ...disableGlobal, key: 'main' }
      : { ...disableHere, key: 'main', label: tt('split.disable') }
    : canWriteGlobal
      ? { ...enableGlobal, key: 'main' }
      : { ...enableHere, key: 'main', label: tt('split.enable') }

  return { state, main, choices }
}

/**
 * 由规则名推导新建文件的默认文件名。
 *
 * @param name - 表单里的名字，尚未校验。
 * @returns 文件名；名字不合法时返回 undefined，表示此时无从展示。
 */
export function defaultRuleFileName(name: string): string | undefined {
  const trimmed = name.trim()
  if (trimmed === '') return undefined
  return `${trimmed}.md`
}

/**
 * 渲染一个字节数。
 *
 * @param bytes - 字节数。
 * @returns 适合显示的字符串。
 */
export function formatRuleBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}

/**
 * 正文在 UTF-8 下的字节数。
 *
 * @param body - 正文。
 * @returns 字节数；没有 `TextEncoder` 时退回字符数。
 */
export function ruleBodyBytes(body: string): number {
  const encoder = typeof TextEncoder === 'undefined' ? undefined : new TextEncoder()
  return encoder === undefined ? body.length : encoder.encode(body).length
}

/** 预算占用比例，夹在 0 与 1 之间；预算为 0 时视为已满。 */
export function budgetRatio(totalBytes: number, budgetBytes: number): number {
  if (!Number.isFinite(budgetBytes) || budgetBytes <= 0) return 1
  return Math.min(1, Math.max(0, totalBytes / budgetBytes))
}

/** 预算条的语气：超过九成是警告，满了是错误。 */
export function budgetTone(totalBytes: number, budgetBytes: number): 'ok' | 'warn' | 'error' {
  if (totalBytes > budgetBytes) return 'error'
  return budgetRatio(totalBytes, budgetBytes) >= 0.9 ? 'warn' : 'ok'
}

/**
 * 一条规则在列表里的稳定 key。
 *
 * 用路径而不是名字：重名的规则在列表里各占一行（`duplicate: true` 正是为了让
 * 两个文件都看得见），名字做 key 会让 React 把它们当成同一行。
 *
 * @param row - 一条规则。
 * @returns 稳定的 key。
 */
export function ruleRowKey(row: RuleRow): string {
  return row.path
}
