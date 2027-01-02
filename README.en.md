[中文](README.md) | English

# DSH plugin manager for DeepSeek Harness

One panel to manage the plugins of a DeepSeek Harness agent: **skills**,
**preset subagents**, **rules** and **MCP servers**. The workspace picker applies
to skills, subagents, rules and MCP servers; MCP server definitions and
credentials still belong to the official Connectors service, while this plugin
keeps its own logical global switch and workspace overrides and automatically
keeps the official row mounted as needed.

A Claude Code plugin is a directory with a `.claude-plugin/plugin.json` manifest
that packages components such as `skills/`, `agents/`, `hooks/` and `.mcp.json`
as one installable unit, installed through `/plugin` and marketplaces and enabled
at the user, project or local scope. This manager brings the corresponding DSH
components — skills, subagents, rules and MCP servers — into one panel with a
global layer and per-workspace overrides.

> This manager does not install, enable or remove DSH runtime npm bundles; that
> is the job of the built-in plugin manager of DSH. The manager itself is
> installed as a DSH bundle.

DeepSeek Harness discovers skills from several places at once — the project you
are in, your home directory, the harness itself, and any plugin that ships its
own. This plugin puts all of that in one panel, and lets a single workspace
disagree with the global configuration without touching anyone else's.

## How it maps to Claude Code plugins

| Claude Code plugin | In this manager |
| --- | --- |
| `skills/` (`SKILL.md` instructions) | Skills tab: browse, install from GitHub / a local folder / a ZIP archive, preview and edit the body, enable per workspace |
| `agents/` (subagent definitions) | Agents tab: subagent cards, `delegate_agent` delegation, enable per workspace |
| `.mcp.json` (MCP servers) | MCP tab: read and write through the official Connectors service, enable, disable, test connections, and disable per workspace |
| Project conventions (such as `CLAUDE.md`) | Rules tab: global and directory-level rules, on-demand loading, `@rule:<name>` and `rules_load` |
| User / project / local scopes of `/plugin` | Global layer plus per-workspace enablement overrides (`overrides.json`) |
| Marketplaces and packaged plugins | The 拓展 tab: currently an entry placeholder; third-party plugin packages are not implemented ([feature request #16](https://github.com/Red-More/dsh-plugin-manager/issues/16)) |

## What you get

| Module | What it does |
| --- | --- |
| **Skills** | Lists every skill by source; installs from GitHub, a local folder or a ZIP archive; overrides enablement per workspace; opens a side preview with the rendered and editable `SKILL.md` body. |
| **Subagents** | Manages preset subagent cards. The main model sees only each card's name, description, when-to-use and recommended model; the body is injected into the subagent's session only when delegated through `delegate_agent`. |
| **Rules** | Manages global and directory-level rules with three activation modes (always, model-decided, manual). Rules are injected as a `<system-reminder>` frame, with the `rules_load` tool and `@rule:<name>` mentions. |
| **MCP** | Reads, edits, enables, disables, tests and restarts custom MCP servers through the official Connectors and MCP manager services, with JSON (default) and form views in live sync with the official Connectors page. The workspace layer disables a globally enabled server in one workspace and really hides its tools and rejects calls in that workspace's sessions. |
| **Module settings** | Settings → Module management lets you turn off the skills, subagents, rules or MCP entry of this plugin independently. |

## Install

The manager itself is a DSH bundle installed into a DSH profile rather than
copied by hand.

Install from GitHub (the built artifacts `dist/host/index.js` and `client.js` are
committed, so no build step is needed):

```bash
dsh plugin --profile web add github:Red-More/dsh-plugin-manager
```

Install from a local checkout:

```bash
dsh plugin --profile web add /absolute/path/to/dsh-plugin-manager
```

Install from npm (`dsh-agent-plugin-manager` is published):

```bash
dsh plugin --profile web add dsh-agent-plugin-manager
```

It requires DeepSeek Harness 0.4.0-rc.1 or a later compatible 0.4.x release
(`engines.dsh: ^0.4.0-rc.1`). Reload the profile (or restart DSH) after
installing; the **Plugin manager** row appears in the sidebar, and Settings →
Plugins shows the plugin as **DSH plugin manager**.

> Naming: the repository keeps the name `dsh-plugin-manager`, while the npm
> package is `dsh-agent-plugin-manager`. The npm name `dsh-plugin-manager` is
> already taken by another project, so this package uses a new name; both point
> to this repository. The plugin's internal state directory
> (`~/.dsh/dsh-plugin-manager/`) and API prefix stay unchanged, so existing
> configuration needs no migration.

## Quick start

1. Open **Plugin manager** in the sidebar and switch between the 拓展 / MCP / 技能 /
   智能体 / 规则 tabs at the top.
2. **Install a skill**: on the Skills tab choose Upload, then paste a GitHub URL,
   pick a local folder or choose a ZIP archive. The dialog detects every skill in
   the source; tick the ones to install, choose where they go (global or the
   current workspace's `.dsh/skills` or `.agents/skills`) and whether to copy or
   link them. Existing skills with the same name are skipped, never overwritten.
3. **Control a skill per workspace**: the main button on a card acts on the global
   layer, and the dropdown next to it offers the current-workspace override.
   Overrides live in `~/.dsh/dsh-plugin-manager/overrides.json` and never rewrite
   another workspace or the skill file.
4. **Preview and edit a skill**: click a card (not its buttons) to open the side
   preview with the rendered body. A writable `SKILL.md` can be edited and saved
   from the pencil button; the preview offers side, dialog and full-screen view
   modes.
5. **Manage subagents**: create cards (Markdown with front matter) on the Agents
   tab. The main model only sees each card's name, description, when-to-use and
   recommended model in its catalog; when needed it calls `delegate_agent`, and
   the plugin injects the card body as the subagent's first instruction in its own
   session.
6. **Manage rules**: create or edit global rules (`~/.dsh/rules/*.md`) and
   directory-level rules (`.dsh/rules/**/*.md`, `RULES.md`, `.dshrules`) on the
   Rules tab. Type `@` in the composer and pick `@rule:<name>` to bring a rule
   into context; the model can also load model-decided rules on demand with
   `rules_load`.
7. **Manage MCP servers**: edit custom servers on the MCP tab in JSON (default) or
   with the form. Save, enable, disable and delete go through the official
   Connectors service and stay in live sync with the official Connectors page.
   This needs the official Connectors and MCP manager enabled in the current
   profile; when they are unavailable the tab shows an unavailable notice.
8. **Module switches**: Settings → Module management turns the skills, subagents,
   rules or MCP entry of this plugin off independently. Turning a module off does
   not delete skills, cards, rule files or MCP configuration.
9. **Control MCP servers per workspace**: the MCP tab follows the top workspace
   picker. Each row shows the global state, the workspace override and the
   merged effective state; the split button reverses the current state and its
   caret offers the global and workspace directions. A global disable hides the
   server from every workspace, while a workspace can enable it alone: the
   plugin keeps the server running (official Connectors may show it as enabled)
   and exposes its tools only in the enabling workspaces.

## What it does

The **Plugin manager** row sits in the sidebar. Selecting it opens a page in the
center column:

- **Tabs across the top** separate 拓展 (extensions), MCP, 技能 (skills),
  智能体 (agents) and 规则 (rules). 技能, MCP, 智能体 and 规则 are
  implemented; 拓展 is a placeholder that says so instead of doing nothing. This
  manager manages the plugin components of an agent; installing, enabling and
  removing DSH runtime npm bundles stays with the built-in plugin manager of
  DSH.
- **A workspace picker** on the right scopes the page to exactly one workspace.
  There is no "all workspaces" entry: an override belongs to one workspace, and
  a scope that nothing is stored against would silently show another
  workspace's state. All four modules share this picker; the MCP tab reads the
  official server rows and this workspace's `mcp:<serverName>` overrides.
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
the global catalog; the MCP, Agents and Rules tabs apply the same rule.

## The skill preview

**Click a card** — its blank surface, its name or its description; the
controls on it do not count — and the panel keeps the list on the left while the
right of the same workspace shows that skill. Cards and preview titles use the
official DSH whale mark. It never covers the shell's global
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

The side preview never dims the list: the list keeps the same page surface whether
the preview is open or closed. A hairline edge, a soft leftward shadow and the
slightly raised drawer surface carry the hierarchy; only the dialog dims the
workspace behind its backdrop.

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
rule. The body has no separate "body" label: a leading H1 (such as
`# Generate Taro MiniApp`) is the section title, and the edit entry is a pencil
icon button on that title row with a hover fill and tooltip (or a compact
right-aligned row when the body starts without an H1). **Edit** is enabled by
the body's own writability: a provider-backed skill, a link, and a leftover
record whose file is gone each report their own reason instead of offering a
button that would fail. Saving writes the body back to
`SKILL.md` and keeps the description and when-to-use the file already had; the
preview then shows the new text without a second read. In edit mode the
description and metadata fields keep scrolling normally, the editor opens to
about `62vh`, and entering, cancelling or saving keeps the current scroll
offset; only the top controls and title row stay pinned.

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

**MCP servers have the same two layers**: the global layer is this plugin's
logical global switch (`mcp-global.json`, decoupled from the official row's
mount bit so the plugin may disagree with what the official page shows), and
the workspace layer is the shared `mcp:<serverName>` record in `overrides.json`.
The four-cell matrix matches skills: `disabled` hides the server in that
workspace; `enabled` shows it there even when the logical global switch is off;
with no override the global switch decides. A global disable hides the server
from every workspace. Whenever a workspace enables the server, the Host keeps
the official Connectors row mounted and maintains the visible-workspace set
(every known workspace except disabled ones when global is on, exactly the
enabling workspaces when global is off).

The workspace layer is enforced in sessions that belong to that workspace: the
Host half installs a `restrict({ deny })` mask on each Agent's
`agent.ctx.tools`, so the server's `mcp__<name>__*` tools (including the
on-demand loader `mcp__<name>__load_tools`) disappear from the model-visible
tool list, and one monotonic `tools.guard` rejects direct calls as well as the
shared resource tools (`list_mcp_resources`, `list_mcp_resource_templates`,
`read_mcp_resource`) naming that server. When no known MCP server is visible in
a workspace, those three shared resource tools are hidden there too. A tool
already loaded into a Session's
own scope by `toolLoading: on-demand` cannot be hidden by `restrict` any more,
but its calls are still rejected by the guard; in a PTC-only root that cannot
enumerate registered MCP tool names, the visibility mask cannot list the names
while call blocking still applies, and the panel shows a visibility-degradation
warning instead of pretending the list is hidden. When the runtime lacks the tools or
working-directory service, the panel disables the workspace switches and says
so instead of offering a switch that would do nothing.

MCP overrides share the lifecycle of skills, subagents and rules: a workspace
whose only configuration is an MCP override is still tracked (retire → retain →
restore question → purge); overrides stay paused until the restore question is
answered. After a server row is deleted on the official side, the next ready
server list removes `mcp:` records only for rows that were readably present and
are now confirmed gone, through `OverrideStore.removeRecord`, so the
workspace's lifecycle bookkeeping for other modules stays intact, and forgets
the server's logical global state. A temporarily unreadable row keeps its
override; leftover records that cannot be attributed on first start are shown
as “orphan overrides” and removed only when the user clicks “Clear orphan
overrides”. Stale keys in `mcp-global.json` that neither the official manager
nor any override mentions are cleaned while reading/reconciling.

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
| MCP management | `modules.mcp` | Only this plugin’s MCP management tab is hidden; official connectors, configured MCP servers and saved workspace overrides keep working |
| Subagent preset management | `modules.agents` | Agent routes answer 403; the model catalog and `delegate_agent` pause |
| Skill management | `modules.skills` | Skill routes answer 403; the override provider serves no candidates |
| Rule management | `modules.rules` | Rule routes answer 403; no rule is injected and the `rules_load` tool is unregistered |

All four switches default to on. Turning one off only stops this plugin’s module;
agent cards, skill configuration and rule files are kept, and custom MCP servers
remain owned by the official Connectors service; saved MCP workspace overrides
are still enforced. Each row carries a
status pill, a compact live list (name / description / enablement) and a
**Manage** button that opens the matching tab of the main panel. The same module
switches also appear in the original settings dialog, and the settings route
stays reachable while any module is off.

## MCP servers

The **MCP** tab is this plugin’s second entry point for official MCP server management. It keeps no server definition of its own: it reads and writes server rows through the official Connectors `connectors` Remote and reads runtime status, connection tests and restarts through the official MCP manager’s `mcpManager` Remote. It therefore shares the same profile configuration and the same write validation as the official Connectors page; a save or removal on either side appears on the other in real time. The extra state this plugin stores is its logical global switch (`mcp-global.json`) and the workspace override (`mcp:<serverName>` in the shared `overrides.json`), read and written through the Host `/mcp-overrides` and `/mcp-global` routes; there is no second server-definition store. **The plugin is allowed to disagree with the official switch**: to keep a “globally disabled, enabled in one workspace” server running, the Host adjusts the official row's mount bit through the official `connectors` service, so the official Connectors page may show the row as enabled while this plugin decides which workspaces see it. Official connector components (Feishu, WeCom, DingTalk, Tencent Meeting, Notion, Tencent Docs, Linear) are registered by their own Host rows and are not custom server rows, so they never appear in this list.

The tab requires the official Connectors plugin and MCP manager in the current profile; when the services are absent it shows an unavailable notice and never falls back to local storage.

### JSON view (default) and form view

- Every server opens in **JSON** by default and can switch to **form** in one click. Both views convert to the official `ServerDraft` in the browser and call `connectors.saveServer`; no server-definition store or MCP runtime was added. The plugin's own Host routes only read and write the logical global switch and workspace-override records.
- The JSON document is the official server-row config: `serverName` plus the fields of the current `transport` (`stdio` uses `command/args/env/cwd`, `streamable-http` uses `url/headers/oauth`), **without `enabled`** (use the list switch for on/off). Fields the official form does not edit (`toolLoading`, timeouts, `reconnect`, OAuth `credentialKey`, etc.) are displayed in the JSON but preserved by the official interface on save; they cannot be changed here, and a new server cannot set them.
- JSON syntax errors report line and column; semantic errors report a JSON path and line/column (name rules, URL, duplicate keys, OAuth rules, preserved-field changes, renames, credential-reference rules, …). The JSON view offers three starting examples and a format action.
- JSON and form share one draft: switching to the form requires valid JSON and all required credential values to be filled; a form edit switched back to JSON regenerates the equivalent official configuration.
- Both creating and editing default to JSON; an existing row cannot be renamed (the official save interface refuses it). While editing an existing row, an external official change is followed automatically when there are no unsaved edits; with local edits the editor shows a conflict and disables saving until “Reload official configuration” is pressed, so one side never silently overwrites the other.

### Credentials and templates

- The JSON never carries a real secret, only `${credential:REF}`. Whole-value credentials (environment variables / headers) and `Authorization: Bearer ${credential:REF}` tokens are recognized as credential references:
  - a reference already used by the server’s previous entry may be kept: an empty credential value keeps the stored value, a filled value rotates it;
  - a new reference must use the official derived name `MCP_<NAME>_ENV_<KEY>`, `MCP_<NAME>_HEADER_<KEY>` or `MCP_<NAME>_TOKEN` and a value entered under Credential values; the value is used for this save only, stored in the official credentials store, never written into the JSON and never echoed back;
  - any other reference that neither appeared in the row’s previous entry nor matches the derived name is refused, matching the official save interface’s restriction.
- Template expansion follows the official rules: ${...} in `command`, `args`, environment values, `cwd`, `url` and header values must be whole `${credential:REF}` tokens and there is no escape syntax. Inline references elsewhere are preserved as-is; a missing credential makes the server show “waiting for credentials” in the official MCP manager.

### Runtime status and actions

- Each row shows the logical global state (enabled / disabled; failed to start when the official row fails), the current workspace override (`Workspace override: disable` / `Workspace override: enable`) and the merged effective state (`Effective here: enabled/disabled`), plus the `mcpManager.watch` runtime state (connected with tool count, connecting, reconnecting, waiting for credentials/authorization, failed, closed, …). Inherited rows can be edited and switched but not removed; rows the official form cannot read (for example containing `__jsExpr`) show as unreadable and cannot be edited or switched here, nor can they hold a workspace override.
- Running servers can be probed; configured rows known to the official manager can be restarted; both are disabled when the official MCP manager is unavailable. Removal goes through the official `removeServer` and explains that saved secrets and authorization are deleted with the row.
- Saving or enabling a local command requires ticking a risk acknowledgement; a disabled row runs no local command and asks nothing. A conflict or refusal shows the reason returned by the official service; a conflict re-subscribes the server list automatically.

### Workspace layer

- **Four-cell merge**: the global layer is this plugin's logical global switch (`mcp-global.json`, following the official row state until recorded); the workspace layer is this workspace's `mcp:<serverName>` record (`enabled` / `disabled`, `default` clears). `disabled` hides; `enabled` shows the server in that workspace even when the logical global switch is off; with no override the global switch decides. A global disable hides the server from every workspace without an enable override. The Host maintains each server's visible-workspace set (`visibleWorkspaces`) and mount need (`mountDesired = logical global on OR at least one non-paused enabled workspace override`).
- **Allowed to differ from the official page**: the official row switch is also the official manager's mount control. The Host follows the official row list through the official `connectors` service and switches rows through `setServerEnabled` to match the mount need: for a globally disabled server enabled in one workspace, the official row is kept on and shows as enabled on the official page while tools stay visible only in the enabling workspaces, and the row carries a “Kept running for workspace” tag. An external toggle on the official page is treated as a change of the logical global switch (workspace overrides are kept), after which the mount bit is reconciled again and the row shows “Official switch re-aligned by the plugin” or “Official switch adopted as the global state”. Change the logical global switch in this plugin's panel; while any workspace still enables the server, the official row stays mounted. Refused mount switches are retried with bounded backoff (1.5s / 5s / 15s by default, configurable through `mcpMountRetryDelaysMs`), and the row shows the syncing state or the last error. A switch the official stream never confirms does not hold the row forever: after `mcpMountPendingTimeoutMs` (30s by default, `0` disables the wait) it is released and retried within the remaining budget.
- **Row controls**: the same split button as the other modules — the main button reverses the effective state (global enable/disable, or clearing this workspace's disable), and the caret offers the two directions for that state (`禁用（工作区）` + `禁用`, or `启用` + `启用（工作区）`). A global action also clears the workspace override. Restoring a workspace-disabled row only clears the override: it neither rewrites the global switch nor asks for a risk acknowledgement again for a local command that is already running. The risk acknowledgement appears only when the action actually starts a local command (global enable, or a workspace enable while the official row is off).
- **Actually enforced**: in sessions belonging to workspace W, a server not visible in W has none of its `mcp__<serverName>__*` tools in the model-visible tool list and its calls are rejected; other workspaces are unaffected. Session membership prefers the workspace registry (so a session moved into a subdirectory or worktree still belongs to its workspace) and falls back to the working directory / starting directory / nearest ancestor workspace when not attached. A paused workspace ignores overrides while the logical global disable remains in force. When the runtime lacks the `tools` or `workingDirectory` service, the panel disables the workspace switches and explains why.
- **On-demand loading and PTC**: `toolLoading: on-demand` normally exposes only `mcp__<serverName>__load_tools`; disabling the server hides that loader too. Tools already loaded into a session's own scope cannot be removed by `restrict`, but `tools.guard` still rejects calls. In a deployment with only a PTC root that cannot enumerate registered MCP tool names, the visibility mask cannot name the tools while call blocking still applies; the panel shows a visibility-degradation warning. When a tool registration carries MCP server provenance (`mcpServer` / `mcpServerName`), visibility uses it before falling back to the name prefix; current official DSH does not expose that metadata yet, and the capability request is recorded in `docs/upstream-mcp-visibility.md`.
- **Cleanup and lifecycle**: a workspace whose only configuration is an MCP override is still tracked by the shared lifecycle (retire → retain → restore question → purge); overrides stay paused until the restore question is answered (treated as no override, so they no longer force a mount either). The Host removes records only for rows that were readably present and are now confirmed gone (through `OverrideStore.removeRecord`, so the workspace's retention/restore bookkeeping is not removed with them) and forgets their logical global state; a temporarily unreadable row keeps its override, and leftover records that cannot be attributed on first start appear as orphan overrides that the user clears explicitly. The old `mcp.json` is still neither read nor migrated.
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
and remembered view; plus a mode filter. The injection budget, how rules are
injected and their scope live behind an info icon next to the title, revealed
on hover or focus; the icon turns warning-coloured when the budget nears or
exceeds its ceiling, so no numbers or bar sit permanently in the main view.
Enablement has two layers: the global switch writes `disabled: true` into the rule file,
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
    mcpMountRetryDelaysMs: [1500, 5000, 15000]  # retry backoff for refused official mount switches
    mcpMountPendingTimeoutMs: 30000         # stop waiting for official confirmation after 30s (0 = never)
    enabled: true            # set false to mount nothing
```

`customSkillDirs` also picks up rows from `@deepseek-ai/dsh-skill-filesystem`
when that plugin is mounted.

## Layout

```
src/shared/     types and constants shared by both halves
src/host/       scan → merge → enablement → catalog → lifecycle/cleanup → routes,
                plus the shadow provider, agents, rules, the workspace lifecycle
                and mcp/ (workspace-override routes + per-Agent tool enforcement)
src/shared/     shared contracts; mcp-types/mcp-json/mcp-constants/mcp-enablement
                hold the official Connectors MCP row types, the browser-side
                conversion/validation and the two-layer merge rules (there is no
                Host MCP server store or MCP runtime in this plugin)
src/client/     the panel: data flow, filters, cards, dialogs (settings, restore,
                notice), the side preview, the Markdown reader, styles;
                mcp-controller follows the official connectors and mcpManager
                Remotes; mcp-panel/mcp-editor/mcp-view/mcp-dialogs are the
                official-sync MCP tab (JSON default, form view)
tests/          unit tests for the pure logic, render tests for the components,
                MCP JSON/controller tests, MCP workspace-layer tests (routes,
                enforcement, lifecycle, split actions), Markdown/preview suites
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
npm run test       # parsing, merging, enablement, provider contract, the request fence,
                   # remembered view state, the Markdown reader/preview, official-sync MCP
                   # JSON conversion/validation, Remote controller streams, and rendered
                   # component tests for every module including rules and MCP
```

Two build-time guarantees are worth knowing about:

- The client bundle keeps `react` and `react-dom` **external**. Bundling either
  would ship a second React and produce "Invalid hook call" at runtime; the build
  asserts nothing of the sort sneaks in.
- The stylesheet uses only `--dsw-alias-*` host tokens, with zero literal colors,
  so light and dark themes both work without per-theme rules.

`scripts/preview/build-preview.mjs` renders the real components to a static page
for visual checks — the preview is generated from the shipped components.
`scripts/preview/build-mcp-preview.mjs` renders the MCP tab the same way, with
a ready-snapshot stub controller feeding the real components; both previews
share the stylesheet, so a visual divergence is immediately visible. Preview
artifacts and screenshots are written only to the ignored `.preview/` directory
and **are not committed**: the UI still has open issues, and screenshots will
return once it is stable.

`scripts/preview/build-harness.mjs` does the same for the interactive half: it
bundles the real page with a stubbed `fetch` into `.preview/harness.html`, which
a browser can drive through the actual path (load, click a card, read the
body, switch tabs, edit and save). A server render proves structure, never
effects, so this is what checks the interaction.

## Releasing

Publishing to npm needs two things first:

1. A first publish by an npm account that owns the name
`dsh-agent-plugin-manager` (the first publish needs a token with publish
   rights, or the package must be created on the npm website first).
2. Add the GitHub repository `Red-More/dsh-plugin-manager` and the workflow
   `publish.yml` (empty environment) under the package's Settings → Trusted
   publishing; after that, tag pushes publish with OIDC and no stored token.

Steps:

```bash
npm run verify
npm pack --dry-run          # inspect the tarball: dist, client.js, cordis.patch.yml, locale, icon, README, LICENSE
npm version minor           # bump the version and create a v* tag
git push --follow-tags
```

On a `v*` tag push, `publish.yml` runs the typecheck, build and tests again and
publishes with `npm publish --provenance --access public`. The `repository`,
`homepage` and `bugs` fields in `package.json` all point at this repository, so
the npm package page links back to GitHub.
The full first-publish and Trusted publishing steps are in
[docs/publishing.md](docs/publishing.md).

## Design notes

- [docs/skill-fields.md](docs/skill-fields.md) — every field of a skill row, the
  four scope × state combinations, and which of them leave `/name` usable.
- [docs/plan-workspace-config-lifecycle.md](docs/plan-workspace-config-lifecycle.md)
  — the settings surface, the workspace-config lifecycle (retention, restore
  prompt, explicit cleanup) and the decisions behind them (中文).
- [docs/plan-mcp-module.md](docs/plan-mcp-module.md) — architecture, JSON/form
  conversion, credential and preserved-field rules, live sync, the workspace
  override layer, runtime visibility/call enforcement and the fallback
  semantics for the official-sync MCP tab (中文).
- [docs/upstream-mcp-visibility.md](docs/upstream-mcp-visibility.md) — upstream
  capability requests for MCP tool provenance, PTC-root tool enumeration and
  prefix-based restrictions (中文).
- [scripts/smoke-mcp-workspace.mjs](scripts/smoke-mcp-workspace.mjs) — smoke
  script that installs the current plugin into a temporary `DSH_HOME` and checks
  the composed config; `--live` additionally runs a headless session that needs
  model credentials.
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
- **Explanations on demand**: the runtime description and the three limits
  below no longer occupy the main view. They live in an info icon beside the
  counts (hover, keyboard focus or click) and in full in the settings dialog's
  **Subagents** section.

The three limits live in settings and the overview info icon: `tools` /
`disallowedTools` are recorded and **not enforced**; the body is the first
instruction and **not a system prompt**; `mcpServers` is recorded only. A team
card (`team: true` plus `members:`) hands the orchestrator member **names** only.

**Context injection is editable in settings**: the Subagents section offers two
editable prompts, each with its own **Restore default** button. The **context
injection prompt** frames the available-subagent catalog injected into the main
session (it must keep the `{{agents}}` placeholder, replaced by the enabled
roles); the **delegation prompt** is the first instruction injected into a
child when a role is delegated, accepting `{{name}}`, `{{description}}`,
`{{whenToUse}}`, `{{body}}`, `{{team}}` and `{{members}}`. **When a session has
no enabled preset subagent, no catalog context is injected at all** (no empty
reminder), and a custom prompt cannot leak into that session either. Changes
take effect on the next model assembly.

The local `workspace` parameter accepts any absolute path (same as the skill
module) and is protected only by the loopback/same-origin fence, not restricted
to registered workspaces. Editing writes atomically and replaces a symlink on
the card file; use "copy to my directory" when the link must be preserved.

> After changing this plugin, **disable and re-enable** its row: HMR watches the
> profile and patch files, not the plugin's built artifacts, so the running copy
> would otherwise stay old.

## Limitations

- The Skills, MCP, Agents and Rules tabs are functional; the Extensions (拓展)
  tab is a visible entry slot with no behavior yet ([feature request #16](https://github.com/Red-More/dsh-plugin-manager/issues/16)).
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
- **The MCP tab depends entirely on the official Connectors and MCP manager
  services** (`remote:connectors` / `remote:mcpManager` in DSH 0.4). When those
  services are absent or the profile cannot hold custom server rows, the tab
  shows an unavailable notice and never falls back to local storage. The plugin
  no longer writes `mcp.json` or starts/hides MCP servers.
- **The official save interface accepts only form fields**: `toolLoading`,
  timeouts, `reconnect`, OAuth `credentialKey` and similar fields cannot be
  changed or set on a new row here; edit the profile config instead. The JSON
  view shows preserved fields and requires them to keep their previous values.
  Existing rows cannot be renamed; new credential references must use the
  official derived names and be given a value; `enabled` is not part of a row
  config (use the list switch).
- **The plugin may disagree with the official switch**: the logical global
  switch lives in `mcp-global.json`, and the official Connectors row is kept
  mounted whenever a globally disabled server is enabled in a workspace (the
  official page may therefore show it as enabled while this plugin decides its
  visibility). `modules.mcp` only hides this plugin’s MCP tab and never affects
  the official Connectors page or running servers; saved workspace overrides
  remain enforced. Connection tests are offered only on enabled rows; restarts
  only on configured rows known to the official manager.
  OAuth credential-key uniqueness is checked by the official MCP manager when a
  server is enabled; this page does not pre-empt that check. The JSON view shows
  the official-form-equivalent config (for example trimmed args or a normalized
  Bearer header name) while preserved and unknown row fields stay untouched.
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
  refresh: opening or re-entering the plugin manager, switching pages inside the
  panel (拓展 / MCP / 技能 / 智能体 / 规则), switching the source filter (全部 / 全局 /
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
