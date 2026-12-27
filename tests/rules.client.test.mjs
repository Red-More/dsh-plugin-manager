/**
 * Unit tests for the rules module's browser-side view logic.
 *
 * Only the pure functions are covered here: the panel's React trees are
 * exercised by the render suites, while these decide what a list shows and in
 * which order — the part a wrong answer silently hides rules.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  RULE_MODE_FILTERS,
  RULE_MODE_ORDER,
  RULE_SCOPE_FILTERS,
  budgetRatio,
  budgetTone,
  defaultRuleFileName,
  filterRules,
  formatRuleBytes,
  groupRules,
  ruleBodyBytes,
  ruleEnabledOf,
  ruleMatchRank,
  ruleModeLabelKey,
  ruleModeTone,
  ruleRowActions,
  ruleRowStateOf,
  ruleRowKey,
  ruleScopeOf,
  ruleStatsOf,
} from '../src/client/rules-view.js'
import { frontmatterWithMode, readRuleFrontmatter } from '../src/shared/rules-frontmatter.js'
import { ruleCandidates } from '../src/client/rules-mention.js'
import { en, zh } from '../src/client/i18n.js'
import { RULE_MODES } from '../src/shared/rules-types.js'

/** Build a rule row with sensible defaults. */
function row(overrides = {}) {
  return {
    name: 'style',
    duplicate: false,
    shadowedBy: null,
    mode: 'always',
    invalid: false,
    problem: null,
    description: '',
    origin: 'project',
    activation: 'chain',
    scopeDir: '/repo',
    projectRoot: '/repo',
    path: '/repo/.dsh/rules/style.md',
    displayPath: '.dsh/rules/style.md',
    bytes: 10,
    writable: true,
    linked: false,
    globalEnabled: true,
    override: 'default',
    effectiveEnabled: true,
    ...overrides,
  }
}

test('rules are grouped by directory layer and keep the host load order', () => {
  const rules = [
    row({ name: 'g', origin: 'global', scopeDir: '/home/.dsh/rules', path: '/home/.dsh/rules/g.md' }),
    row({ name: 'root', scopeDir: '/repo', path: '/repo/.dsh/rules/root.md' }),
    row({ name: 'leaf', scopeDir: '/repo/a', path: '/repo/a/.dsh/rules/leaf.md' }),
    row({ name: 'root2', scopeDir: '/repo', path: '/repo/.dsh/rules/root2.md' }),
  ]
  const groups = groupRules(rules)
  assert.deepEqual(groups.map((group) => group.scope), ['global', 'workspace', 'workspace'])
  assert.deepEqual(groups.map((group) => group.key), ['global', 'layer:/repo', 'layer:/repo/a'])
  assert.deepEqual(groups[1].rows.map((item) => item.name), ['root', 'root2'])
  assert.deepEqual(groups[2].rows.map((item) => item.name), ['leaf'])
})

test('an empty group is not rendered', () => {
  assert.deepEqual(groupRules([]), [])
  assert.deepEqual(groupRules([row()]).map((group) => group.key), ['layer:/repo'])
})

test('search matches name, description and display path', () => {
  const item = row({ name: 'tests', description: 'when writing tests', displayPath: 'packages/api/.dsh/rules/tests.md' })
  // The needle is lowercased by the caller, as `filterRules` documents.
  assert.equal(ruleMatchRank(item, 'tes'), 0)
  assert.equal(ruleMatchRank(item, 'writing'), 1)
  assert.equal(ruleMatchRank(item, 'packages/api'), 2)
  assert.equal(ruleMatchRank(item, 'nothing'), undefined)
  assert.equal(ruleMatchRank(item, ''), 0)
})

test('filtering keeps the host order instead of ranking hits', () => {
  const rules = [
    row({ name: 'broad', description: 'about style', path: '/repo/.dsh/rules/broad.md' }),
    row({ name: 'style', path: '/repo/a/.dsh/rules/style.md' }),
  ]
  const filtered = filterRules(rules, { query: 'style', scope: 'all', status: 'all', mode: 'all' })
  // The narrow rule matches by name and the broad one by description; the list
  // must still read broadest first, because that is the order the model sees.
  assert.deepEqual(filtered.map((item) => item.name), ['broad', 'style'])
})

test('the mode filter narrows without reordering', () => {
  const rules = [
    row({ name: 'a', mode: 'always', path: '/a.md' }),
    row({ name: 'b', mode: 'smart', description: 'd', path: '/b.md' }),
    row({ name: 'c', mode: 'manual', path: '/c.md' }),
  ]
  assert.deepEqual(
    filterRules(rules, { query: '', scope: 'all', status: 'all', mode: 'smart' }).map((item) => item.name),
    ['b'],
  )
  assert.deepEqual(
    filterRules(rules, { query: '', scope: 'all', status: 'all', mode: 'all' }).map((item) => item.name),
    ['a', 'b', 'c'],
  )
})

test('scope and status filter the same way the sibling tabs do', () => {
  const rules = [
    row({ name: 'g', origin: 'global', path: '/g.md' }),
    row({ name: 'off', origin: 'project', globalEnabled: false, effectiveEnabled: false, path: '/off.md' }),
    row({ name: 'overridden', origin: 'project', override: 'enabled', path: '/on.md' }),
  ]
  const filter = (patch) => filterRules(rules, { query: '', scope: 'all', status: 'all', mode: 'all', ...patch })
  assert.deepEqual(filter({ scope: 'global' }).map((item) => item.name), ['g'])
  assert.deepEqual(filter({ scope: 'workspace' }).map((item) => item.name), ['off', 'overridden'])
  assert.deepEqual(filter({ status: 'enabled' }).map((item) => item.name), ['g', 'overridden'])
  assert.deepEqual(filter({ status: 'disabled' }).map((item) => item.name), ['off'])
  assert.deepEqual(RULE_SCOPE_FILTERS.map((entry) => entry.id), ['all', 'global', 'workspace'])
  assert.equal(ruleScopeOf('builtin'), 'all')
  assert.equal(ruleScopeOf('workspace'), 'workspace')
})

test('stats count every mode over the unfiltered list', () => {
  const stats = ruleStatsOf([
    row({ mode: 'always' }),
    row({ mode: 'smart', path: '/b.md' }),
    row({ mode: 'smart', path: '/c.md' }),
    row({ mode: 'manual', path: '/d.md' }),
  ])
  assert.deepEqual(stats, { total: 4, enabled: 4, disabled: 0, always: 1, smart: 2, manual: 1 })
})

test('the four-cell enablement state and its actions mirror the other modules', () => {
  const tt = (key) => key
  assert.equal(ruleRowStateOf(row()), 'global-enabled')
  assert.equal(ruleRowStateOf(row({ globalEnabled: false, effectiveEnabled: false })), 'global-disabled')
  assert.equal(ruleRowStateOf(row({ override: 'enabled' })), 'workspace-enabled')
  assert.equal(ruleRowStateOf(row({ override: 'disabled', effectiveEnabled: false })), 'workspace-disabled')
  assert.equal(ruleEnabledOf(row({ effectiveEnabled: undefined, globalEnabled: true })), true)

  const on = ruleRowActions(row(), tt)
  assert.deepEqual(on.choices.map((choice) => choice.key), ['workspace-off', 'global-off'])
  assert.equal(on.main.layer, 'global')
  assert.equal(on.main.global, false)
  assert.equal(on.main.label, 'split.disable')

  const off = ruleRowActions(row({ globalEnabled: false, effectiveEnabled: false }), tt)
  assert.deepEqual(off.choices.map((choice) => choice.key), ['global-on', 'workspace-on'])
  assert.equal(off.main.global, true)

  // 只读规则没有全局层可写，主按钮退回工作区层。
  const readonly = ruleRowActions(row({ writable: false }), tt)
  assert.equal(readonly.main.layer, 'override')
  assert.equal(readonly.main.override, 'disabled')
  assert.equal(readonly.choices[1].disabled, true)

  // 被覆盖或无效的行没有可翻转的意义。
  const shadowed = ruleRowActions(row({ shadowedBy: 'a/.dsh/rules/style.md', effectiveEnabled: false }), tt)
  assert.equal(shadowed.main.disabled, true)
  assert.deepEqual(shadowed.choices, [])
  const invalid = ruleRowActions(row({ invalid: true, problem: 'bad alwaysApply', effectiveEnabled: false }), tt)
  assert.equal(invalid.main.disabled, true)
  assert.equal(invalid.main.title, 'bad alwaysApply')
})

test('frontmatter helpers read and rewrite the fields the mode buttons own', () => {
  const reading = readRuleFrontmatter('alwaysApply: sometimes\ndescription: "when testing"')
  assert.equal(reading.alwaysApplyInvalid, true)
  assert.equal(reading.description, 'when testing')

  const valid = readRuleFrontmatter('alwaysApply: false\ndescription: when testing\nowner: team')
  assert.equal(valid.alwaysApplyInvalid, false)
  assert.equal(valid.alwaysApply, false)
  assert.equal(valid.values.owner, 'team')

  // 切到始终生效：写 alwaysApply: true，保留未管理键。
  const always = frontmatterWithMode('alwaysApply: false\ndescription: when testing\nowner: team', 'always', 'when testing')
  assert.match(always, /alwaysApply: true/)
  assert.match(always, /owner: team/)
  assert.equal(readRuleFrontmatter(always).alwaysApply, true)

  // 切到智能生效：写 false 与描述。
  const smart = frontmatterWithMode('alwaysApply: true', 'smart', 'when writing tests')
  assert.equal(readRuleFrontmatter(smart).alwaysApply, false)
  assert.equal(readRuleFrontmatter(smart).description, 'when writing tests')

  // 切到手动生效：移除描述，否则会被读成智能生效。
  const manual = frontmatterWithMode('alwaysApply: false\ndescription: when testing', 'manual', 'when testing')
  assert.equal(readRuleFrontmatter(manual).description, '')
  assert.equal(readRuleFrontmatter(manual).alwaysApply, false)
})

test('every mode has copy in both dictionaries', () => {
  for (const mode of RULE_MODES) {
    const key = ruleModeLabelKey(mode)
    assert.ok(zh[key].length > 0, `zh ${key}`)
    assert.ok(en[key].length > 0, `en ${key}`)
  }
  for (const entry of RULE_MODE_FILTERS) {
    assert.ok(zh[entry.labelKey].length > 0)
    assert.ok(en[entry.labelKey].length > 0)
  }
  assert.deepEqual([...RULE_MODE_ORDER], [...RULE_MODES])
  assert.equal(ruleModeTone('always'), 'ok')
  assert.equal(ruleModeTone('manual'), 'muted')
  assert.equal(ruleModeTone('smart'), undefined)
})

test('byte formatting and the budget indicator stay inside their bounds', () => {
  assert.equal(formatRuleBytes(512), '512 B')
  assert.equal(formatRuleBytes(2048), '2.0 KB')
  assert.equal(formatRuleBytes(-1), '0 B')
  assert.equal(budgetRatio(16, 32), 0.5)
  assert.equal(budgetRatio(64, 32), 1)
  assert.equal(budgetRatio(1, 0), 1)
  assert.equal(budgetTone(10, 100), 'ok')
  assert.equal(budgetTone(95, 100), 'warn')
  assert.equal(budgetTone(101, 100), 'error')
})

test('body size is counted in UTF-8 bytes, not code units', () => {
  assert.equal(ruleBodyBytes('abc'), 3)
  assert.equal(ruleBodyBytes('规则'), 6)
})

test('a default file name follows the rule name', () => {
  assert.equal(defaultRuleFileName(' style '), 'style.md')
  assert.equal(defaultRuleFileName('   '), undefined)
})

test('a row key is the path, so two files of one name stay distinct', () => {
  assert.notEqual(ruleRowKey(row({ path: '/a.md' })), ruleRowKey(row({ path: '/b.md' })))
})

test('the mention menu offers only the rules that are not already injected', () => {
  const rules = [
    row({ name: 'always-one', mode: 'always', path: '/a.md' }),
    row({ name: 'smart-one', mode: 'smart', description: 'when testing', path: '/b.md' }),
    row({ name: 'manual-one', mode: 'manual', path: '/c.md' }),
  ]
  const candidates = ruleCandidates(rules, '')
  assert.deepEqual(candidates.map((item) => item.name), ['smart-one', 'manual-one'])
  assert.equal(candidates[0].value, '@rule:smart-one')
  assert.equal(candidates[0].description, 'when testing')
  assert.equal(candidates[1].description, '.dsh/rules/style.md')
  assert.equal(candidates[1].section, 'project')

  assert.deepEqual(ruleCandidates(rules, 'MANUAL').map((item) => item.name), ['manual-one'])
  assert.deepEqual(ruleCandidates(rules, 'testing').map((item) => item.name), ['smart-one'])
  assert.deepEqual(ruleCandidates(rules, 'nothing'), [])
})

test('a global rule candidate is labelled by its origin', () => {
  const candidates = ruleCandidates([row({ name: 'g', origin: 'global', mode: 'manual', path: '/g.md' })], '')
  assert.equal(candidates[0].section, 'global')
})
