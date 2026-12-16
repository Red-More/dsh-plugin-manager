# MCP 模块 · 设计与实施记录

> 状态：**已实现**（0.5.0）。
>
> 依据：本机运行的 DeepSeek Harness **0.3.0-rc.1（Desktop）** 源码与文档，
> 以及本插件既有的 SKILLS 模块实现（`src/host/*`、`src/client/*`）。
>
> 本文档先讲目标与依据，§11 记录实施结果与实施中发现并修复的缺陷。

---

## 1. 范围与边界

本模块**只管理"自定义自由 MCP 服务器"**，即用户在插件里自行添加的 MCP 定义。

**明确不包含**：

| 不做的部分 | 理由 |
| --- | --- |
| 官方连接器（飞书 / 企微 / 钉钉 / 腾讯会议 / Notion / 腾讯文档 / Linear） | 它们由各自的 Host 行调用 `ctx.mcpManager.register()` 注册，**没有 Loader 行**，不属于"自定义"。官方连接器页已在「设置 → 连接器」里，本模块不去碰它，也不镜像它。 |
| 通过 `ctx.connectors` 写 profile patch | 那会与官方连接器页争同一个写入面，且 `revision` 乐观并发是为官方页设计的。本模块用自己的存储与自己的运行时挂载。 |
| 官方 `mcp-manager` 的 `servers` 字典 | 与 Settings 页争同一个 volatile 字段。 |

> **本条是对需求的落实**：需求 4 要求"仅负责自定义自由 MCP 的管理能力，不包含官方 MCP 的相关管理逻辑"。

## 2. 为什么工作区级必须自建

这是本模块最重要的技术前提，先讲清楚。

**官方 DSH 不支持工作区级 MCP 配置**（已由源码核对）：

- `dsh-mcp-manager/README.md:32`：manager "governs the **global plane only**"；
  `:238`："instances mounted by agent presets or static `cordis.yml` rows are neither listed nor governed"。
- MCP 配置全部落在 **profile** 层（`~/.dsh/profiles/<name>/cordis.patch.yml`），没有任何 per-workspace 配置文件。
- 官方连接器的"导入"只读 `~/.codex/config.toml` 与 `~/.claude.json`，**明确不读**仓库级 `.mcp.json`。

而需求 2 要求"工作区级/全局级的双维度配置能力"。因此本模块**必须自建工作区层**。

### 2.1 自建工作区层的技术路径

运行时生效链路（来自 `dsh-mcp-client` 源码）：

```
McpClientHost.mount(config)          // host.ts:90-106 → ownerContext.plugin(McpClient)
   └─ 实例 fiber ctx 的 scope 标签 = ownerContext 的（通常为空）
        └─ ctx.tools.register(tool)  // status.ts:66-85 → 落在 tools 的 **global layer**
```

结论：**同一 host 的所有实例，工具都进 global layer，对所有 agent 可见**。这正是官方"global plane only"的实现原因。

因此"工作区级"只能通过 **agent 作用域上的限制** 来表达：

```
agent.ctx.tools.restrict({ deny: [...mcp__server__*] })   // tools/index.ts:273-296
   └─ visible(scope) 对继承来的工具逐层 admits() 过滤      // tools/index.ts:305-321
        └─ 从 getAll(agent) 中真正移除 → ToolStep.capture 不声明 → 模型看不到
```

关键性质（已核对代码）：

1. `restrict` 要求 scoped context，即必须从 `agent.ctx` 调用；
2. `deny` 接受任意名字（含尚不存在的），所以可以在工具同步完成前先挂上；
3. 被 deny 的工具**同时从 guidance 文本中消失**（`tools/index.ts:208-212`），这对 `toolLoading: 'on-demand'` 的 catalog 同样有效；
4. 即使模型硬调，也会在 `pipeline.ts:130-145` 以 `UNKNOWN_TOOL` 失败。

**这是真正的"不可见"**，而不是"调用时才报错"。

### 2.2 为什么不用另外两条路

| 方案 | 否决理由 |
| --- | --- |
| 全局 mount + `ctx.tools.guard` 按 cwd 拒绝 | 工具**仍然声明给模型**，白白消耗 token；模型会反复试错；且会先走审批通道再被拒。仅作纵深防御。 |
| 自定义 `ToolRegistry` + `ctx.tools.include` 按 scope 过滤 | `syncTools` 的 registrar 被硬编码为实例自己的 `McpStatusCell`（`connection.ts:242`），第三方**无法把工具导流进自定义 registry**。这是硬墙。 |
| 每工作区 mount 独立实例（serverName 加哈希） | 每个实例仍注册到 global layer，**单独用无效**；还带来 N 倍连接、`serverName` 32 字符上限。仅用于"按工作区独立的凭据/连接"这一可选增强。 |

## 3. 复用的既有能力（需求 2）

需求 2 要求"完整复用 SKILLS 模块的核心能力：生命周期配置机制、工作区/全局双维度配置能力、条目管理 / 增删改查 / 状态管理的统一交互范式"。

**复用方式：复用机制，不复用数据。**

| SKILLS 的能力 | MCP 模块如何复用 |
| --- | --- |
| **生命周期配置机制** | **直接复用同一套生命周期实现**：`active → retired → pending-restore → purged`、保留期（7/30/60 天 + 1–365 自定义、无永久）、懒对账（宿主启动 / `GET /list` / `GET /settings`）、重新注册时询问是否恢复、放弃=立即删除、有会话占用时暂缓删除。MCP 的工作区配置与技能覆盖**共用同一个生命周期时钟**与同一份 `roots` 元数据，因此"一个工作区的配置"在用户眼里是**一个整体**：移除工作区时技能覆盖和 MCP 覆盖一起退休、一起恢复、一起清理。 |
| **工作区/全局双维度** | 同一范式。全局层 = MCP 定义的**全局启用状态**（`enabled`）；工作区层 = 本工作区对它的**覆盖**（`enabled` / `disabled` / 跟随全局）。覆盖的键与技能覆盖同构：`规范路径 + \0 + 名称`。 |
| **条目管理 / 增删改查** | 同一范式：卡片三段式（身份 / 描述 / 操作栏）、`⋯` 更多菜单（编辑 / 复制为模板 / 删除）、删除二次确认、分割按钮四态（全局启用 / 当前工作区启用 / 全局禁用 / 当前工作区禁用）、caret 菜单永远只给"反向的两个动作"。 |
| **状态管理** | 同一范式：状态胶囊 `data-on` / `data-scoped`（工作区覆盖生效时加底色）、原因说明、失效行（`orphaned`）。 |
| **交互细节** | 同一范式：搜索、来源筛选 chips、状态筛选、分组折叠、滚动位置记忆、筛选记忆、恢复横幅常驻、恢复询问只对同一 `retiredAt` 问一次、乐观更新 + 失败回滚 + 行内错误、`window.__ModuleLoader__` 单例 bundle。 |
| **视觉体系** | **完全继承**：复用同一份 `styles.ts`（`.dsm-*` 前缀、`--dsm-control-h` / `--dsm-tool-h` / `--dsm-stroke` 变量、只使用 `--dsw-alias-*` 主题 token、卡片网格 `minmax(320px,1fr)`、圆角与字号阶梯）。MCP 模块新增的样式全部加在同一张表里并沿用同一套变量，因此不会出现"两个模块长得不一样"。 |

> 一句话：**SKILLS 有的机制 MCP 都有；SKILLS 长什么样 MCP 就长什么样。**

## 4. 参考官方连接器的操作体验（需求 3）

从官方连接器页（`dsh-client-ui-connectors`）吸收的、SKILLS 模块原本没有的点：

| 借鉴点 | 落地方式 |
| --- | --- |
| **"测试连接"再保存** | MCP 编辑对话框提供「测试连接」，走 `ctx.mcpClientHost.probe()`（`McpProbeResult`），显示"连接成功，共 N 个工具"或"测试失败：<原因>"。这是 MCP 特有的、SKILLS 没有的能力，必须对齐官方。 |
| **连接状态要看得见** | 行卡片显示连接状态：`connecting` / `connected(N 个工具)` / `failed` / `disabled`。官方用 Switch + 行内红字"启动失败：…"，本模块用**同语义的状态胶囊 + 原因行**（沿用 SKILLS 的视觉语法），而不是照搬 Switch。 |
| **危险操作二次确认** | 本地命令（`stdio`）会以用户权限运行，编辑/新建 stdio 服务器并保存时给出风险说明。删除同样二次确认。 |
| **动态行的表单几何** | 参数（args）、环境变量（env）、请求头（headers）都用「一行一条 + 虚线添加按钮」，与官方 `CustomServers.module.css:246-267` 同构。 |
| **校验时机** | 不在输入时实时报错；点保存后才汇总列出问题（`<ul role="alert">`）。与官方一致。 |
| **名称规则** | 复用 `serverName` 的合法集 `/^[A-Za-z0-9_-]{1,32}$/`，并在客户端先校验，避免服务端拒绝。 |

**同时保持 SKILLS 的认知**：官方连接器用 Switch 表达"开关"，SKILLS 用分割按钮表达"两个层级的启停"。本模块**必须用分割按钮**——因为这里真的有全局/工作区两层，Switch 表达不了。这是"与 SKILLS 完全对齐"优先于"照搬连接器控件"的地方，会在文案里说明两层语义。

## 5. 数据模型

### 5.1 新的持久化文档 `mcp.json`

与 `overrides.json`、`settings.json` 同目录（`<DSH_HOME>/dsh-plugin-manager/`）。

```json
{
  "version": 1,
  "servers": [
    {
      "name": "codegraph",
      "definition": {
        "transport": "stdio",
        "command": "npx",
        "args": ["-y", "codegraph-mcp"],
        "env": [],
        "cwd": ""
      },
      "description": "本地代码图谱",
      "scope": "global",
      "workspaceRoot": null,
      "enabled": true,
      "createdAt": 1764000000000,
      "updatedAt": 1764000000000
    }
  ]
}
```

字段说明：

| 字段 | 含义 |
| --- | --- |
| `name` | `serverName`，合法集 `[A-Za-z0-9_-]{1,32}`，全局唯一（跨全局与所有工作区） |
| `definition` | 连接定义。`transport: 'stdio'` 用 `command/args/env/cwd`；`transport: 'streamable-http'` 用 `url/headers` |
| `description` | 用户在列表里看到的说明，可空 |
| `scope` | `'global'` 或 `'workspace'`：这条定义属于哪一层 |
| `workspaceRoot` | `scope === 'workspace'` 时的规范工作区路径 |
| `enabled` | **全局层开关**：这条定义本身是否挂载 |
| `createdAt / updatedAt` | 展示与诊断用 |

**名称唯一性规则**：同名在全局与工作区之间也不允许共存。理由：`serverName` 是工具命名空间（`mcp__<name>__<tool>`），两个定义同名会让模型看到两套同名工具；而且 `McpClientHost` 的 `activeServerNames` 本来就是**全局唯一**的（见 §2.1）。因此"工作区定义"不是"同名的另一个变体"，而是"这条定义属于这个工作区"。

### 5.2 工作区覆盖层

复用既有 `OverrideStore`（`overrides.json`）的**记录结构**，但用**独立的命名空间**避免与技能同名冲突：

- 覆盖记录名格式：`mcp:<serverName>`（技能名永远不含 `:`，因此天然不冲突）。
- 这样做的收益：生命周期（`roots` 元数据的注册/退休/询问/清理）、规范路径归一（`realpath` + Windows 小写）、并发写序列化、原子写、`deleteRoot`、清理统计**全部零改动复用**。

### 5.3 生效规则

设 `def` 为命中的定义，`ws` 为当前工作区：

```
1. 定义选择：优先 workspace 定义（def.workspaceRoot == ws），否则 global 定义。
             都没有 → 这条 MCP 在本工作区不存在。
2. 全局层：def.enabled === false  → 全局不可见（不会 mount）。
3. 工作区层：override(ws, 'mcp:<name>')
             = 'disabled' → 本工作区不可见
             = 'enabled'  → 本工作区可见（即使全局关闭，也允许本工作区打开）
             = 无记录     → 跟随全局（= def.enabled）
4. effectiveVisible = 全局层 && 工作区层（按上面归约）
```

这与技能的 `resolveEnablement` 同构：全局层决定"是否启用"，工作区覆盖决定"本工作区是否例外"。

### 5.4 运行时挂载

- 全局定义且 `enabled`：宿主启动时 `ctx.mcpClientHost.mount()` 挂载，对所有 agent 可见。
- 工作区定义，或全局定义被某个工作区 `enabled` 覆盖：**也全局挂载一次**（因为 host 只有 global layer），然后用 `agent.ctx.tools.restrict({ deny })` 在**不需要它的 agent** 上把这批工具移除。
- 因此挂载集合 = 所有 `enabled` 或"被任一工作区 enabled 覆盖"的定义；限制集合 = 按该 agent 的 cwd 计算出的可见集合的补集。

> **代价要说清楚**：这意味着一台只为某个工作区启用的 MCP 服务器，其进程也会在整体上存在。这是 DSH 架构决定的（没有 per-scope 的 MCP 挂载点）。在 UI 上如实说明"工作区级 = 只在这些工作区向模型可见"，而不是承诺"只有这些工作区才连接"。

## 6. 路由契约

沿用同一前缀与风格：`/api/dsh-plugin-manager/mcp/*`。

| 方法 | 路径 | 请求 | 响应 |
| --- | --- | --- | --- |
| GET | `/mcp/list` | `?workspace=` | `McpListPayload` |
| POST | `/mcp/save` | `McpSaveBody` | `{ name }` |
| POST | `/mcp/delete` | `{ name }` | `{ trashed?: string }` |
| POST | `/mcp/set-global` | `{ name, enabled, workspace? }` | `{ ok: true }` |
| POST | `/mcp/set-override` | `{ name, override, workspace? }` | `{ ok: true }` |
| POST | `/mcp/probe` | `McpDefinitionBody` | `McpProbePayload` |
| POST | `/mcp/reconnect` | `{ name, workspace? }` | `{ ok: true }` |

全部走既有的 loopback 信任栅栏（`isLoopbackRequest`）与 `RouteError` 错误约定。

## 7. UI 结构

`MCP` 这个顶部页签（`TOP_TABS` 里已有 `mcp`）从占位符变成真实内容。

```
TopNav（拓展 / MCP / 技能 / 智能体）        ← 不变
├─ 工作区下拉                              ← 不变
├─ 标题行：MCP / 统计 / 刷新 / 设置 / 新建   ← 与 Skills 同构
├─ 恢复横幅（工作区配置待处理）              ← 复用
├─ 搜索框                                  ← 复用
├─ 筛选行：来源 chips（全部/全局/工作区）+ 状态 select + 计数 ← 复用
└─ 列表：分组（全局 MCP / 当前工作区 MCP）
     └─ 卡片：tile + 名称 + 标签 + 描述 + 状态胶囊 + 连接胶囊 + 分割按钮 + ⋯
```

对话框：
- **新建 / 编辑 MCP**（`McpFormDialog`）：名称、传输方式（分段控件：本地命令 / URL）、描述、按传输方式展开的字段、动态行（args / env / headers）、风险确认（stdio）、「测试连接」。
- **删除确认**（复用 `Dialog`）。
- **设置**：MCP 区块并入既有设置对话框（说明两层语义、连接时机、工作区级含义）。

## 8. 文件清单

**Shared**

| 文件 | 内容 |
| --- | --- |
| `src/shared/mcp-types.ts`（新） | `McpServerDefinition`、`McpScope`、`McpRow`、`McpListPayload`、`McpSaveBody`、`McpProbePayload`、`McpConnectionState` |
| `src/shared/mcp-constants.ts`（新） | `MCP_NAME_RE`、`MCP_OVERRIDE_PREFIX`、`MCP_FILE_NAME`、`PROBE_LIMITS`、`MCP_BODY_MAX` |
| `src/shared/constants.ts` | 追加 `ROUTES.mcp*` |
| `src/shared/types.ts` | 追加 `'mcp'` 到 `TopTab`（已存在），`McpListPayload` 复用 `RestorableInfo` |

**Host**

| 文件 | 内容 |
| --- | --- |
| `src/host/mcp/store.ts`（新） | `McpStore`：`mcp.json` 读写、名称唯一性、CRUD、原子写、并发序列化 |
| `src/host/mcp/resolve.ts`（新） | 纯函数：定义选择、两层归约、可见性、状态推导 |
| `src/host/mcp/catalog.ts`（新） | 组装 `McpListPayload`（行 + 分组 + 统计 + 可恢复信息） |
| `src/host/mcp/runtime.ts`（新） | `mcpClientHost` 挂载/卸载、`probe`、连接状态跟踪、按 agent `restrict` 对账、`guard` 纵深防御 |
| `src/host/mcp/routes.ts`（新） | `/mcp/*` 处理器 |
| `src/host/index.ts` | 接线：注入 `mcpClientHost`（可选）、启动 `runtime`、注册路由、把 MCP 覆盖并入既有 lifecycle |
| `src/host/cordis.ts` | 增加 `McpClientHostLike`、`ToolsServiceLike`、`WorkingDirectoryLike` 窄类型 |

**Client**

| 文件 | 内容 |
| --- | --- |
| `src/client/mcp-api.ts`（新） | `/mcp/*` 的类型化客户端 |
| `src/client/mcp-view.ts`（新） | 纯函数：筛选/排序/分组（复用 `catalog-view` 的匹配思路，适配 MCP 行） |
| `src/client/mcp-panel.tsx`（新） | MCP 面板本体（数据流与组合，与 `panel.tsx` 同构） |
| `src/client/components/mcp-card.tsx`（新） | MCP 卡片（三段式，复用分割按钮与菜单） |
| `src/client/components/mcp-group.tsx`（新） | 分组容器 |
| `src/client/components/mcp-form-dialog.tsx`（新） | 新建/编辑/测试连接 |
| `src/client/components/mcp-risk.tsx`（新） | stdio 风险确认 |
| `src/client/components/split-button.tsx` | 追加 MCP 版 `mcpRowActions`（不改动技能版） |
| `src/client/panel.tsx` | `topTab === 'mcp'` 时渲染 `McpPanel` |
| `src/client/page.tsx` | MCP 对话框分支 |
| `src/client/i18n.ts` | MCP 文案（中/英全量） |
| `src/client/styles.ts` | MCP 新增样式（沿用同一变量与几何） |

**测试**

| 文件 | 内容 |
| --- | --- |
| `tests/mcp.unit.test.mjs`（新） | 文档修复、两层归约、可见性、配置映射与凭据引用、连接状态映射、工具归属 |
| `tests/mcp.runtime.test.mjs`（新） | 挂载/卸载、按 agent 的 `restrict`、`guard`、限制撤销与替换、probe |
| `tests/mcp.e2e.test.mjs`（新） | 真实路由端到端（CRUD、两层、生命周期、宿主接线） |
| `tests/mcp.render.test.mjs`（新） | 卡片四态、连接胶囊、暂停态、分组、表单校验、风险确认、筛选排序、样式一致性 |

## 9. 验收标准（对应需求 5）

| # | 验收项 | 判定方式 |
| --- | --- | --- |
| 1 | 全局场景生效 | 全局定义 `enabled=true`，`/mcp/list` 报 `effectiveVisible=true`；运行时挂载；任意 agent 可见 |
| 2 | 工作区场景生效 | 工作区定义只在那个工作区 `effectiveVisible=true`；其他工作区为 `false` 且 `restrict` 把工具从 `getAll(agent)` 移除 |
| 3 | 覆盖优先级 | 全局 `disabled` + 工作区 `enabled` → 本工作区可见；全局 `enabled` + 工作区 `disabled` → 本工作区不可见 |
| 4 | 生命周期钩子 | 移除工作区 → 定义与覆盖进入 `retired`；到期且无会话 → 清除；同路径重注册 → 询问；恢复 → 立即生效；放弃 → 立即删除 |
| 5 | 与 SKILLS 完全对齐 | 卡片布局、分割按钮四态、菜单项、空态、筛选、记忆、恢复横幅、错误处理逐项对照 |
| 6 | 与官方连接器认知统一 | 「测试连接」、连接状态、动态行表单、风险确认、删除二次确认 |
| 7 | 不越界 | 不读不写官方连接器；不碰 `ctx.connectors`；不改 profile patch |

## 10. 实施顺序

1. **P1** 共享类型 + 存储 + 归约（纯逻辑，可单测）
2. **P2** 宿主运行时（挂载 / restrict / guard / 连接状态）+ 路由
3. **P3** 客户端面板 + 卡片 + 分割按钮 + 分组（视觉与交互对齐）
4. **P4** 表单对话框 + 测试连接 + 风险确认 + 删除确认
5. **P5** 生命周期接线（并入既有 lifecycle）+ 恢复横幅 + 清理统计
6. **P6** 测试与文档

## 11. 实施结果

### 11.1 交付物

全部按 §8 的文件清单落地：共享层 2 个新文件、宿主层 `src/host/mcp/` 下 5 个新文件、
客户端层 7 个新文件、测试 4 个新套件，另加 MCP 预览脚本与本文档。

### 11.2 验收结论

| # | 验收项 | 结果 |
| --- | --- | --- |
| 1 | 全局场景生效 | ✅ 全局开启 → 挂载 → 该工作区 `effectiveEnabled=true`（`mcp.runtime` / `mcp.e2e`） |
| 2 | 工作区场景生效 | ✅ `restrict({deny})` 精确覆盖该服务器的全部工具名；同一服务器在两个工作区解析出不同结果 |
| 3 | 覆盖优先级 | ✅ 四格矩阵双向断言，含"工作区强制开启全局已禁用"与"全局动作清除工作区覆盖" |
| 4 | 生命周期钩子 | ✅ 覆盖退休、重注册询问、暂停时拒绝写入、恢复、放弃即删、有会话时推迟 |
| 5 | 与 SKILLS 完全对齐 | ✅ 复用同一批组件与同一份样式变量；断言两个标签页各自不渲染顶栏、MCP 样式块只使用共享变量且无字面颜色 |
| 6 | 与官方连接器认知统一 | ✅ 「测试连接」走真实 `probe`；连接状态胶囊；动态 args/env/headers 行（虚线添加按钮）；勾选门槛的风险确认；删除二次确认 |
| 7 | 不越界 | ✅ 未引入 `ctx.connectors`、未读写 profile 补丁；官方连接器无 Loader 行，因此不可能出现在该列表里 |

### 11.3 实施中发现并修复的缺陷

`tests/mcp.runtime.test.mjs` 的三个断言在开发中直接暴露了实现里的真实缺陷（不是测试本身
的问题），这也是该套件存在的主要理由：

| 缺陷 | 后果 | 修复 |
| --- | --- | --- |
| `validate` 拒绝的定义没有实例，`info()` 因此报 `disabled` | 一张坏掉的服务器卡片会显示"已禁用"，用户会以为只是开关没打开，而看不出它根本起不来 | 用独立的 `failures` 表记录挂载失败与原因，`info()` 优先报告 `failed` |
| 被暂停的工作区在 `deniedFor` 里直接 `return []` | 与暂停语义**相反**：待恢复配置期间本应什么都不生效，实际却是全部工具都可见 | 暂停时拒绝全部已挂载服务器的工具名 |
| agent 消失时只 `restrictions.delete`，未调用 disposer | 限制泄漏：那个限制永远留在注册表里，后续同 id 的会话会发现工具凭空消失且无处可撤 | 先取 disposer 并调用，再移出记账 |
| `restrict()` 与其 disposer 都同步发 `tools/change`，而本插件订阅了它 | **无限重入**：`refreshVisibility` → `restrict` → 事件 → `refreshVisibility`……实测递归 80 层。旧实现还无条件重建限制，即使 deny 集合没变 | 记住已安装的 deny 集合，未变即返回；记账**先于** `restrict()` 调用（占位 disposer），嵌套那趟立刻看到"已满足"。递归降为 1 层且不再增长 |
| **`visibleOf` 完全没检查定义归属** | **跨工作区泄漏**：工作区 A 的定义，其工具在 B 里可见 —— 因为没覆盖、全局开关又是开的，两层都说"可以" | 把归属作为第一道判定：`scope === 'workspace'` 且 root 不等于当前工作区时直接 `false`；归属优先于两层与暂停 |

另有一处缺陷在阅读阶段发现并修复：`guard` 收到的 agent 只带 `{ id }`，而 `workspaceOf`
原本只读 `agent.session`，导致这道纵深防御**静默失效**。现改为依次尝试 `agent.session`
→ `agents.get(id)` → `sessions.list()`，并有专门断言固定这个调用形状。

### 11.4 已知限制

- **工作区层是可见性而非连接**：只为某工作区启用的服务器仍会启动。这是 DSH 只有一个
  全局工具层决定的，已在 README 与设置页如实写明。但代价仅限"进程与连接仍然存在"，
  **不是"工具被声明给所有工作区"** —— 其他工作区的模型确实看不到这些工具，调用链见 §12。
- `restrict` 与 `guard` 依赖 `agent.ctx` 与 `ctx.tools.guard` 的公开语义。若未来 DSH
  改为按作用域挂载 MCP，`runtime.ts` 的 `deniedFor` 是唯一需要改的地方。
- `on-demand` 服务器的工具清单依赖 harness 自身的 catalog 行为；本模块只把它写进配置，
  不复制加载逻辑。

## 12. 附加核实：工具有没有被声明给其他工作区的模型

这一节回答一个具体问题：一台只为工作区 A 启用的服务器，在工作区 B 的对话里，它的
`mcp__<name>__<tool>` 会不会出现在模型的工具清单里。逐跳核对运行版本源码（0.3.0-rc.1）后
结论是 **不会**。

### 12.1 调用链

| 跳 | 位置 | 做了什么 |
| --- | --- | --- |
| 1 | `dsh-agent-loop/src/agent.ts:295` `ToolStep.capture(this.loopCtx.tools, this)` | 每个 **step** 开头重新捕获一次声明 |
| 2 | `dsh-tools/src/step.ts:31` `resolveToolList(tools.getAll(agent))` | 用**该 agent** 作为 scope 取工具 |
| 3 | `dsh-tools/src/index.ts:387` `getAll(scope)` → `selectRoot(scope).getAll(scope)` | 按 facing scope 选 root 并查询 |
| 4 | `dsh-tools/src/index.ts:305` `visible(scope)` | 逐层 `admits(name)` 过滤继承来的工具 |
| 5 | `dsh-tools/src/index.ts:316` `if (layers.every(layer => layer.admits(name)))` | 被 deny 的名字**根本不进入**可见集合 |
| 6 | `dsh-tools/src/index.ts:145-148` `ctx.systemPrompt.tools(...)` | 用 `toolStep.declarations` 投影出 schema |
| 7 | `dsh-agent-loop/src/agent.ts:461` `buildRequest(..., assembly.tools, ...)` | 实际请求里的 `tools` 就是这个投影结果 |

第 5 跳是关键：deny 不是"调用时拒绝"，而是让名字从 `getAll(agent)` 里消失，因此第 6 跳
投影出的 schema 里没有它，第 7 跳发出去的请求里也就没有它。

### 12.2 限制为什么落在该 agent 上

- `restrict()` 的 scope 来自 `scopeOf(this.ctx)`，调用方是本插件持有的 `agent.ctx`；
- 该 scope 的 key 就是 agent 对象本身（`dsh-agent-loop/src/agent.ts:146` `createScope(loopCtx, this)`）；
- 限制以该 key 存在 `ScopedLayers.scoped`（`dsh-scope/src/store.ts:163`），`peek` / `chainLayers`
  都按同一个 key 查。

因此无论查询从哪个上下文发起，只要查询方传入的是那个 agent，就会解析到它自己的限制。

### 12.3 时序

`preStep`（含 `ToolStep.capture`）在**每个 step** 开头执行（`agent.ts:332-335` 的
`while (true)` 每次 `preStep(...)`），所以一个 turn 内的下一步就会用新的声明集合。真正
不会"回头修改"的是已经发出的那次请求；harness 另有 `tool-addition` / `tool-removal`
开发者消息（`agent.ts:674-687`）把声明变化告知模型。

> 早前本文件与设置页文案把生效时机写成"下一个 turn 边界"，那是错的：它按 **step** 生效。
> 已一并更正，`runtime.ts` 的注释也改为按 step 描述。

## 13. PR #2 审查反馈（issue #3，S1–S12）的修复记录

PR #2 合并后，issue #3 汇总了 12 项审查发现。下表逐项对应修复与测试；全部修复都在
`tests/mcp.e2e.test.mjs` 有对应断言（用例名以 S1–S12 注释分组）。

| 编号 | 问题 | 修复 | 测试 |
| --- | --- | --- | --- |
| S1 | `isLoopbackRequest` 是死代码；写路由可被跨站页面调用；`readJsonBody` 不校验 Content-Type | 技能与 MCP 路由的统一入口都调用 `isLoopbackRequest`，失败返回 403；请求体方法还要求 JSON Content-Type；Origin 拒绝不透明 `null` 与非 http(s) | `a cross-site or proxied request is refused with 403`、`a same-origin local JSON request is admitted`、`the skill routes share the same fence` |
| S2 | 同名编辑 MCP 定义不重启实例，旧配置继续运行 | 保存后无条件 `restart(name)`（重命名时先 restart 旧名） | `editing a definition in place restarts the mounted instance` |
| S3 | `secret` 行带值时明文使用并明文落盘 | 服务端规范化时清空 secret 行的 value；`valueOf` 对 secret 行一律生成引用；表单上勾选 secret 后 value 输入框禁用并清空 | `a secret row is stored as a reference even when a value is sent`、`a secret row becomes a credential reference, never a literal` |
| S4 | `restart` 绕开 `reconcile` 串行队列 | 抽出 `runQueued`，`reconcile` / `restart` 共用同一队列 | `a restart is serialized behind an in-flight reconcile` |
| S5 | 仅有工作区级 MCP 定义的工作区不被 lifecycle 跟踪；删定义清覆盖会误删 root 簿记 | lifecycle 新增 `definitionRoots` 钩子纳入 MCP 定义所属 root；清覆盖改用不碰 root 的 `removeRecord` | `a workspace scoped definition alone puts its workspace under the lifecycle`、`deleting a definition does not erase a root lifecycle bookkeeping` |
| S6 | canonical / normalize 路径拼写混用 | 新增 `canonicalWorkspaceRootSync`，同步实现使用 `realpathSync.native`（Windows 上才正确解析 junction）；可见性、暂停、归属、覆盖查询、store 的 for/delete 比较统一走 canonical | `a symlinked spelling of the owning workspace sees its own definition`、`a junction spelling of a workspace keeps its own definition, overrides and pause state` |
| S7 | `forcedAnywhere` 依赖 `roots()` 簿记，未建簿记时"工作区启用"不挂载 | 改为直接遍历 `store.all()` 的覆盖记录 | `a workspace override forces a mount through the real host wiring without root bookkeeping`（走真实 `apply` 的 `mcpForcedAnywhere`） |
| S8 | 重命名不迁移工作区覆盖 | 新增 `OverrideStore.renameKey` 并把旧键迁到新键（跨所有工作区；新键已有记录时不覆盖） | `renaming moves the workspace override to the new name`、`renaming migrates overrides recorded in several workspaces` |
| S9 | 恢复/暂停状态变化不刷新 MCP 可见性 | `invalidate` 改为触发一次 `reconcile`（覆盖恢复路由与所有技能路由） | `restoring a workspace reconciles the MCP runtime and lifts the agent restriction`（走真实 `apply` 的 `invalidate` 与 agent deny 刷新） |
| S10 | `McpStore.load` 与 purge 竞态；`lifecycleReady` 未等 `mcpReady` | `load` 进入串行队列且解析完才整体替换内存视图；`lifecycleReady` 等待 `mcpReady` | `a write while the store is loading waits for the load and keeps every definition`（用门控 `realpath` 制造确定交错） |
| S11 | 服务端校验比客户端宽松；`setGlobal` 不校验工作区定义归属 | `normalizeDefinition` 校验 http(s) URL 与 token 必有 `tokenRef`；store 名称大小写唯一；`setGlobal` 校验工作区定义归属 | `the server refuses what the client refuses`、`setGlobal refuses a workspace definition driven from another workspace` |
| S12 | 客户端 probe / list 竞态 | 表单加 `probeGeneration` 丢弃过期 probe；面板仅在 `mine === generation.current` 时清 loading | `the form dialog drops a stale probe response and keeps probing owned by the newest call`、`the MCP panel drops a stale list response and keeps loading owned by the newest request`（`react-test-renderer` 驱动延迟 promise） |

### 13.1 顺带修复（自查与 DSH 0.3.0-rc.2 适配）

- **`expandTemplates: true`**：rc.2 里 `dsh-mcp-client` 只有在 `expandTemplates` 开启时才
  解析 `${credential:REF}`（`credentials.ts` `if (!this.config.expandTemplates) return this.config`）。
  官方 `mcp-manager` 在 `clientConfig` 里显式设了 `true`；本模块的 `configOf` 之前漏了，
  会导致 secret 行与 token 引用把原文占位符发给服务器。已补上。
- **凭据引用名规范化**：`${credential:REF}` 的 REF 必须匹配 `[A-Za-z_][A-Za-z0-9_]*`；
  像 `x-api-key` 这样的 header 名或数字开头的 key 作为引用名是非法的。凭据存储侧
  （`dsh-credentials` 的 `credentialRef`、`dsh-credentials-local` 的 `refs`）使用同一
  POSIX 标识符语法，不会再次改写名称。`credentialRefOf`（位于 `src/shared/mcp-constants.ts`，
  宿主与客户端共用）做与官方连接器同样的规范化，并在 secret 行与 `tokenRef` 上使用；
  两个不同键可能归一到同一个引用，凭据需按规范化后的名称保存，表单 placeholder 与提示已展示
  规范化后的引用名。
- **模板展开范围说明**：`expandTemplates: true` 对所有定义的 `command` / `args` /
  `env` 值 / `cwd` / `url` / `headers` 值生效。普通字面值中的 `${...}` 也会参与模板校验：
  只有完整的 `${credential:REF}` 合法，其他 `${...}` 会在 `validate` 阶段被拒绝（没有
  转义写法，需改写字面量）。表单中已加入 `mcp.form.templateHint` 提示。
- **客户端 typecheck**：`tsconfig.json` 配置 `jsx: react-jsx` 并把 `src/**/*.tsx` 纳入
  `include`，修复了此前整个 client 组件未参与 typecheck 导致缺失 i18n key 未被发现的问题；
  补齐 `mcp.form.rowSecretPlaceholder` 与凭据引用提示文案，并修复 `.tsx` 暴露出的类型错误。
- **`restart` 不启动已禁用/不属于该工作区的定义**：`restartNow` 先检查 `mountSet()`，
  避免 reconnect 把一个开关关着的服务器拉起来。
- **`removeRecord`**：删除 MCP 定义时清覆盖不再经由 `set(..., 'default')`，避免连带删掉
  该工作区的 root 簿记（保留期时钟 / 待恢复询问）。

### 13.2 兼容性验证

- 合并 `origin/main`（1a28ff5，含 PR #2、PR #4 CI 与预览特性），无冲突。
- DSH 已升级到 **0.3.0-rc.2**；核对其 `mcpClientHost`（validate/mount/probe/authorization）、
  工具 `restrict`/`guard`/`getAll`、`McpConnectionStatusHandle` 与 `mcp-client` 配置
  schema，未发现破坏性变更；唯一需要适配的实质行为是 `expandTemplates`（见 §13.1）。
- 新增路由栅栏后，技能路由的既有测试夹具补上了本机 socket/Host/Content-Type，
  `npm run test` 全部通过（247 项，含 Windows junction、宿主级 S7/S9、确定交错 S10、
  `react-test-renderer` 驱动的 S12 行为测试）。
