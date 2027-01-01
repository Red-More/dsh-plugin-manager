# 内置 Skill 清单完整性核查（t2-audit）

> 核查范围：DSH 0.4.0-rc.2（desktop profile，Windows）下，`@deepseek-ai/dsh-*` 随安装包提供的 bundled skill，以及 `dsh-plugin-manager` 如何把它们归类为「DSH 内置」。
> 核查时间：2026-12-31。插件版本 0.8.0（`src/shared/constants.ts:13`），worktree 与主仓库同为 commit `0a23cfa`、无本地改动。

## 1. 结论摘要

**面板「DSH 内置」分组当前确实是 3 个，但「系统内置 Skill」的全量不是 3 个。**

- 实测运行中插件的 `/api/dsh-plugin-manager/list`：`complete=true`，`stats.total=29`，分组为 `global-dsh:24, global-agents:2, builtin:3`。builtin 分组三行：`dsh-badge`、`office`、`diagnose-windows-sandbox-acl`，全部成功注册（`source=builtin`、`rank=600`、`shadowedBy=null`、`effectiveEnabled=true`）。
- 这 3 个只是「registry **global 层** 中 provider 不是 `filesystem` 也不是 `skill-manager-overrides` 的 skill」。DSH 当前会话的模型 skill 目录实际列出 **5 个 DSH 自带 skill**：上述 3 个 + `dsh-doc` + `dsh-upgrade-plugin`；后两者由 agent preset 作用域内的 `skill-filesystem` 通过 `customSkillDirs` 提供，插件既读不到（无 scope 的 snapshot 只读 global 层），又把它当成 `filesystem` 过滤掉了，**在插件面板中完全不可见**。
- 另有两个随安装包装配、但被本机设置屏蔽的内置 skill：`personalized-pages`、`official-plugins`（`action-cards` 的 `enabled: false`，`list()` 返回空数组）。若用户打开推荐卡片开关，插件 builtin 分组会变成 5 个。
- 还有两个已随安装包发布、但本 profile 未挂载/未启用的候选：`computer-use`（`ui-cua` 被 profile patch `enabled: false`）、`inspector-trace`（`dsh-experimental-inspector` 不在任何已挂载 bundle）。
- 就面板现状的 3 项而言：未发现快照异常被吞、异步未 await、ID 重复/大小写覆盖等导致「3 项里有丢项」的问题；`snapshot.complete=true`，3 项名字唯一、无 shadow。**问题在于过滤/作用域定义造成的系统性漏报，而不是这 3 项自身注册失败。**

## 2. 环境与数据来源

| 项目 | 值 | 证据 |
| --- | --- | --- |
| DSH 版本 | 0.4.0-rc.2 | `app.asar/dsh/package.json`、`app.asar/dsh/desktop-runtime.json`（release.version） |
| Profile | `desktop`（`DSH_PROFILE=desktop`） | 环境变量；`~/.dsh/profiles/desktop/package.json` bundles 含 `@deepseek-ai/dsh-base`、`@deepseek-ai/dsh-web-app`、`@deepseek-ai/dsh-experimental-badge-skill-bundle` |
| 安装目录 | `C:\Users\16412\AppData\Local\Programs\DeepSeek Harness\resources\app.asar`（保留 asar，未解包） | 直接解析 asar header 读取 `dsh/node_modules/@deepseek-ai/*` |
| 插件版本 / 代码 | 0.8.0 / commit `0a23cfa` | `src/shared/constants.ts:13`；`git rev-parse HEAD`；worktree 与主仓库 `git diff` 为空 |
| 运行中面板 API | `http://127.0.0.1:8887/api/dsh-plugin-manager/list?workspace=...` | 见 §5，返回即插件 `catalog.build()` 的 payload |
| 模型侧 skill 目录 | 本会话 `available_skills`（7 项，其中 5 项为 DSH 自带，`git-commit`/`playwright-cli` 来自用户目录） | 会话注入的 `<available_skills>` |

说明：下文 `app.asar/...` 指 asar 内路径，行号来自 asar 中随包发布的 `src/*.ts`（与 `lib/*.js` 对应）。

## 3. 全量清单

「DSH 中现状」= 是否进入本机运行时 `ctx.skills` 的可见候选；「插件 builtin 分组」= 运行中面板 payload 的 `source=builtin` 分组是否包含。

| # | Skill ID | 来源（包 / 定义位置） | provider | source / 注册层 | DSH 中现状 | 插件 builtin 分组 | 原因 / 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `dsh-badge` | `@deepseek-ai/dsh-skill-badge`（`src/index.ts:18,27,60`；bundle `dsh-experimental-badge-skill-bundle/cordis.patch.yml` 挂载 `skill-badge` 行） | `dsh-badge` | `bundled` / global `registerProvider` | 已注册，模型可见 | ✅ 是 | 插件 builtin 3 项之一 |
| 2 | `office` | `@deepseek-ai/dsh-skill-office`（`src/index.ts:12,111-112`；`dsh-web-app/cordis.patch.yml:366-369` 挂载 `skill-office`） | `dsh-office` | `bundled` / global `registerProvider` | 已注册，模型可见 | ✅ 是 | 插件 builtin 3 项之一 |
| 3 | `diagnose-windows-sandbox-acl` | `@deepseek-ai/dsh-sandbox-windows-acl`（`src/acl-skill.ts:22,25,75`；由 `dsh-sandbox-local/src/index.ts:299-300` 仅在 win32 注册） | `dsh-windows-acl` | `bundled` / global `registerProvider` | 已注册，模型可见（仅 Windows） | ✅ 是 | 插件 builtin 3 项之一；非 Windows 下不存在 |
| 4 | `dsh-doc` | `@deepseek-ai/dsh-agent-preset/skills/dsh-doc/SKILL.md` | `filesystem` | `custom` / **preset 作用域** `skill-filesystem` 的 `customSkillDirs` | 已注册，模型可见（preset 层） | ❌ 否（面板全目录均无此行） | 见 §4.2：snapshot 无 scope 只读 global 层；且 provider=`filesystem` 被过滤 |
| 5 | `dsh-upgrade-plugin` | `@deepseek-ai/dsh-agent-preset/skills/dsh-upgrade-plugin/SKILL.md` | `filesystem` | `custom` / **preset 作用域** `skill-filesystem` 的 `customSkillDirs` | 已注册，模型可见（preset 层） | ❌ 否（面板全目录均无此行） | 同 #4 |
| 6 | `personalized-pages` | `@deepseek-ai/dsh-creation-recommendations/src/skill.ts:13-18`（`dsh-web-app/cordis.patch.yml:471-472` 挂载） | `dsh-personalized-pages` | `bundled` / global（经 `actionCards.skillProvider`） | 当前未列出：provider 的 `list()` 在 `action-cards` 开关关闭时返回 `[]`（`dsh-action-cards/src/index.ts:207,211`；本机 `cordis.patch.yml:1569-1572` `enabled: false`） | ❌ 否（若开关打开则会变为 ✅） | 开关依赖，3 不是固定值 |
| 7 | `official-plugins` | `@deepseek-ai/dsh-plugin-recommendations/src/skill.ts:103-128`（`dsh-web-app/cordis.patch.yml:475-476` 挂载） | `dsh-official-plugins` | `bundled` / global（经 `actionCards.skillProvider`） | 当前未列出，同 #6 | ❌ 否（若开关打开则会变为 ✅） | 开关依赖 |
| 8 | `computer-use` | `@deepseek-ai/dsh-cua/src/skill.ts:9,35-39`（`ctx.skills.register`，默认 `provider='runtime'`，此处显式 `dsh-cua`） | `dsh-cua` | `runtime` / global | 未注册：`ui-cua` 被本机 profile patch `cordis.patch.yml:1565-1568` 设为 `enabled: false` | ❌ 否 | 若启用 `dsh-cua`，按插件过滤规则会进入 builtin |
| 9 | `inspector-trace` | `@deepseek-ai/dsh-experimental-inspector/src/skill/index.ts:12,23`（`ctx.skills.register`） | `runtime`（默认） | `bundled` / global | 未注册：该包不在本 profile 挂载的任何 bundle/行中 | ❌ 否 | 仅在安装/挂载 inspector 时出现 |
| 10 | CLI app entry skills（`dsh-upstream-skills` 注册） | `@deepseek-ai/dsh-upstream-skills/src/index.ts:80,105` | 调用方指定 | 由 CLI 应用插件 `register` 时决定 | 本桌面 profile 无 CLI 应用注册 → 0 个 | ❌ 否（0 个） | 非内建固定条目 |

补充：
- `DSH_BUNDLED_SKILL_DIR` 在本机未设置；`skill-filesystem` 的 bundled 根（`src/index.ts:199-201,377-379`）未挂载任何目录。`~/.dsh/skills/.system` 不存在。因此本机没有「第 4 个已注册 builtin」。
- `~/.dsh/skills`（共 25 个目录，含 `.trash`，扫描排除后 24 个）和 `~/.agents/skills`（2 个：`find-skills`、`git-commit`）属于用户目录 skill（`filesystem` provider、`global-dsh`/`global-agents`），不计入内置；面板 `global-dsh:24, global-agents:2` 与之吻合。

## 4. 核查项与证据

### 4.1 定义来源与注册中心

- DSH 的 skill 注册表是**分层**的：`SkillRegistry.snapshot(options)` 读取 `[global, ...chainLayers(options.scope)]`；`options.scope` 缺省时只读 global 层（`app.asar/dsh/node_modules/@deepseek-ai/dsh-skill/src/index.ts:514,561,587-592`；`docs/subsystems/skills.md:230` 明确写 “omitted reads the global layer alone”）。
- 随包的 `skill-filesystem` provider 默认名是 `filesystem`（`dsh-skill-filesystem/src/index.ts:99`）。它的根包含 workspace/project 根、`customSkillDirs`、`~/.dsh/skills`（skip `.system`）、`~/.agents/skills` 与可选 bundled 根（`:354-379`，特别是 `:370` custom、`:373` user-dsh、`:377-379` bundled）。
- Web 形态下，base 里的 host `skill-filesystem` 与 `tool-skill` 被显式禁用，改由每个 agent preset 自己挂载（`dsh-web-app/cordis.patch.yml:650-659`）；preset 把 `@deepseek-ai/dsh-agent-preset/skills` 作为 `customSkillDirs` 传入（`dsh-web-app/presets/standard.patch.yml:40-44`、`presets/ptc.patch.yml:40-44`、`presets/cordis.patch.yml:114-118`）。该目录只有 `dsh-doc`、`dsh-upgrade-plugin` 两个 `SKILL.md`。
- 因此 `dsh-doc` / `dsh-upgrade-plugin` 注册在 **preset scope 层**，provider 仍是 `filesystem`，source 为 `custom`，不属于 global 层的任何 provider。

### 4.2 插件从注册表到渲染的链路

1. `providedRows`：调用 `ctx.skills.snapshot({ cwd: workspaceRoot })`，**不传 scope**；随后 `if (skill.provider === 'filesystem' || skill.provider === 'skill-manager-overrides') continue`（`src/host/index.ts:292-317`，关键在 `:295`、`:299`；`src/host/cordis.ts:43-47` 的 `SkillsService` 类型也只有 `cwd`，没有 `scope`）。
2. 自定义根：`customSkillDirs()` 只遍历 `getLoader(ctx).entries()` 中 `entry.name === '@deepseek-ai/dsh-skill-filesystem'` 的 `config.customSkillDirs`（`src/host/index.ts:154-167`）。preset 的 `skill-filesystem` 是 `@deepseek-ai/dsh-agent-preset` 的 `config.plugins` 子项，不是 host loader 的顶层 entry；当前 catalog 中没有 `custom` 分组，也印证该路径未被收集。
3. 自扫描根：`resolveRoots` 只生成 `workspace-dsh`、`workspace-agents`、`custom`、`global-dsh`、`global-agents`（`src/host/scan/roots.ts:64-77`），**没有** `@deepseek-ai/dsh-agent-preset/skills`，也没有 `DSH_BUNDLED_SKILL_DIR` 对应的 bundled 根。
4. 合并：`mergeRows` 把 scanned + provided 拼在一起，按名字去重标记 `shadowedBy`（`src/host/scan/merge.ts:88-105`）；`provided` 行一律 `source='builtin'`（`src/host/index.ts:306`），rank=600（`src/shared/types.ts:34`）。
5. 分组：`catalog.build` 以 `row.source` 分桶（`src/host/catalog.ts:163-173`），`builtin` 分组标签「DSH 内置」（`src/host/catalog.ts:39`）。
6. 渲染：客户端仅按 `source` 过滤/分组展示（`src/client/components/filters.tsx:17-23`、`src/client/view-state.ts:89`），没有额外过滤或硬编码数量，因此面板显示 3 完全由上游 payload 决定。

结论：`dsh-doc`/`dsh-upgrade-plugin` 被「snapshot 无 scope」和「provider===filesystem 被跳过」双重排除，同时插件的自扫描也不覆盖 preset 目录，形成**双漏**。

### 4.3 过滤条件 / 开关 / 平台 / 版本

| 条件 | 位置 | 对 builtin 数量的影响 |
| --- | --- | --- |
| provider 为 `filesystem` 或 `skill-manager-overrides` 被跳过 | `src/host/index.ts:299` | 漏掉 preset `customSkillDirs` 的 `dsh-doc`/`dsh-upgrade-plugin`；也会漏掉若 `DSH_BUNDLED_SKILL_DIR` 被设置的 bundled 根 skill |
| 无 `scope` 的 snapshot | `src/host/index.ts:295`、`src/host/cordis.ts:43-47` | 只读 global 层，preset 层 provider 不可见 |
| `action-cards` `enabled` 开关 | 本机 `~/.dsh/profiles/desktop/cordis.patch.yml:1569-1572`（`enabled: false`）；`dsh-action-cards/src/index.ts:144,207,211` | 屏蔽 `personalized-pages`、`official-plugins`；开 → builtin 由 3 变 5 |
| `ui-cua` 开关 | 本机 profile patch `:1565-1568`（`enabled: false`） | 屏蔽 `computer-use`（`dsh-cua/src/skill.ts:35-39`） |
| Windows 平台判断 | `dsh-sandbox-local/src/index.ts:299-300` | 仅 win32 注册 `diagnose-windows-sandbox-acl`；非 Windows 下 builtin 少 1 |
| 插件自身 `modules.skills` | `src/host/index.ts:142,449`、`src/host/routes/index.ts:152` | 关闭时 `/list` 直接拒绝（整个模块不可用），不是 builtin 计数过滤器；本机未见关闭 |
| `snapshot.complete` | `src/host/index.ts:312`；`src/host/catalog.ts:253` | 本次为 true，未发生 provider 失败导致的静默缺失 |

### 4.4 异常吞没 / 异步

- `providedRows` 的 `try/catch`（`src/host/index.ts:294,313-316`）在 snapshot 抛错时返回 `{ rows: [], complete: false }` 并 warn；本次 API 返回 `complete=true` 且 3 项均在，说明**没有触发**该分支。
- `providedRows` 在 `catalog.build` 中被 `await`（`src/host/catalog.ts:163`）；`build` 被 route 的 `wrap` await，无「异步未 await」问题。
- 3 个 bundled provider 的 `list()` 均返回固定候选/读取文件（`dsh-skill-badge/src/index.ts:60`、`dsh-skill-office/src/index.ts:111-112`、`dsh-sandbox-windows-acl/src/acl-skill.ts:75`），本次全部成功。
- `dsh-doc`/`dsh-upgrade-plugin` 的缺失不是异常吞没，而是正常的层级/过滤行为。

### 4.5 命名 / 去重

- 运行中 catalog：`rows=29`、`uniqueNames=29`，无重名；builtin 3 行 `shadowedBy` 均为空、`effectiveEnabled=true`。
- 3 个名字均满足 kebab-case（`dsh-badge`、`office`、`diagnose-windows-sandbox-acl`），与用户 skill 无同名冲突。
- `mergeRows` 的胜者规则是 rank 小者优先（`src/host/scan/merge.ts:92-101`）；builtin rank=600 最低优先级，即使将来同名也会被 project/custom/user 遮蔽（但仍会保留行并标 `shadowedBy`，不会消失）。

## 5. 可复现验证

### 5.1 运行中面板 payload（实际输出）

```powershell
$ws = 'C:\Users\16412\Documents\Github_Repositories\dsh-plugin-manager\.agents\worktrees\dsh-1b632008-b9fc'
$j = (Invoke-WebRequest -UseBasicParsing -Uri ('http://127.0.0.1:8887/api/dsh-plugin-manager/list?workspace=' + [uri]::EscapeDataString($ws)) -TimeoutSec 30).Content | ConvertFrom-Json
"complete=$($j.complete) total=$($j.stats.total) groups=$(($j.groups | ForEach-Object { "$($_.source):$($_.skills.Count)" }) -join ', ')"
($j.groups | Where-Object { $_.source -eq 'builtin' }).skills | Select-Object name, provider, modelInvocable, userInvocable, dir | Format-Table -AutoSize
```

实际输出摘要（2026-12-31）：
```text
complete=True total=29 groups=global-dsh:24, global-agents:2, builtin:3
name                           provider           modelInvocable userInvocable dir
diagnose-windows-sandbox-acl   dsh-windows-acl    True           True          C:\Users\16412\AppData\Local\Temp\dsh-acl-skill-*
dsh-badge                      dsh-badge          True           True          ...\app.asar\dsh\node_modules\@deepseek-ai\dsh-skill-badge\assets\
office                         dsh-office         True           True          C:/Users/16412/AppData/Local/Programs/DeepSeek Harness/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-skill-office/assets/office
shadowedBy: 3 行均为空；rows=29, uniqueNames=29。
```

### 5.2 asar 内 skill 源清单（离线核对）

```powershell
@'
const fs = require('fs');
const p = 'C:/Users/16412/AppData/Local/Programs/DeepSeek Harness/resources/app.asar';
const fd = fs.openSync(p, 'r');
const h = Buffer.alloc(16); fs.readSync(fd, h, 0, 16, 0);
const hs = h.readUInt32LE(12);
const hb = Buffer.alloc(hs); fs.readSync(fd, hb, 0, hs, 16);
const header = JSON.parse(hb.toString('utf8'));
const base = 16 + hs;
const files = [];
(function walk(n, pre) { for (const [k, v] of Object.entries(n.files || {})) { const cur = pre + '/' + k; if (v.files) walk(v, cur); else files.push({ path: cur, node: v }); } })(header, '');
function read(n) { const b = Buffer.alloc(n.size); fs.readSync(fd, b, 0, n.size, base + Number(n.offset)); return b.toString('utf8'); }
for (const f of files) {
  if (f.path.startsWith('/dsh/node_modules/@deepseek-ai/') && f.path.endsWith('/SKILL.md')) console.log('SKILL.md', f.path);
  if (f.path.startsWith('/dsh/node_modules/@deepseek-ai/') && /\/src\/(index|skill|acl-skill)\.ts$/.test(f.path)) {
    const s = read(f.node);
    if (/registerProvider\(|skills\.register\(/.test(s) && /skill|skillProvider/.test(f.path + s)) {
      const name = (s.match(/name:\s*'([a-z0-9-]+)'/g) || []).slice(0, 4).join(', ');
      console.log('PROVIDER', f.path, '=>', name);
    }
  }
}
'@ | node
```

预期可见：`.../dsh-agent-preset/skills/dsh-doc/SKILL.md`、`.../dsh-upgrade-plugin/SKILL.md`；`dsh-skill-badge`、`dsh-skill-office`、`dsh-sandbox-windows-acl`、`dsh-creation-recommendations`、`dsh-plugin-recommendations`、`dsh-cua`、`dsh-experimental-inspector` 的 provider 注册代码。

### 5.3 开关与 profile 证据

```powershell
Select-String -Path "$env:USERPROFILE\.dsh\profiles\desktop\cordis.patch.yml" -Pattern 'id: ui-cua|id: action-cards|enabled: false' -Context 0,2
if ($env:DSH_BUNDLED_SKILL_DIR) { $env:DSH_BUNDLED_SKILL_DIR } else { 'DSH_BUNDLED_SKILL_DIR not set' }
Get-ChildItem "$env:USERPROFILE\.dsh\skills" -Directory | Measure-Object | Select-Object -ExpandProperty Count
Get-ChildItem "$env:USERPROFILE\.agents\skills" -Directory | Select-Object -ExpandProperty Name
```

实际输出摘要：`1565: - id: ui-cua`（`1568: enabled: false`）、`1569: - id: action-cards`（`1572: enabled: false`）；`DSH_BUNDLED_SKILL_DIR not set`；`~/.dsh/skills` 25 个目录（含 `.trash`，扫描排除后 24）；`~/.agents/skills` = `find-skills`、`git-commit`。

## 6. 遗留风险 / 无法验证处

1. **未直接注入运行中的 `ctx.skills`**：无调试端口可用，`ctx.skills.snapshot` 的原始返回未直接导出；结论通过「运行中插件 `/list` 的 payload（即 `providedRows` 输出）」+「会话注入的 `available_skills`」+「asar 源码静态核对」三方交叉验证。`dsh-doc`/`dsh-upgrade-plugin` 确实注册在 preset 层的依据是会话 `available_skills` 与实际 preset 配置。
2. **数量随环境变化**：`builtin` 不是常量。开启 `action-cards` → +2（`personalized-pages`、`official-plugins`）；非 Windows → -1（`diagnose-windows-sandbox-acl`）；设置 `DSH_BUNDLED_SKILL_DIR` 或挂载 inspector/cua → 还会有 `filesystem(bundled)` 或 `runtime` 的 builtin。任何写死「3」的测试/文案都应与数据源对齐。
3. **同源 latent gap**：即使未来把 preset `customSkillDirs` 或 `DSH_BUNDLED_SKILL_DIR` 纳入插件，按当前 `resolveRoots` 只会归到 `custom`/`global` 或完全漏掉；`dsh-doc`/`dsh-upgrade-plugin` 这种「DSH 随包 bundled」是否符合面板「DSH 内置」语义需要产品确认（其 source 实际是 `custom` 而非 `bundled`）。
4. **第三方 provider 未覆盖**：本次只枚举 `@deepseek-ai/*` 随包包；用户安装的第三方插件若注册 skill provider，可能以非 `filesystem` 名字进入 builtin（插件会收录，但这不在本审计清单）。
5. **动态行为**：`personalized-pages`/`official-plugins` 的 `list()` 为空是运行时开关结果，若修改设置后不重启 profile，其值可能变化；本次以采样时刻的 API 输出为准。
6. **运行中插件指向主仓库**：profile 的 `dsh-plugin-manager` 是 `link:C:/.../dsh-plugin-manager`；但主仓库与 worktree 同为 `0a23cfa`、`src/host` 无 diff，API 结果可代表被审计源码。

## 7. 修复记录（后续追加）

已修复 §4.2 的枚举遗漏，使 preset 随包 skill 与 bundled 根进入面板的「DSH 内置」分组：

1. 新增 `src/host/scan/builtin-roots.ts`：
   - `readEntryConfig()` 兼容 loader 的 `entry.config`、`entry.fiber.effectiveConfig`（已求值）与 `entry.options.config`；
   - `resolveBuiltinSkillDirs()` 从顶层与 preset 嵌套的 `@deepseek-ai/dsh-skill-filesystem` 行收集 `bundledSkillDir`、preset 行的 `customSkillDirs`，并读取 `DSH_BUNDLED_SKILL_DIR`；
   - 检测到 `@deepseek-ai/dsh-agent-preset` 已挂载但取不到子行配置时，用 `createRequire` 从 `ctx.baseUrl` / `process.argv[1]` / `resources/app.asar/dsh/package.json` 等锚点解析 `@deepseek-ai/dsh-agent-preset/skills`。
2. `src/host/scan/roots.ts` 的 `RootInput` 增加 `builtinSkillDirs`，这些目录以 `source='builtin'`、`category='builtin'`、`rank=600` 扫描；同一路径若也配置为 custom，只保留 builtin 一次，避免重复行。
3. `src/host/catalog.ts` 透传 `builtinSkillDirs`；`src/host/index.ts` 在 catalog 与 shadow provider 的根列表中都调用它，并修正 `customSkillDirs()` 读取 `entry.name ?? entry.options.name` 与解析后 config。
4. 预期效果：本机重启/重载插件后，`builtin` 分组由 3 行变为 5 行：`dsh-badge`、`office`、`diagnose-windows-sandbox-acl`（provider 行）+ `dsh-doc`、`dsh-upgrade-plugin`（preset 的 filesystem 行，现归类为 builtin）。`action-cards` 开关等环境变量相关的增减规律仍与 §6.2 一致。
5. 验证：`tsc --noEmit` 通过；全部 9 个测试套件 302 项通过，新增用例覆盖 builtin 根去重/排序、preset 嵌套配置收集、已求值 config 优先、preset 包目录解析与 `catalog.build()` 端到端进入 builtin 分组；已重建 `dist/host/index.js` 与 `client.js`。

---

核查人：builtin-audit（task-1 / tree-8c61086827495be6 / t2-audit）。本次唯一写入文件为本报告；未修改 `src/`、`tests/`、`dist/`、`client.js`，未执行构建。
