# DSH 子智能体：派发机制、角色可配置性、以及插件智能体管理的设计建议

> 状态：**原理核实 + 设计建议**。不改动代码。
>
> 范围：**只讲 DSH 自己的子智能体插件**（`dsh-subagent` / `dsh-tool-subagent` / `dsh-tool-subagent-control` /
> `dsh-agent-preset` / `dsh-agent-preset-registry` / `dsh-agent-team` / `dsh-tool-agent-team`）。
> 外部 CLI 如何被调用不在本文范围；外部工具只作为「角色声明文件的格式参照」出现。
>
> 依据：本机 DeepSeek Harness **0.3.0-rc.1（Desktop，profile `desktop`）** 的运行时
> `cordis_inspect`（`ctx.subagents` / `ctx.agentPresets` / `ctx.agentTeams` / `ctx.agents` / `ctx.tools`）、
> 已安装包 README，以及 `@deepseek-ai/dsh-web-app` 的 built-in preset 定义原文
> （`presets/standard.patch.yml`、`chat.patch.yml`、`minimal.patch.yml`）。

---

## 0. 四个问题的直答

| # | 问题 | 结论 |
| --- | --- | --- |
| 1 | 子智能体怎么被派发？是预设吗？有哪些？ | **是预设驱动的**。`standard` preset 内有一组 `delegation` 子插件行，里面挂了几台 `dsh-tool-subagent` 实例。**「有哪些子智能体」就等于「preset 里挂了哪些委派工具」**。本机实际是 `subagent`(spawn)、`subagent_fork`(fork)、`subagent_codex`(外部，来自另一个 bundle 的全局行)。 |
| 2 | 子智能体能否再派发子智能体？ | **机制上能，默认策略禁止**。深度是独立策略，Host 设置 `subagent.maxDepth` 默认 **1**；子级继承父的 preset 代际，所以它**手里有** `subagent` 工具，但每次尝试启动都会被 `DEPTH_EXCEEDED` 拒。调高该设置即可放开。 |
| 3 | 能否像 Trae 那样让用户配置「提示词 / 使用场景 / 可用工具 / skills / MCP」？ | **能，DSH 已经有完整机制，缺的只是图形界面**。这五样在 preset 里各有对应位置（见 §3）。 |
| 4 | 那我能自己实现这个配置界面吗？推荐吗？ | **可以做，且推荐做**——因为 `ctx.agentPresets.register()` 是**运行时公开接口**，插件能在不碰文件的情况下注册一个 preset 并让它出现在会话选择器里。但有一条必须规避的坑（§6.2）。 |

---

## 1. 派发链路：一次委派到底发生了什么

```
用户/模型
   │  tool call: subagent / subagent_fork / subagent_codex
   ▼
dsh-tool-subagent 实例        ← 一个 preset 行；绑定 provider + toolName
   │  ctx.subagents.startActivation({ provider, label, name?, prompt, parent, signal, delivery,
   │                                  agentPreset?, agentOptions?, outputSchema?, maxDepth? })
   ▼
SubagentManager (ctx.subagents)  ← Host 平面，全局唯一
   │  ① 校验能力位 ② 预留名字 ③ 占容量槽 ④ 按 provider 分支执行
   │
   ├─ 本地可继续 (continuable: true)   spawn / fork
   │     建真实子 Agent（持久 Session）
   │     继承历史？fork=是，spawn=否
   │     之后可 send_message / steer / 冷恢复
   │
   └─ 外部一次性 (start())             codex / claude-code / acp / dsh-sdk
         外部进程执行一次，返回 SubagentRun
         无子 Session，不接受后续输入
   ▼
结算：清理 → 归还容量 → 向父追加「完成通知」（父在线时）
```

要点（全部来自运行时契约）：

- **工具是「每实例一个 provider」**。`toolName` 必须互不相同，所以「一个角色一个工具」是天然支持的。
- **`ctx.subagents` 在 Host 平面**，不在 preset 里；preset 决定的是「这个 Agent 能看到哪几个委派工具」。
- **控制工具**（`list_agents` / `send_message` / `interrupt_agent` / `wait_agent`）来自另一个包
  `dsh-tool-subagent-control`，本机 standard preset 里 `interrupt: false`，所以**只有前三者**——这也解释了为什么
  当前工具目录里有 `list_agents`、`send_message`、`wait_agent` 而**没有** `interrupt_agent`。
- **容量**：每棵子智能体树一个池，默认 8，根不占位，满了直接拒绝、**不排队**。
- **名字**不是身份：根恒为 `lead`，后代是 `reviewer/checker` 这样的路径，身份永远是 `SessionId`。

---

## 2. 预设机制：角色到底声明在哪

### 2.1 一个 preset 就是一段 Cordis YAML

`@deepseek-ai/dsh-agent-preset` 的 Config 只有四项：`id`（必填）、`plugins`（必填）、`name`、`description`、`order`。

`plugins` 是**子插件行列表**——它同时决定了**工具面**和**提示词**。本机 `standard` preset 的原文（节选）：

```yaml
- id: preset-standard
  name: '@deepseek-ai/dsh-agent-preset'
  config:
    id: standard
    order: 1
    plugins:
      - id: persona
        name: '@deepseek-ai/dsh-persona'
        config: { prefix: 'You are a coding agent powered by the {{model}} model.' }
      - id: agent-instructions
        name: '@deepseek-ai/dsh-agent-instructions'
        config: { maxBytes: 65536 }
      - id: tool-fs
        name: '@deepseek-ai/dsh-tool-fs'
      - id: skill-filesystem
        name: '@deepseek-ai/dsh-skill-filesystem'
        config: { customSkillDirs: [<dsh-agent-preset>/skills] }
      - id: delegation
        name: cordis:group
        group: true
        config:
          - id: tool-subagent-control
            name: '@deepseek-ai/dsh-tool-subagent-control'
            config: { interrupt: false }
          - id: tool-subagent
            name: '@deepseek-ai/dsh-tool-subagent'
            config: { provider: spawn, toolName: subagent, modelSelection: true, modelDiscovery: true }
          - id: tool-subagent-fork
            name: '@deepseek-ai/dsh-tool-subagent'
            config: { provider: fork, toolName: subagent_fork }
          - id: workflow-ptc
            name: '@deepseek-ai/dsh-workflow-ptc'
            config: { provider: spawn }
          - id: tool-workflow
            name: '@deepseek-ai/dsh-tool-workflow'
```

本机当前有 **5 个** preset：`standard`(order 1) / `chat`(2) / `ptc` / `minimal`(4) / `cordis`。

### 2.2 三个必须知道的行为

| 行为 | 说明 |
| --- | --- |
| **代际锁定** | 一旦某个轮次在「会话已记录的 preset」之下开跑，该会话的 preset 就**锁死**（`agent-preset/locked`）。只有还没跑过轮次时才可 `select`。 |
| **改声明不影响已有 Agent** | 更新/移除声明会让旧代际退役；**已经在跑的 Agent 保留它加入时的代际**。所以「改角色」只对之后新建的会话/子智能体生效。 |
| **注册表不写回** | 没有任何接口接受 YAML 写回。`read` Remote 只把声明渲染成 YAML 给人看。写配置的正路是 **bundle 行 + `configEditor`**。 |

### 2.3 一条容易踩的迁移事实

`dsh-tool-subagent` 的 README 明确写着：**配置里出现 `persona` 或 `toolFilter` 会报迁移错误**。
也就是说「在委派工具上加一个工具白名单」这条路**已经被移除**了——**工具面只能由 preset 的 `plugins` 列表表达**。

---

## 3. 能力矩阵：Trae 那五样，DSH 分别在哪

| Trae 的「智能体」字段 | DSH 的对应物 | 怎么设 |
| --- | --- | --- |
| **提示词 / 系统提示词** | `@deepseek-ai/dsh-persona` 的 `prefix` / `suffix` | preset 里加一行 persona；`complete: true` 表示「只用这段当系统提示词」 |
| **使用场景 description** | preset 的 `name` / `description` | 只做展示；**模型看不到**（见下方注意） |
| **可用工具** | preset 的 `plugins` 列表 + 每个 tool 插件自己的 config | 挂哪个 `tool-*` 行就有那个工具；工具内部还能细分，例如 `tool-fs` 的 `read/write/edit/readImage` 四个布尔 |
| **skills** | `@deepseek-ai/dsh-skill-filesystem` 的 `customSkillDirs` / `includeDefaultRoots` | 每个 preset 挂自己的 skill 根 → **每个角色看到不同技能集** |
| **MCP** | 普通的 `@deepseek-ai/dsh-mcp-client` 行 | `dsh-mcp-manager` README 明确：「某台服务器只属于一个 agent preset 而非整个宿主时，继续用普通的 `dsh-mcp-client` 行」→ **MCP 可按 preset 隔离** |

> ⚠️ **注意**：`description` **不进模型上下文**。`dsh-tool-subagent` 的已知限制写着
> 「预设选项不含描述 —— `agent_preset` 只公开 id 及默认或继承提示，schema 不读取候选预设文档」。
> 所以「什么时候该用这个角色」这条信息，**必须写进 persona 的 prefix**，否则模型看不见。

### 3.1 给子智能体指定角色：两条路

| 方式 | 配置 | 适用 |
| --- | --- | --- |
| **模型每次自己选** | 委派工具设 `allowedAgentPresets: [reviewer, tester]` | 一个工具对应多个角色，模型按任务挑 |
| **一个角色一个工具**（推荐） | 多挂几台 `dsh-tool-subagent`，各配 `toolName: subagent_reviewer` + `agentPreset: reviewer` | 角色固定、语义清楚、模型不会挑错 |

第二条是 DSH 原生的「agent as tool」写法：`toolName` 天然要求唯一，`agentPreset` 直接绑定。
**限制**：`agentPreset` / `allowedAgentPresets` **只有进程内 `spawn` 支持**；`fork` 与外部后端会拒绝。

---

## 4. 「`.claude/agents/*.md` 被识别并作为 DSH 子智能体派发」——三条实现路径

先明确一个前提：`.claude/agents/*.md` 的文件内容 = **元数据（name/description/tools/model）+ 正文（系统提示词）**。
这在 DSH 里正好对应 **preset 的 description + persona.prefix + plugins**。所以「识别」不是读出来显示，而是**翻译成 preset**。

| 路径 | 做法 | 优点 | 缺点 | 建议 |
| --- | --- | --- | --- | --- |
| **A. 运行时注册**（最关键） | 插件在自己的 `ctx.effect` 里调用 `ctx.agentPresets.register({ id, name, description, plugins })`，把每个 `.claude/agents/*.md` 变成一个**虚拟 preset**，再用 `agentPreset` 绑定到委派工具 | **不碰磁盘**；改完立即生效；卸载插件自动撤回；能和 `allowedAgentPresets` 配合 | 注册是 effect 作用域的：插件卸载/重启后**消失**；而**已经记录该 preset 的会话在恢复时会因「预设缺失」被拒**（见 §6.2） | ✅ **做**，但要处理会话恢复 |
| **B. 生成 bundle 再安装** | 把每个角色写成一个最小 bundle（`package.json` + `cordis.patch.yml` 插 `@deepseek-ai/dsh-agent-preset` 行），走 `plugin_manager.install_bundle` | **持久**、可版本化、官方正路；重启后仍在 | 重、要重启、每个角色一个包 | ✅ 对「想长期保留」的角色做 |
| **C. 直接插 profile patch 行** | 用 `ctx.configEditor.insert()` 往 profile patch 加 preset 行 | 比 B 轻，无需打包 | 需要 `configEditor` 与可写的 profile；行 id 要管好 | ✅ 作为 B 的轻量替代 |

**翻译规则（三条，够用了）**：

```
name        → preset id（要转成 kebab-case；`.claude` 的 name 可能含大写）
description → preset.description（注意：模型看不见，见 §3）
正文        → persona.prefix
tools       → plugins 列表（白名单语义 ⇒ 只挂列出的 tool-* 行）
model       → 绑到委派工具或 provider 行的 model，而不是 preset 里（preset 没有 model 字段）
```

**必须说清楚的一处语义落差**：`.claude` 的 `tools` 是**允许列表**（只给列出的工具），
DSH 的 preset 是**组装列表**（挂什么有什么）。两者等价，但 DSH 没有「排除」语法——只能不挂。
另外 `tools` 里会出现 Claude 特有的工具名（`Read`/`Write`/`Bash`/`Task` 等），需要一张映射表：

| Claude 工具名 | DSH 对应行 |
| --- | --- |
| `Read`, `Write`, `Edit` | `@deepseek-ai/dsh-tool-fs`（可用 `read/write/edit` 布尔细分） |
| `Bash` | `@deepseek-ai/dsh-tool-bash` / `@deepseek-ai/dsh-tool-pwsh`（按平台） |
| `Glob`, `Grep` | `@deepseek-ai/dsh-tool-fs-search` |
| `WebFetch`, `WebSearch` | `@deepseek-ai/dsh-tool-web` |
| `Task` | `@deepseek-ai/dsh-tool-subagent`（即「再派子智能体」） |
| `TodoWrite` | `@deepseek-ai/dsh-tool-todo` |
| （无对应） | 丢弃，并在界面标出「该工具在 DSH 中不存在」 |

---

## 5. 智能体团队：DSH 预设了什么，插件能控什么

### 5.1 现状

- **没有预置任何团队，也没有预置任何成员**。Team 不是一个「成员清单」，它就是两样东西：
  1. 根 Session 日志里的一个**开关**（`team/mode`，`defaultEnabled: false`，**新会话默认关闭**）；
  2. 一块**持久共享任务板**（`team/task` 事件，CAS 版本号、DAG 依赖、`writeScopes` 仅告警）。
- **Team 不创建成员**。成员永远是 subagent 运行时建的；`teammate` = 子智能体。
- 官方 UI 已存在：`ui-agent-team`（会话面板「共享任务」分栏 + 模型菜单里的开关），`ui-settings-subagent`（子智能体页：深度、并行上限、默认模型、可用模型）。
- 本机 Team **服务与工具都挂着**（`dsh-base` 的 `agent-team` / `tool-agent-team` 行在），但每棵树默认关闭。

### 5.2 「控制成员的提示词与工具权限」——控制点不在 Team

这是最关键的一句：**Team 只管「谁在什么时候做哪个任务」，不管「成员是什么角色」。**

成员的提示词与工具面由它**自己的 preset 代际**决定：
- 若委派时传了 `agentPreset` → 用那个 preset；
- 若没传 → **加入父方当前 preset 代际**（所以默认情况下成员和父 Agent 能力完全一样）。

因此「给团队设定成员能力」的正确做法是：**为每个角色准备 preset，再让委派工具把这些 preset 绑出去**（§3.1 的第二种写法）。

### 5.3 插件能做的三件事（都合法且有接口）

| 能力 | 接口 | 说明 |
| --- | --- | --- |
| 读团队状态 | `ctx.agentTeams.isEnabled(agent)` | 需要一个**在线 Agent** 作参数 |
| 读任务板 | `ctx.agentTeams.listTasks(agent)` / `getTask` | 只读投影，可完整渲染 |
| 开/关团队 | `ctx.agentTeams.setEnabled(agent, enabled)` | `@Remote`，只能由**根**调用；后代调用会抛错 |

插件**不能**做：替成员改工具面（那是 preset 的事）、跨树协调、创建孤立成员。

---

## 6. 推荐方案

### 6.1 分三步走，每步都能独立交付

**第一步：只读「角色字典 + 运行时视图」**（零风险，建议先做）

- 角色来源三路：① `ctx.agentPresets.list()` + `readDocument(id)`（内置/自定义 preset）；
  ② `.claude/agents/*.md`、`.codex/agents/*.toml`、`.trae/agents/*.md` 的**文件发现**（只读）；
  ③ `.agents/skills` 之类的**注意不要混入**——那是技能源，不是角色。
- 运行时视图：`ctx.agents.list()` + `subagents.listDescendants(rootId)` + `capacityOf(caller)`；
  provider 清单**没有 `list()`**，只能靠 Loader 行 + `getProvider(name)` 探测 + 订阅
  `subagent/provider-added|removed` 自建缓存。
- 展示「这个角色能用哪些工具」：**从 preset 的 `plugins` 列表直接算**，不要试图查工具注册表。

**第二步：角色编辑 = 生成 preset**（正道）

- 编辑界面五块：提示词（persona.prefix）、说明（description，附「模型看不见」的提示）、
  工具（勾选的 `plugins` 行）、skills（`customSkillDirs`）、MCP（`dsh-mcp-client` 行）。
- 落盘二选一：`configEditor.insert()` 插 profile patch 行（轻），或生成 bundle 走 `plugin_manager`（重）。
- **必须给警告**：preset 不是沙箱，YAML 与插件能执行 Host 代码（官方已知限制原文）。

**第三步：把外部声明导入成角色**（回答「兼容三家」）

- 只对 **`.claude/agents/*.md`** 做完整映射（格式最接近：frontmatter + 正文）；
  Codex 的 TOML、Trae 的 MD 同构，但**先做 Claude 一家**，验证语义再扩。
- **导入是单向的**：读外部文件 → 生成 preset 草稿 → 用户预览 YAML → 确认后写入 DSH。
  **绝不回写** `.claude/` / `.codex/` / `.trae/` 目录。
- 导入后「派发」不需要新机制：用 `agentPreset` 绑定到委派工具即可，子智能体就跑在这个角色上。

### 6.2 一个必须规避的坑：虚拟 preset 与会话恢复

`ctx.agentPresets.register()` 是运行时注册，**绑定插件的 effect 生命周期**。而 DSH 的规则是：

> 「冷恢复从目标的 `agentPreset` 投影读取已保存的 preset 并挂载……**已保存的 preset 缺失或损坏时拒绝恢复**。」

所以如果插件用方案 A 注册了 `reviewer` 角色，用户拿它派发过任务，**然后插件被禁用/卸载**，
那个子会话就**恢复不了**。三条缓解办法，建议全做：

1. 虚拟 preset 的 id 加稳定前缀（如 `cpm:reviewer`），并在面板里明确标注「仅在本插件启用期间可用」。
2. 提供**「固化」按钮**：一键把虚拟 preset 写成 profile patch 行（方案 C），从此不再依赖插件。
3. 卸载/禁用时**不要静默**：至少写一条 host 日志说明哪些角色会失效。

### 6.3 推荐做 vs 不推荐做

**推荐**

- 只读角色字典 + 运行时树/容量视图。
- 角色编辑 → 生成/更新 preset 行（走 `configEditor` 或 bundle）。
- `.claude/agents` 单向导入 + 工具名映射表。
- Team 开关 + 任务板只读展示。

**不推荐 / 别做**

- ❌ 试图「运行时改某个已有会话的工具面」——preset 一旦有轮次就锁死，改不动。
- ❌ 给 `dsh-tool-subagent` 加 `toolFilter` / `persona` 配置——**会直接加载报错**（已移除的迁移路径）。
- ❌ 为 Team 伪造「团队配置文件」——DSH 没有这个对象，成员就是子智能体。
- ❌ 回写外部工具的 `agents/` 目录。
- ❌ 把 `.agents/skills` 当角色源——它已经是技能源（`workspace-agents` / `global-agents`）。

---

## 7. 判断「做对了没有」的验收点

- [ ] 面板能列出本机 5 个 preset，并显示每个 preset 的工具行数与工具名列表。
- [ ] 新建一个角色（提示词 + 勾选 3 个工具 + 1 个 skill 根），保存后能在会话选择器里选到，且该会话的模型确实只看到那 3 个工具。
- [ ] 该角色被用来派发一次子智能体后，子智能体复用同一角色（工具面一致），而不是继承父的工具面。
- [ ] 禁用插件后，面板明确提示「N 个角色将不可用」，并且固化过的角色仍然可恢复。
- [ ] 导入一个 `.claude/agents/*.md`，`tools` 里出现一个 DSH 不存在的工具名时，界面标出「已忽略」而不是静默丢弃。
- [ ] Team 分栏能读到开关状态与任务列表，且插件**不提供**修改成员能力的入口（那是 preset 的职责）。
