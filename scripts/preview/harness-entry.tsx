/**
 * A browser harness for the side preview.
 *
 * The plugin's page only fills in through effects, so a server render can prove
 * structure but never the interaction. This entry mounts the real
 * `SkillManagerPage` in a plain document with `fetch` stubbed to answer the
 * plugin's own routes, which lets a browser exercise the actual path: the list
 * loads, a card is double-clicked, the preview reads its body, a tab is chosen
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
const BODY = `# Delegating to a subagent

A subagent starts with **no** of your context, so the prompt has to carry
everything the task needs.

## What to include

- the outcome, not the steps
- the files it may read, and the one it may write
- the acceptance check you will run afterwards

> A prompt that says "fix the bug" delegates a mystery, not a task.

| Field | Required |
| :-- | --: |
| outcome | yes |
| files | yes |

\`\`\`ts
const prompt = brief(outcome, files)
\`\`\`

See [the field reference](https://example.com/fields) or run \`/agent-delegation\`.
`

const skills = [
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
    { root: '/work/app', name: 'my-app', active: true, missing: false },
    { root: '/work/web', name: 'website', active: false, missing: false },
  ],
  stats: { total: skills.length, enabled: 5, disabled: 1 },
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
  if (path.startsWith('/read')) {
    return {
      name: 'agent-delegation',
      path: '/s/agent-delegation/SKILL.md',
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
