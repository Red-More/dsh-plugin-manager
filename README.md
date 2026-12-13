# Skill manager for DeepSeek Harness

One place to see every skill the harness can load, install new ones, and decide
which workspace gets which skill.

DeepSeek Harness discovers skills from several places at once — the project you
are in, your home directory, the harness itself, and any plugin that ships its
own. This plugin puts all of that in one panel, and lets a single workspace
disagree with the global configuration without touching anyone else's.

![The skills panel](docs/screenshot.png)

> 一个技能管理面板：按来源汇总所有技能、从 GitHub／本地文件夹／ZIP 安装新技能，并支持按工作区独立覆盖启用状态。

## Install

The plugin is a DSH bundle, so it is installed into your profile rather than
copied by hand. Point the plugin manager at this repository, or install it from
a local checkout:

```
plugin_manager install_bundle <path-to-this-repo>
```

The built artifacts (`dist/host/index.js` and `client.js`) are committed, so
installing from a git URL does not require a build step. Reload the profile
after installing; the **技能管理** row appears in the sidebar.

## What it does

The **Skill manager** row sits in the sidebar. Selecting it opens a page in the
center column:

- **Tabs across the top** separate 拓展 (extensions), MCP, 技能 (skills) and
  智能体 (agents). Only 技能 is implemented today; the others are placeholders
  that say so instead of doing nothing.
- **A workspace dropdown** on the right scopes the page to one workspace.
- **A list grouped by source**, with live counts of total, enabled and disabled
  skills beside a refresh and an upload button.

Filter by search text, by source category (全部 / 全局 / 工作区 / 拓展 / 内置),
and by enabled state. Filters combine; the default category is the current
workspace.

## The two enablement layers

This is what separates the panel from editing files by hand. Every skill has a
**global** switch and an optional **workspace override**:

| global | workspace override | what the model gets |
| --- | --- | --- |
| enabled | — | enabled |
| enabled | disabled | disabled |
| disabled | — | disabled |
| disabled | enabled | enabled |

- The **global** switch rewrites `disable-model-invocation` in the skill's own
  `SKILL.md`, so it applies everywhere. Pressing the left half of the row's
  control always acts on this layer.
- The **workspace override** is stored by this plugin, per workspace, in
  `~/.dsh/dsh-plugin-manager/overrides.json`. It takes effect through a skill
  provider that outranks the filesystem provider, so the model roster and the
  `skill` tool both follow it. It never rewrites the skill file and never
  affects another workspace.
- The caret beside the state opens the override menu: follow the global state,
  force on here, or force off here. When an override is in force the label says
  so, e.g. `已禁用（工作区）`.

A skill that ships inside a plugin or the harness has no file to rewrite. It can
still be **disabled** per workspace, which needs no body, but it cannot be
re-enabled per workspace, because there is no file to serve. The panel disables
that direction and says why instead of failing silently — and a skill hidden by
its own override stays listed, so the switch is always reversible.

## Installing a skill

The upload button opens a dialog with three sources:

- **GitHub** — paste a `blob`, `tree` or `raw` URL. Sibling resources in the same
  directory are fetched when available.
- **本地文件夹** — type a host path, or press 从本地选择文件夹 to browse the
  host's directories in-app.
- **ZIP** — choose an archive. The shallowest `SKILL.md` inside becomes the
  bundle, and its sibling resources come along. Archives are read in-app with a
  zero-dependency reader: zip64, encrypted entries, unknown compression methods,
  absolute paths and `..` escapes are rejected.

Choose an install location (global `~/.dsh/skills`, or a workspace's
`.dsh/skills`) and a name (kebab-case, prefilled from the source). Installing
never overwrites: a name that already exists is reported as skipped.

## Where skills come from

| source | location | rank |
| --- | --- | --- |
| workspace | `<workspace>/.dsh/skills` | 100 |
| workspace | `<workspace>/.agents/skills` | 200 |
| extension | a plugin's own provider | 250 |
| custom | configured `customSkillDirs` | 300 |
| global | `~/.dsh/skills` | 400 |
| global | `~/.agents/skills` | 500 |
| built-in | shipped with the harness | 600 |

Lower rank wins a duplicate name. The panel shows shadowed rows greyed with the
winning source named, so a project copy overriding a global skill is visible
rather than mysterious.

## Configuration

The bundle row accepts the usual optional config:

```yaml
- id: skill-manager
  name: 'dsh-plugin-manager'
  config:
    dshHome: ~/.dsh          # where the global skill root and overrides live
    agentsHome: ~/.agents    # the agents-style global root
    customSkillDirs: []      # extra roots, ranked 300
    enabled: true            # set false to mount nothing
```

`customSkillDirs` also picks up rows from `@deepseek-ai/dsh-skill-filesystem`
when that plugin is mounted.

## Layout

```
src/shared/     types and constants shared by both halves
src/host/       scan → merge → enablement → catalog → routes, plus the shadow provider
src/client/     the panel: data flow, filters, cards, dialogs, styles
tests/          unit tests for the pure logic, render tests for the components
scripts/        esbuild pipelines (host ESM, client CJS envelope, test bundles)
```

The Host half and the browser half never import each other's internals; they
meet only at `src/shared`. Every module has one job and stays small, which is
what makes the panel safe to change: a card restyle cannot break discovery, and
a parsing fix cannot move a button.

## Development

```bash
npm install
npm run verify     # typecheck → build → tests
```

Individual steps:

```bash
npm run typecheck  # tsc --noEmit, strict, noUncheckedIndexedAccess
npm run build      # dist/host/index.js (ESM) + client.js (ModuleLoader envelope)
npm run test       # 25 assertions: parsing, merging, enablement, provider contract,
                   # and server-rendered component tests
```

Two build-time guarantees are worth knowing about:

- The client bundle keeps `react` and `react-dom` **external**. Bundling either
  would ship a second React and produce "Invalid hook call" at runtime; the build
  asserts nothing of the sort sneaks in.
- The stylesheet uses only `--dsw-alias-*` host tokens, with zero literal colors,
  so light and dark themes both work without per-theme rules.

`scripts/preview/build-preview.mjs` renders the real components to a static page
for visual checks — the preview is generated from the shipped components, so it
cannot drift from what users see.

## Limitations

- Only the 技能 tab is functional. 拓展, MCP and 智能体 are visible entry slots
  with no behavior yet.
- Provider-backed skills cannot be deleted or edited from the panel; the file
  belongs to a package.
- Symlinked skills can be toggled but not deleted or edited in place.
- Deletion moves a bundle into a `.trash` directory beside it; nothing is
  destroyed.
- Every route is loopback-only. A remote or proxied browser session is refused.

## License

MIT