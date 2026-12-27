[中文](README.md) | English

# Skill manager for DeepSeek Harness

One place to see every skill the harness can load, install new ones, add custom
MCP servers, and decide which workspace gets which skill or server.

DeepSeek Harness discovers skills from several places at once — the project you
are in, your home directory, the harness itself, and any plugin that ships its
own. This plugin puts all of that in one panel, and lets a single workspace
disagree with the global configuration without touching anyone else's.

![The skills panel](docs/screenshot.png)

> The skills tab: every skill by source, installs from GitHub / a local folder / a ZIP archive, and per-workspace enablement overrides.

![The MCP panel](docs/screenshot-mcp.png)

> The MCP tab: custom MCP servers with their connection state and tool count, and per-workspace visibility overrides.

**Double-click any skill card** to open the side preview: the same workspace
keeps the list on the left and shows that skill's detail on the right — two tags
for its source and enablement state, three sections (description, model,
extension bundle), and the rendered body.

![The skill preview](docs/skill-preview.png)

![The view-mode popover](docs/skill-preview-menu.png)

## Install

The plugin is a DSH bundle, so it is installed into your profile rather than
copied by hand. Point the plugin manager at this repository, or install it from
a local checkout:

```
plugin_manager install_bundle <path-to-this-repo>
```

The built artifacts (`dist/host/index.js` and `client.js`) are committed, so
installing from a git URL does not require a build step. It requires DeepSeek
Harness 0.4.0-rc.1 or a later compatible 0.4.x release
(`engines.dsh: ^0.4.0-rc.1`). Reload the profile after installing; the
**技能管理** row appears in the sidebar.

## What it does

The **Skill manager** row sits in the sidebar. Selecting it opens a page in the
center column:

- **Tabs across the top** separate 拓展 (extensions), MCP, 技能 (skills) and
  智能体 (agents). 技能, MCP and 智能体 are implemented; 拓展 is a placeholder
  that says so instead of doing nothing.
- **A workspace picker** on the right scopes the page to exactly one workspace.
  There is no "all workspaces" entry: an override belongs to one workspace, and
  a scope that nothing is stored against would silently show another
  workspace's state.
- **A settings entry** in the header picks how the panel chooses its starting
  workspace when it has no remembered one (first in the list, or the workspace
  of the most recently created session), and can turn off the workspace-disable
  notice that explains why the two disable scopes differ. The dialog also holds
  the retention window and a cleanup section that reports dead records and
  removes them in one click. The choices live in `settings.json` in the DSH
  state directory.
- **A list grouped by source**, with live counts of total, enabled and disabled
  skills beside a refresh and an upload button.

Filter by search text, by source category (全部 / 全局 / 工作区 / 拓展 / 内置),
and by enabled state. Filters combine; the default category is **All** (skills
usually live in the global homes, and the workspace bucket is empty when the
workspace has no workspace-scoped skills). The panel remembers the view it was left in — source and status
filters, workspace, collapsed groups, the open tab and the list offset — so
opening it again, or coming back to it from another page, resumes there instead
of jumping back to 工作区. The search text is not remembered: it is a transient
query, and restoring it would hide rows for no visible reason.
If the remembered source filter is 工作区 while the current workspace has no
workspace-scoped skills (for example a view left over from an older version),
the first payload load normalizes it back to 全部 so an empty filter cannot hide
the global catalog; the MCP and Agents tabs apply the same rule.

## The skill preview

**Double-click a card** — its blank surface, its name or its description; the
controls on it do not count — and the panel keeps the list on the left while the
right of the same workspace shows that skill. It never covers the shell's global
header, so navigation stays visible and clickable.

Two controls sit at the preview's top left: **back** (close the preview) and
**switch view**, which opens a popover below the button with three mutually
exclusive choices, the current one ticked:

| Mode | Effect |
| --- | --- |
| **Side preview** | Opens beside the list, following the layering below |
| **Dialog** | Floats over the workspace with the background dimmed; Escape or the backdrop closes it |
| **Full screen** | Takes the whole workspace and hides the list |

**The layering is a setting, not a per-panel toggle**: Settings → “Skill preview”
offers **Squeeze** (the default: the preview and the list share the width, and
the list stays usable) and **Cover** (the preview floats over the list, which
keeps its full width). The preference is stored in `settings.json` and survives
a plugin reload.

The preview always sits inside the workspace, so none of the four combinations
(side, dialog, full screen, cover) can cover the shell's global header: it has no
way to position against the page itself.

Two tags sit beside the title: the source category (global, workspace, built-in,
extension) and the enablement state. The state tag follows the same precedence
the card does — a workspace override shows `Enabled in workspace` or `Disabled in
workspace`, otherwise the skill's own `disable-model-invocation` decides between
`Enabled` and `Disabled` — so the two can never disagree.

Three sections:

- **Description** — the description, when to use it, `/name`, what can actually
  invoke it, the source scope, the global state, the workspace override, the
  scanned root, the provider and the skill file.
- **Model** — this version has no notion of a skill bound to a model, so the
  field shows an em dash placeholder with a line explaining why; the invocation
  row still reads normally.
- **Extension** — the same placeholder until a third-party bundle can ship its
  own skills; the provider row reads normally.

Below the properties is the **body**: the skill file's Markdown, rendered
(headings, lists, task lists, tables, quotes, fenced and inline code, links). It
uses host theme tokens only, so light and dark both work without a per-theme
rule. **Edit** is enabled by the body's own writability: a provider-backed skill,
a link, and a leftover record whose file is gone each report their own reason
instead of offering a button that would fail. Saving writes the body back to
`SKILL.md` and keeps the description and when-to-use the file already had; the
preview then shows the new text without a second read.

Raw HTML in a body always appears as text (it is never parsed into elements), and
a link is only followed for `http:`, `https:`, `mailto:` and in-page `#anchors`;
any other destination renders as unclickable words.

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
  `SKILL.md`, so it applies everywhere.
- The **workspace override** is stored by this plugin, per workspace, in
  `~/.dsh/dsh-plugin-manager/overrides.json`. It takes effect through a skill
  provider that outranks the filesystem provider, so the model roster and the
  `skill` tool both follow it. It never rewrites the skill file and never
  affects another workspace.
- The control shows **one action per row, and it is always the reverse of what
  the row currently does**: `禁用` while the skill is enabled anywhere, `启用`
  while it is disabled anywhere. The caret beside it offers exactly the two
  directions for that state — `禁用（工作区）` and `禁用`, or `启用` and
  `启用（工作区）` — and everything is rebuilt from the row on each render, so a
  state change can never leave a stale option behind. The pill at the start of
  the action bar names the layer that decides the row, e.g. `全局启用` or
  `当前工作区禁用`.
- A global action also clears the workspace override. Without that, the override
  would keep deciding the row and the button would appear to do nothing.
- **Removing a workspace no longer throws its configuration away**: the
  overrides are kept for a retention window (7 days by default; 30/60 or any
  value from 1 to 365 in the settings, and retention can be switched off).
  Registering the same directory again asks whether to restore the old
  configuration — until you answer, it stays paused; discarding deletes it. Once
  the window passes and no session uses the directory, it is deleted; a live
  session in that directory defers the deletion.

The main button acts on the global layer when the skill has a writable file: from
`全局启用` or `启用工作区` it disables globally, and from `全局禁用` or
`禁用工作区` it enables globally. A skill that ships inside a plugin or the
harness has no file to rewrite, so its control stays on the workspace layer:
disabling records a `disabled` override, and enabling **clears** that override,
which hands the row back to the provider that owns the body. (An `enabled`
override needs a file to serve, so the panel never writes one for those rows.)
The reason (`插件提供的技能只能在本工作区切换`) sits on the same action bar as
the state, the control and the ⋯ menu — and a skill hidden by its own override
stays listed, so the switch is always reversible.

An `enabled` override serves the file the override was created from, falling back
to the same roots the scanner reads (custom directories, `dshHome`, `agentsHome`).
Looking only at the environment would make an override a silent no-op whenever a
home is configured on the bundle row instead.

If a skill file disappears while its override record remains, the panel shows a
stale card whose only action is clearing the record, so a leftover config is
never unreachable.

## Installing a skill

The upload button opens a dialog with three sources:

- **GitHub** — paste a `blob`, `tree` or `raw` URL. Sibling resources in the same
  directory are fetched when available.
- **本地文件夹** — type a host path, or press 从本地选择文件夹 to browse the
  host's directories in-app.
- **ZIP** — choose an archive. Archives are read in-app with a zero-dependency
  reader: zip64, encrypted entries, unknown compression methods, absolute paths
  and `..` escapes are rejected.

**A folder or an archive is scanned for every skill it holds.** As soon as a
source is chosen the dialog walks it (up to 4 levels, skipping `.git`,
`node_modules`, `dist` and similar), treats every directory with a `SKILL.md` as
one skill, and carries that skill's own sibling files — a nested skill's files are
never folded into its parent's. Each one is listed under "detected skills" with
its name prefilled from the directory (falling back to the declared `name:` when
the directory is not a legal name), and the name can be edited.

Every row has a checkbox and starts ticked; clicking anywhere on a row toggles it,
while clicking the name field only renames it. "Select all / Invert" and an
"n of m selected" count sit above the list, so installing a few skills out of a
collection takes two clicks. A row whose name the harness would reject can never
be ticked or submitted.

GitHub goes through the same detection: the host fetches `SKILL.md` and derives the
name by the same rule (the declared `name:` first, otherwise the last segment of
the repository path), so all three sources share one name field and one look. The
list appears only once skills are actually found, and the naming rule is shown
only when it is broken.

Three fields decide where it lands:

| field | choices |
| --- | --- |
| location | global `~/.dsh/skills` / `~/.agents/skills`, or workspace `.dsh/skills` / `.agents/skills` |
| directory | `.dsh` or `.agents` |
| method | copy (write the files) or link (one link to the source folder) |

All three are prefilled from the settings defaults (global: `.dsh` + copy,
workspace: `.agents` + link); changing one in the dialog affects that upload only.
An archive or GitHub source has no folder to keep, so asking for a link falls back
to a copy with a notice. Installing never overwrites: an existing name is reported
as skipped.

A skill installed as a link is tagged "软链" on its card and can be deleted
directly — deleting removes the link only, never the source folder.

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

## Settings → Module management

An independent **Module management** page is registered in DSH's Settings
navigation (`settings.section` slot, `order: 60`) so one feature module can be
stopped without uninstalling the whole plugin:

| Module | Switch (`settings.json`) | Effect when off |
| --- | --- | --- |
| MCP management | `modules.mcp` | MCP routes answer 403; the runtime stops mounting custom servers |
| Subagent preset management | `modules.agents` | Agent routes answer 403; the model catalog and `delegate_agent` pause |
| Skill management | `modules.skills` | Skill routes answer 403; the override provider serves no candidates |
| Rule management | `modules.rules` | Rule routes answer 403; no rule is injected and the `rules_load` tool is unregistered |

All four switches default to on. Turning one off only stops that module; saved
MCP definitions, agent cards, skill configuration and rule files are kept. Each row carries a
status pill, a compact live list (name / description / enablement) and a
**Manage** button that opens the matching tab of the main panel. The same module
switches also appear in the original settings dialog, and the settings route
stays reachable while any module is off.

## MCP servers

The **MCP** tab lists custom MCP servers. Custom servers declared in the profile
composition (the profile's `@deepseek-ai/dsh-mcp-manager/server` rows or the
`servers` dictionary of `@deepseek-ai/dsh-mcp-manager`, for example CodeGraph)
also appear there, tagged **Profile config** and shown read-only. They are user
custom servers, not official connector components: their connection state and
tool count come from `mcpManager.list()`, while editing, enabling and deleting
stay with the profile composition's writer. When both sources carry the same
name, this plugin's own definition wins. Official connector bundles (Feishu,
WeCom, DingTalk, Tencent Meeting, Notion, Tencent Docs, Linear) are registered
by their own Host rows and are not listed here.

### Credentials and template expansion

- **A secret row stores only a credential reference**: `mcp.json` gets
  `${credential:REF}`, never the plain value. `REF` is normalized from the row
  name: characters outside letters, digits and `_` become `_`, and a leading
  digit gets an `MCP_` prefix (for example `X-Api-Key` → `X_Api_Key`). Two
  different row names can normalize to the same reference, so save the
  credential under the normalized name; the form placeholder and hints show the
  reference that will be used.
- **Bearer tokens** work the same way: you name a credential, and the name is
  normalized into a template reference (for example `x-api-key` → `x_api_key`).
- **Template scope**: with `expandTemplates` enabled, every `${...}` in
  `command`, `args`, environment values, `cwd`, `url` and header values is
  treated as a credential template. Only a complete `${credential:REF}` is
  accepted; any other `${...}` is refused, and there is no escape syntax, so
  literal values should avoid `${...}`.

## Rules

Rules are behavioural constraints written for the model. Global rules come from
`~/.dsh/rules/*.md` (the directory can be overridden with the `rulesHome` config
or `DSH_RULES_HOME`), folder rules from each directory's `.dsh/rules/**/*.md`
(up to three nested levels) and from the compatible single files `RULES.md` and
`.dshrules`.

**Rules reach the model only through `system-reminder` and never through the
system prompt.** What a step admits is one extra user-role message appended to
the user batch, holding a single `<system-reminder>` frame: one sentence of
guidance (more specific rules take precedence, and none of them override system,
developer or direct user instructions), then one `Rules from: <path>` section per
rule. A `</system-reminder>` inside a body is escaped, so a rule file cannot
forge the frame boundary.

### The three ways a rule applies

| Rule | Condition | What the model sees |
| --- | --- | --- |
| Global | always | the whole body |
| Folder · always | `alwaysApply: true`, or no frontmatter | the whole body |
| Folder · smart | `alwaysApply: false` plus `description` | name and description only; the body is loaded with the `rules_load` tool when relevant |
| Folder · manual | `alwaysApply: false` and no `description` | nothing until `@rule:<name>` is mentioned or the tool loads it |

An `alwaysApply` that is present but not `true`/`false` causes the rule to be
**dropped** (not injected, not announced, not addressable by `@rule:`) with a
notice naming the file and the reason. An imported invalid file stays in the
list tagged "Invalid" and recovers once fixed in the editor. Saving is the other
way round: the mode buttons sync `alwaysApply` and `description` automatically,
while a hand-edited frontmatter with an invalid `alwaysApply` is refused by the
host with a 400 warning and the dialog stays open — nothing half-written lands
on disk.

### Name collisions and priority

Names are decided per **directory layer**: the global directory is one layer,
each directory that owns `.dsh/rules` is one layer (the single files `RULES.md`
and `.dshrules` belong to their directory's layer). Creating a same-name rule in
one layer is refused (blocked by the form and by the host with 409); if a layer
already holds duplicate files (for example from an import), every file stays
listed and warned about, and the first in load order applies. Across layers a
duplicate is ordinary priority: the more specific layer wins, a project rule
beats a global one, and the shadowed file stays listed tagged "Shadowed".
Injection, `@rule:<name>` and `rules_load` all resolve to the winner only.

### Scope

- Every level on the chain from the session directory up to the git root is in
  scope from the start.
- Rules of any other subdirectory enter scope only after a file under it is
  mentioned in a prompt or read, written or edited: a monorepo's module rules
  must not leak into an unrelated module's session.

Load order is global, then the repository root, then each level down to the
session directory, so "more specific rules take precedence" is the order of the
text rather than a sentence the model has to interpret. One injection is capped
at 32K bytes by default (`rulesBudgetBytes`): past that the broadest rules are
dropped first and the most specific one is truncated, and the frame says what it
omitted and truncated.

### Deltas and manual trigger

A rule enters the conversation once; afterwards it is sent again only when its
content changed (the frame says the file changed) or the file disappeared (the
frame retires it). Typing `@` in the composer offers rule candidates; picking
one inserts `@rule:<name>`, and that step carries the rule's full body. The
panel's **Rules** tab mirrors the MCP, Agents and Skills tabs: the same header,
search, scope/status filters, collapsible groups (with a "+" to add in that
layer), the same status pill and four-cell enablement split, restore question
and remembered view; plus a mode filter and an injection-budget bar. Enablement
has two layers: the global switch writes `disabled: true` into the rule file,
and the workspace layer uses a `rule:<name>` key in the shared `overrides.json`,
like the other three modules. A disabled rule is not injected, announced or
mentionable; one already in the conversation is retired on the next step.

## Configuration

The bundle row accepts the usual optional config:

```yaml
- id: skill-manager
  name: 'dsh-plugin-manager'
  config:
    dshHome: ~/.dsh          # where the global skill root and overrides live
    agentsHome: ~/.agents    # the agents-style global root
    customSkillDirs: []      # extra roots, ranked 300
    rulesHome: ~/.dsh/rules  # the global rules directory
    rulesBudgetBytes: 32768  # ceiling on one injected rule frame
    enabled: true            # set false to mount nothing
```

`customSkillDirs` also picks up rows from `@deepseek-ai/dsh-skill-filesystem`
when that plugin is mounted.

## Layout

```
src/shared/     types and constants shared by both halves
src/host/       scan → merge → enablement → catalog → lifecycle/cleanup → routes,
                plus the shadow provider
src/client/     the panel: data flow, filters, cards, dialogs (settings, restore,
                notice), the side preview, the Markdown reader, styles
tests/          unit tests for the pure logic, render tests for the components
scripts/        esbuild pipelines (host ESM, client CJS envelope, test bundles)
docs/           field reference and the lifecycle/design plan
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
npm run test       # 247 assertions: parsing, merging, enablement, provider contract,
                   # the request fence, remembered view state, the Markdown reader, the
                   # preview and its view modes, the MCP store/visibility/runtime rules,
                   # the MCP lifecycle, and server-rendered component tests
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
`docs/screenshot.png` is that page captured with Playwright.

`scripts/preview/build-harness.mjs` does the same for the interactive half: it
bundles the real page with a stubbed `fetch` into `.preview/harness.html`, which
a browser can drive through the actual path (load, double-click a card, read the
body, switch tabs, edit and save). A server render proves structure, never
effects, so this is what checks the interaction.

## Design notes

- [docs/skill-fields.md](docs/skill-fields.md) — every field of a skill row, the
  four scope × state combinations, and which of them leave `/name` usable.
- [docs/plan-workspace-config-lifecycle.md](docs/plan-workspace-config-lifecycle.md)
  — the settings surface, the workspace-config lifecycle (retention, restore
  prompt, explicit cleanup) and the decisions behind them (中文).
- [CHANGELOG.md](CHANGELOG.md) — per-version changes (中文).

## Agents

The **Agents** tab manages preset subagents. A card is a markdown file with
frontmatter under `.dsh/agents`, `.agents/agents` or `.claude/agents` (workspace
or global), or the `<name>/AGENT.md` bundle form:

```markdown
---
name: reviewer
description: Reviews code changes and reports risks, gaps and reproducible problems.
whenToUse: before merging
model: workbuddy/deepseek-v4-pro
---

You are a strict code reviewer.
```

It works differently from the "generate a preset" approach on purpose:

- **The main model sees only the description.** Name, description, when-to-use and
  a recommended model form a small catalog injected into the session and framed by
  the host in `<system-reminder>`; **this plugin never edits the official system
  prompt**, and the body never enters the main context.
- **The body is injected only when the role is delegated to.** `delegate_agent`
  reads the body from disk and sends it as the subagent's **first instruction** in
  its own session. The tool result carries a name and nothing else.
- **No preset is created and no profile is written.** The child joins its
  parent's current composition, so it keeps the parent's tool surface.
- **A recommended model is a pair** `provider/model`; a bare model name is
  ignored with a warning instead of guessing a provider.
- **Two enablement layers, the same as skills and MCP**: the card's own
  `disabled` frontmatter is the global layer, and each workspace has an override
  in the shared `overrides.json` (`agent:<name>`). Only enabled cards enter the
  model catalog, the `delegate_agent` available list, and routing.
- **The same page structure as the other two tabs**: the same header (refresh /
  settings / add), stats line, search, scope and status filters, collapsible
  groups, card split button and more menu (preview / edit or copy / delete).

Three limits are shown at the bottom of the panel: `tools` / `disallowedTools`
are recorded and **not enforced**; the body is the first instruction and **not a
system prompt**; `mcpServers` is recorded only. A team card (`team: true` plus
`members:`) hands the orchestrator member **names** only.

The local `workspace` parameter accepts any absolute path (same as the skill
module) and is protected only by the loopback/same-origin fence, not restricted
to registered workspaces. Editing writes atomically and replaces a symlink on
the card file; use "copy to my directory" when the link must be preserved.

> After changing this plugin, **disable and re-enable** its row: HMR watches the
> profile and patch files, not the plugin's built artifacts, so the running copy
> would otherwise stay old.

## Limitations

- 技能, MCP and 智能体 tabs are functional; 拓展 is a visible entry slot with no
  behavior yet.
- The preview's **Model** and **Extension** sections show an em dash placeholder:
  a skill is not bound to a model and no third-party bundle can ship skills yet.
  The sections keep their final shape so binding one later is a data change.
- The preview's body editor owns the body only. It saves the description and
  when-to-use the file already has, and editing those fields stays in the edit
  dialog, so one surface owns each field.
- A Markdown body is rendered by a built-in reader, not a full CommonMark parser:
  indented code blocks become paragraphs, a `---` under a paragraph is a
  thematic break rather than a setext heading, and a hard break collapses to a
  space. All three are shapes a `SKILL.md` hardly uses, and leaving them out
  removes the places a reader would surprise you.
- Provider-backed skills cannot be deleted or edited from the panel; the file
  belongs to a package.
- Symlinked skills can be toggled but not deleted or edited in place.
- Deletion moves a bundle into a `.trash` directory beside it; nothing is
  destroyed.
- Every route is loopback-only. A remote or proxied browser session is refused.
- Retention and the restore question are **lazy**: they run on host start or when
  the panel/settings opens, so "expired" and "actually deleted" can be up to one
  opening apart.
- Paths are normalized through `realpath`: a symlink or junction shares the same
  configuration as its target; only a missing or unresolvable directory falls
  back to literal normalization.
- The header picker lists **only the GUI workspace registry**, never session
  directories, so it always matches the list on the left (an earlier version also
  offered session-only directories, which is how two workspaces on the left became
  three in the picker).
- The panel **does not poll**. Every "read the truth" entry point triggers a full
  refresh: opening or re-entering the skill manager, switching pages inside the
  panel (拓展 / MCP / 技能 / 智能体), switching the source filter (全部 / 全局 /
  工作区 / 拓展 / 内置), changing the workspace, pressing refresh, and any
  mutation's read-back. If the selected workspace no longer exists, that read
  switches to one that does. The scroll offset resets only on a workspace change;
  page switches and re-entry keep the remembered position.
- **When a change takes effect**: a toggle in the panel is written immediately and
  the panel shows it at once; **new conversations** start from it. An **existing
  conversation does not change mid-flight**: the new configuration applies once
  that agent finishes, or when you interrupt and send a new instruction; a harness
  restart also applies it. A skill file changed outside the panel is picked up by
  pressing refresh, switching page, or re-entering the panel; a read never serves a
  stale cache.

## License

MIT
