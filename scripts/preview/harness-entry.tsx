/**
 * A browser harness for the side preview.
 *
 * The plugin's page only fills in through effects, so a server render can prove
 * structure but never the interaction. This entry mounts the real
 * `SkillManagerPage` in a plain document with `fetch` stubbed to answer the
 * plugin's own routes, which lets a browser exercise the actual path: the list
 * loads, a card is clicked, the preview reads its body, a tab is chosen
 * and the editor opens. Nothing here ships in the bundle.
 */

import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { createApi } from '../../src/client/api.js'
import { SkillManagerPage } from '../../src/client/page.js'

/** One row, complete enough for the panel to render it. */
function row(overrides) {
  return {
    name: 'alpha',
    description: 'Alpha skill',
    whenToUse: null,
    path: '/s/alpha/SKILL.md',
    dir: '/s/alpha',
    source: 'global-dsh',
    category: 'global',
    rank: 400,
    provider: 'filesystem',
    hasFile: true,
    linked: false,
    modelInvocable: true,
    userInvocable: true,
    workspaceRoot: null,
    workspaceName: null,
    shadowedBy: null,
    root: '/s',
    globalModelInvocable: true,
    globalUserInvocable: true,
    override: 'default',
    effectiveEnabled: true,
    userOnly: false,
    fileWritable: true,
    overrideWritable: true,
    orphaned: false,
    reason: null,
    ...overrides,
  }
}

/** The Markdown body the preview will show. */
const BODY = `# Generate Taro MiniApp

Create a Taro MiniApp from the bundled template and verify it renders on the
target platform before handing it back.

## What to include

- the target platform, such as WeChat or H5
- the page list the template should generate
- the acceptance check you will run afterwards

> A generated project is only done once the dev build runs.

| Field | Required |
| :-- | --: |
| platform | yes |
| pages | yes |

\`\`\`ts
const app = generateTaroMiniApp({ platform, pages })
\`\`\`

See [the platform reference](https://example.com/platforms) or run \`/playwright-cli\`.

${Array.from({ length: 36 }, (_, index) => `## Section ${index + 1}\n\nParagraph ${index + 1}: the generated project keeps the template defaults until this section says otherwise, and every check below should be run before the preview closes.`).join('\n\n')}
`

const skills = [
  row({
    name: 'playwright-cli',
    description:
      'Automate browser interactions and test web pages with a real browser session.',
    whenToUse: 'Load before driving a browser through a UI check.',
    provider: 'filesystem',
  }),
  row({
    name: 'agent-delegation',
    description:
      'Reference for briefing a subagent or a fork: what to put in the prompt, what not to delegate, and a worked example.',
    whenToUse: 'Load before writing a delegation prompt.',
    provider: 'filesystem',
  }),
  row({ name: 'git-commit', description: 'Execute git commit with conventional message analysis.' }),
  row({ name: 'office', description: 'Create, read, edit and validate Office files.' }),
  row({
    name: 'diagnose-windows-sandbox-acl',
    description: 'Diagnose unexpected sandbox denials on Windows.',
    source: 'builtin',
    category: 'builtin',
    override: 'disabled',
    effectiveEnabled: false,
    path: '/dsh/builtin/diagnose/SKILL.md',
    root: '/dsh/builtin',
  }),
  row({ name: 'dsh-doc', description: 'Facts about DeepSeek Harness itself.' }),
  row({ name: 'dsh-badge', description: 'Add the powered by dsh badge to documents.' }),
]

const listPayload = {
  complete: true,
  workspace: '/work/app',
  workspaces: [
    { root: '/work/app', name: 'app', active: true, missing: false },
    { root: '/work/web', name: 'website', active: false, missing: false },
  ],
  stats: {
    total: skills.length,
    enabled: skills.filter((skill) => skill.effectiveEnabled).length,
    disabled: skills.filter((skill) => !skill.effectiveEnabled).length,
  },
  groups: [
    {
      source: 'global-dsh',
      category: 'global',
      rank: 400,
      root: '~/.dsh/skills',
      label: { zh: '全局 ~/.dsh/skills', en: 'Global' },
      skills,
    },
  ],
  warnings: [],
  restorable: null,
}

/** One agent card, complete enough for the agents tab. */
function agentCard(overrides = {}) {
  return {
    name: 'reviewer',
    description: '审查代码改动，指出风险、遗漏与可复现的问题。',
    whenToUse: '合并前自检',
    model: null,
    tools: [],
    disallowedTools: [],
    mcpServers: [],
    members: [],
    team: false,
    disabled: false,
    globalEnabled: true,
    override: 'default',
    effectiveEnabled: true,
    path: '/home/.dsh/agents/reviewer.md',
    dir: '/home/.dsh/agents',
    source: 'global-dsh',
    category: 'global',
    rank: 400,
    workspaceRoot: null,
    shadowedBy: null,
    bodyWritable: true,
    bodyBytes: 1240,
    ...overrides,
  }
}

const agentsPayload = {
  workspace: '/work/app',
  cards: [
    agentCard({
      name: 'researcher',
      description: '检索资料并归纳结论，附上可核对的来源。',
      whenToUse: '在实现不熟悉的 API 之前',
      source: 'workspace-dsh',
      category: 'workspace',
      rank: 100,
      path: '/work/app/.dsh/agents/researcher.md',
      dir: '/work/app/.dsh/agents',
      workspaceRoot: '/work/app',
      bodyBytes: 860,
    }),
    agentCard({
      name: 'reviewer',
      description: '审查代码改动，指出风险、遗漏与可复现的问题。',
      whenToUse: '合并前自检',
      model: { provider: 'workbuddy', model: 'deepseek-v4-pro' },
      tools: ['Read', 'Grep'],
      bodyBytes: 1240,
    }),
    agentCard({
      name: 'release-notes',
      description: 'Draft release notes from the commits since the last tag.',
      whenToUse: 'When cutting a release.',
      source: 'global-agents',
      rank: 500,
      path: '/home/.agents/agents/release-notes.md',
      dir: '/home/.agents/agents',
      bodyBytes: 640,
    }),
    agentCard({
      name: 'legacy-auditor',
      description: 'Old audit checklist kept for reference.',
      whenToUse: null,
      disabled: true,
      globalEnabled: false,
      effectiveEnabled: false,
      path: '/home/.dsh/agents/legacy-auditor.md',
      bodyBytes: 420,
    }),
  ],
  warnings: [],
  shadowedCount: 0,
  restorable: null,
  delegationReady: true,
  delegationNotes: [],
}

/** One rule row, complete enough for the rules tab. */
function ruleRow(overrides = {}) {
  return {
    name: 'style',
    duplicate: false,
    shadowedBy: null,
    mode: 'always',
    invalid: false,
    problem: null,
    description: 'House style',
    origin: 'project',
    activation: 'chain',
    scopeDir: '/work/app',
    projectRoot: '/work/app',
    path: '/work/app/.dsh/rules/style.md',
    displayPath: '.dsh/rules/style.md',
    bytes: 1800,
    writable: true,
    linked: false,
    globalEnabled: true,
    override: 'default',
    effectiveEnabled: true,
    ...overrides,
  }
}

const rulesPayload = {
  workspace: '/work/app',
  rules: [
    ruleRow({
      name: 'style',
      description: '项目代码风格与提交信息约定。',
      bytes: 1800,
    }),
    ruleRow({
      name: 'review',
      mode: 'smart',
      description: '审查清单：合并前逐项核对。',
      path: '/work/app/.dsh/rules/review.md',
      displayPath: '.dsh/rules/review.md',
      bytes: 4200,
    }),
    ruleRow({
      name: 'release',
      mode: 'manual',
      description: '',
      path: '/work/app/.dsh/rules/release.md',
      displayPath: '.dsh/rules/release.md',
      bytes: 900,
    }),
    ruleRow({
      name: 'global-writing',
      origin: 'global',
      scopeDir: '/home/.dsh/rules',
      projectRoot: null,
      path: '/home/.dsh/rules/global-writing.md',
      displayPath: '~/.dsh/rules/global-writing.md',
      description: '全局写作约定。',
      bytes: 1500,
    }),
  ],
  warnings: [],
  globalDir: '/home/.dsh/rules',
  projectRoot: '/work/app',
  totalBytes: 8400,
  budgetBytes: 32768,
  injectionReady: true,
  injectionNotes: [],
  loaderReady: true,
  loaderNotes: [],
  restorable: null,
}

/**
 * The settings document the stub serves.
 *
 * It is mutable on purpose: the host answers a save with the stored document,
 * so a stub that echoed a fixed object would make the settings dialog look like
 * it lost the change. Keeping the value here makes the harness behave the way
 * the real store does, which is what the visual check is for.
 */
const settingsDocument = {
  workspaceRule: 'registry-first',
  notices: { workspaceDisable: true },
  retention: { enabled: true, days: 7 },
  modules: { mcp: true, agents: true, skills: true, rules: true },
  agents: { catalogPrompt: '', delegationPrompt: '' },
  install: {
    global: { home: 'dsh', mode: 'copy' },
    workspace: { home: 'agents', mode: 'link' },
  },
  // Overridable from the URL so the check can start on either layering.
  preview: {
    layering: new URLSearchParams(location.search).get('layering') === 'overlay' ? 'overlay' : 'squeeze',
  },
}

/** Apply a settings patch the way `mergeSettings` would, shallowly per section. */
function mergeInto(document, patch) {
  for (const [section, value] of Object.entries(patch ?? {})) {
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      document[section] = { ...(document[section] ?? {}), ...value }
    } else {
      document[section] = value
    }
  }
  return document
}

/** Answer one route the way the host would. */
function answer(url, init) {
  // The client calls its routes document-relative, so the URL arrives as
  // `api/dsh-plugin-manager/list` with no leading slash. Normalise both forms
  // before matching, otherwise every route silently falls through to the
  // catch-all and the page renders with a settings object of the wrong shape.
  const path = `/${String(url).replace(/^\.?\/?/, '').replace(/^.*?api\/dsh-plugin-manager\/?/, '')}`
  if (path.startsWith('/workspaces')) {
    return { workspace: listPayload.workspace, workspaces: listPayload.workspaces }
  }
  if (path.startsWith('/list')) return listPayload
  if (path.startsWith('/agents')) return agentsPayload
  if (path.startsWith('/rules')) return rulesPayload
  if (path.startsWith('/read')) {
    return {
      name: 'playwright-cli',
      path: '/s/playwright-cli/SKILL.md',
      description: skills[0].description,
      whenToUse: skills[0].whenToUse,
      content: BODY,
      fileWritable: true,
      overrideWritable: true,
    }
  }
  if (path.startsWith('/settings')) {
    if (init?.method === 'POST' && typeof init.body === 'string') {
      mergeInto(settingsDocument, JSON.parse(init.body))
    }
    // A fresh copy per response, because the host answers over HTTP and so
    // never hands the same object twice. Returning the live object would let
    // React bail out on an unchanged reference and make a saved change look
    // like it was ignored -- an artifact of the harness, not the app.
    return structuredClone(settingsDocument)
  }
  return { ok: true }
}

const realFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : String(input.url ?? input)
  // A route the harness does not model falls through to the real one, which
  // fails on this origin; that is the same shape as the host being absent.
  if (!url.includes('dsh-plugin-manager') && !url.startsWith('/')) return realFetch(input, init)
  return {
    ok: true,
    status: 200,
    json: async () => answer(url, init),
  }
}

const root = document.getElementById('root')
if (root === null) throw new Error('harness needs #root')
createRoot(root).render(createElement(SkillManagerPage, { api: createApi(), locale: 'zh-CN' }))
