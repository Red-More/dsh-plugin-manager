/**
 * 规则 frontmatter 的最小读取规则。
 *
 * 宿主与浏览器必须对「这个 frontmatter 写了什么」得出同一个答案：表单里的模式
 * 按钮据此同步字段，宿主据此拒绝无效的 `alwaysApply`。两边各写一份解析就会在
 * 引号、空值这类边界上悄悄分叉，所以放在共享层。
 *
 * 这里只读扁平标量：规则只用 `name`、`alwaysApply`、`description`、`disabled`
 * 这几个键，其余键原样保留由宿主的通用解析器处理。
 *
 * @module dsh-plugin-manager/shared/rules-frontmatter
 */

import {
  RULE_ALWAYS_APPLY_KEY,
  RULE_DESCRIPTION_KEY,
  RULE_DISABLED_KEY,
  RULE_NAME_KEY,
} from './rules-constants.js'
import type { RuleMode } from './rules-types.js'

/** 与宿主 `parseBoolean` 相同的布尔语法。 */
export function parseRuleBoolean(value: string): boolean | undefined {
  const text = value.trim().toLowerCase()
  if (text === 'true' || text === 'yes' || text === 'on' || text === '1') return true
  if (text === 'false' || text === 'no' || text === 'off' || text === '0') return false
  return undefined
}

/** 去掉一层成对引号。 */
function unquote(raw: string): string {
  const text = raw.trim()
  if (text.length >= 2) {
    const first = text[0]
    const last = text[text.length - 1]
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      const inner = text.slice(1, -1)
      return first === '"' ? inner.replace(/\\"/g, '"').replace(/\\\\/g, '\\') : inner.replace(/''/g, "'")
    }
  }
  return text
}

/** 一行 `key: value`；引号内的冒号不切分。 */
function splitLine(line: string): { key: string; value: string } | undefined {
  let quote: string | null = null
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i] as string
    if (quote !== null) {
      if (ch === '\\' && quote === '"') { i += 1; continue }
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") { quote = ch; continue }
    if (ch === ':') {
      const key = line.slice(0, i).trim()
      if (key === '') return undefined
      return { key, value: line.slice(i + 1).trim() }
    }
  }
  return undefined
}

/** 一次 frontmatter 解析的结果。 */
export interface RuleFrontmatterReading {
  /** 顶层键，值已去引号；嵌套块只保留键本身。 */
  readonly values: Readonly<Record<string, string>>
  /** `alwaysApply` 是否出现。出现但读不成布尔值即为无效。 */
  readonly alwaysApplyPresent: boolean
  readonly alwaysApply: boolean | undefined
  /** `alwaysApply` 出现了却读不懂：这条规则被丢弃。 */
  readonly alwaysApplyInvalid: boolean
  readonly description: string
  readonly name: string
  readonly disabled: boolean
}

/**
 * 读取一段 frontmatter 原文（不含 `---` 围栏）。
 *
 * @param raw - 文件里两道围栏之间的文本。
 * @returns 读数。
 */
export function readRuleFrontmatter(raw: string): RuleFrontmatterReading {
  const values: Record<string, string> = {}
  const lines = String(raw ?? '').split(/\r?\n/)
  let index = 0
  while (index < lines.length) {
    const line = lines[index] as string
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#')) { index += 1; continue }
    const pair = splitLine(line)
    if (pair === undefined) { index += 1; continue }
    if (pair.value === '') {
      // 有空值键时跳过它下面的缩进子块，避免把子键误当顶层键。
      let cursor = index + 1
      let nested = false
      while (cursor < lines.length) {
        const child = lines[cursor] as string
        if (child.trim() === '') { cursor += 1; continue }
        if (!/^\s/.test(child)) break
        nested = true
        cursor += 1
      }
      if (nested) { index = cursor; continue }
      values[pair.key] = ''
      index += 1
      continue
    }
    values[pair.key] = unquote(pair.value)
    index += 1
  }

  const rawAlwaysApply = values[RULE_ALWAYS_APPLY_KEY]
  // 空标量等同于没写；非空且读不成布尔值才是无效。
  const alwaysApplyPresent = rawAlwaysApply !== undefined && rawAlwaysApply !== ''
  const alwaysApply = alwaysApplyPresent ? parseRuleBoolean(rawAlwaysApply) : undefined
  const descriptionRaw = values[RULE_DESCRIPTION_KEY]
  const nameRaw = values[RULE_NAME_KEY]
  const disabledRadio = parseRuleBoolean(values[RULE_DISABLED_KEY] ?? '')
  return {
    values,
    alwaysApplyPresent,
    alwaysApply,
    alwaysApplyInvalid: alwaysApplyPresent && alwaysApply === undefined,
    description: descriptionRaw === undefined ? '' : descriptionRaw.trim(),
    name: nameRaw === undefined ? '' : nameRaw.trim(),
    disabled: disabledRadio === true,
  }
}

/**
 * 从读数推出文件夹规则的生效方式。
 *
 * 全局规则总是始终生效，调用方传入 `origin` 区分。
 *
 * @param reading - frontmatter 读数。
 * @param origin - 规则来源。
 * @returns 生效方式；无效的 `alwaysApply` 返回 `null`（规则被丢弃）。
 */
export function ruleModeOfReading(
  reading: RuleFrontmatterReading,
  origin: 'global' | 'project',
): RuleMode | null {
  if (origin === 'global') return 'always'
  if (reading.alwaysApplyInvalid) return null
  if (reading.alwaysApply !== false) return 'always'
  return reading.description === '' ? 'manual' : 'smart'
}

/**
 * 把模式写回一段 frontmatter 原文。
 *
 * 模式按钮用它同步 `alwaysApply` 与 `description`：切到「始终生效」写
 * `alwaysApply: true`；切到「智能生效」写 `alwaysApply: false` 并保留描述；
 * 切到「手动生效」写 `alwaysApply: false` 并移除描述（否则会被读成智能生效）。
 *
 * @param raw - frontmatter 原文。
 * @param mode - 目标模式。
 * @param description - 描述字段当前值；切到智能生效时写入。
 * @returns 更新后的原文。
 */
export function frontmatterWithMode(raw: string, mode: RuleMode, description: string): string {
  const lines = String(raw ?? '').split(/\r?\n/)
  const managed = new Set<string>([RULE_ALWAYS_APPLY_KEY, RULE_DESCRIPTION_KEY])
  const kept: string[] = []
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] as string
    const pair = splitLine(line)
    if (pair !== undefined && managed.has(pair.key) && !/^\s/.test(line)) {
      // 同时丢掉它下面属于同一个键的缩进子块。
      let cursor = index + 1
      while (cursor < lines.length && (lines[cursor] as string).trim() !== '' && /^\s/.test(lines[cursor] as string)) {
        cursor += 1
      }
      index = cursor - 1
      continue
    }
    kept.push(line)
  }
  while (kept.length > 0 && (kept[kept.length - 1] as string).trim() === '') kept.pop()

  const next: string[] = [RULE_ALWAYS_APPLY_KEY + ': ' + (mode === 'always' ? 'true' : 'false')]
  if (mode !== 'manual') {
    const text = description.trim()
    if (text !== '' || mode === 'smart') {
      next.push(`${RULE_DESCRIPTION_KEY}: ${renderRuleScalar(text)}`)
    }
  }
  // 新字段放在顶部，其余未管理键按原顺序跟在后面。
  return [...next, ...kept].join('\n')
}

/** 写进 YAML 的一个标量，必要时加引号。 */
export function renderRuleScalar(value: string): string {
  if (value === '') return '""'
  const needsQuote = /^[\s]|[\s]$|[:#]|^[-?]|^["'{}[\],&*!|>%@`]/.test(value)
  if (!needsQuote) return value
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}
