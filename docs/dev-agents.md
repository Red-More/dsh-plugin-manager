# 智能体模块 · 开发文档

> 状态：**已实现并验收**（v0.6.0 起与 MCP/技能预览合并后的 main 整合，247 项测试通过；对齐 DSH 0.3.0-rc.2 与 React 19）。
>
> 本文是 [`plan-agents.md`](./plan-agents.md) 的落地版。
> `plan-agents.md` 记录「为什么这么设计」；本文记录「照着怎么敲」，并把设计稿里
> **与 DSH 实际契约不符、会直接导致实现失败**的地方改正过来（§2）。
>
> 依据：本机 DeepSeek Harness **0.3.0-rc.2（Desktop，profile `desktop`）** 的
> `cordis_inspect` 实时服务目录，以及以下包源码：
> `dsh-system-prompt` / `dsh-tools` / `dsh-subagent` / `dsh-subagent-spawn-in-process` /
> `dsh-agent-preset-registry` / `dsh-working-directory` / `dsh-session`。
> 仓库依据：本仓库 `src/host/*`、`src/shared/*`、`docs/agent-management-design.md`。

---

## 1. 范围

### 1.1 交付物

| # | 交付 | 归档位置 |
| --- | --- | --- |
| D1 | 智能体卡片发现（多根、分层、遮蔽） | `src/host/agents/{roots,scan,merge,catalog}.ts` |
| D2 | 主模型可见的目录条目 | `src/host/agents/prompt.ts` |
| D3 | 委派工具 `delegate_agent` | `src/host/agents/tool.ts` |
| D4 | 智能体团队（成员清单 + 编排） | 并入 D1/D3，见 §6 |
| D5 | 写入 / 导入 / 删除 | `src/host/agents/writer.ts`、`src/host/routes/agents.ts` |
| D6 | 面板 `agents` tab | `src/client/components/agent-*.tsx` |

### 1.2 非目标（沿用 `plan-agents.md` §1.2，并补充两条）

| # | 不做 | 依据 |
| --- | --- | --- |
| N1 | 生成 / 修改 Agent Preset | 需要 profile 写入 + 代际锁定 + 卸载后会话拒恢复 |
| N2 | 按角色限制工具面 | preset 只有「挂载即拥有」，无排除语法 |
| N3 | 按角色隔离 MCP | 同上 |
| N4 | 每角色独立 system prompt | 正文落在**初始用户消息**，权威等级低于 system prompt |
| N5 | 与 `ctx.agentTeams` 任务板集成 | Team 成员即 subagent，注入已覆盖 |
| **N6** | **虚拟 preset 注册** | 本方案不注册任何 preset，见 §2.3 |
| **N7** | **尊重 `/model-selection-settings` 白名单** | 本方案直接调 `startActivation`，绕过该 UI 门禁；差异记录在 §2.7 与 R11，不实现 |

---

## 2. 事实核实：设计稿需要修正的地方

这一节是本轮唯一新增的硬信息。**E1 / E2 不修正会直接崩。**

### 2.1 ✅ 已核实成立的部分

| 设计稿断言 | 核实结果 | 出处 |
| --- | --- | --- |
| `startActivation().prompt` 是 `ContentBlock[]`，可放多个 block | ✅ 成立 | `dsh-subagent/src/types.ts` `SubagentStartRequest.prompt` |
| 省略 `agentPreset` → 加入父级当前代际 | ✅ 成立 | `dsh-subagent/src/child-agent.ts:133` `composedPreset(parent.ctx)` |
| `spawn` 的 `inheritsParentContext = false` | ✅ 成立 | `dsh-subagent-spawn-in-process/src/index.ts` |
| `agentOptions` 可覆盖模型 | ✅ 成立，**但有前提**，见 E2 | `child-agent.ts:91-112` |
| `AssembleContext` 能拿到 agent | ✅ 成立 | `dsh-agent/src/runtime-types.ts:18-25` 扩展出 `agent?` |
| `systemPrompt.context()` 的 `text` 是同步函数 | ✅ 成立 | `dsh-system-prompt/src/index.ts:445` `resolveContext`（DSH 0.3.0-rc.5） |
| 运行时上下文由宿主包 `<system-reminder>` | ✅ 成立 | `dsh-agent-loop/src/runtime-context.ts:87` |
| `getContextOrder('SUBAGENT_DELEGATION')` = 120 | ✅ 成立 | `dsh-system-prompt/src/index.ts:234` `CONTEXT_ORDERS` |
| 官方 `timeline:maintenance` 占用 121 | ✅ 成立 | `dsh-timeline/src/reminders.ts:81`（硬编码 121） |
| 不属于本插件、可安全 `optionalService` 获取 | ✅ 成立 | `tools` / `systemPrompt` / `subagents` 均为服务键 |

### 2.2 ❌ E1：`ctx.tools.register` 要的是 **编译好的** `ToolDefinition`，不是 DSL

> **实现时修正**：下面最初的分析基于 `defineTool`，但本插件**不依赖**
> `@deepseek-ai/dsh-tools`，无法调用它。实际必须直接构造 registry-ready 的定义。

`defineTool` 是宿主内部的**创作期 DSL**，它把 `parameters` / `output.schema` 编译成
原生 JSON Schema，再交给 `ctx.tools.register`。而 `register` 的签名是：

```ts
// dsh-tools/src/registry.ts
register(tool: ToolDefinition): () => void
```

`ToolDefinition extends ToolSchema`，其中 `ToolSchema.parameters` 是**已经编译好的
`Record<string, unknown>` JSON Schema**（`dsh-llm/src/types.ts:527`）。

**这解释了一个真实故障**：最初我用一个直通函数 `define = (options) => options` 假装
`defineTool`，结果 `register` 静默拒绝，`delegationReady` 一直为 `false`，而
`warn` 把它吞掉了。工具**完全没有出现在工具表里**。

**修正**：直接写出合法 JSON Schema：

```ts
export function delegateParametersSchema(): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      agent: { type: 'string', description: '…' },
      task: { type: 'string', description: '…' },
      description: { type: 'string', description: '…' },
    },
    required: ['agent', 'task'],
  }
}

export function delegateOutputSchema(): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      kind: { type: 'string', const: 'activation' },
      name: { type: 'string' },
    },
    required: ['kind', 'name'],
  }
}
```

`schema` 里**不要**写 `required` 的逐属性布尔标记（那是 DSL 的写法，不是 JSON Schema）；
对象级 `required` 数组才是标准形式。

**另一个必须做的加固**：`register` 抛错时要把原因**存下来并暴露给面板**
（`delegationNotes`），否则用户只看到"委派不可用"，无从判断是缺服务还是注册失败。

`DefineToolOptions` 的必需字段（供对照，仅宿主内部可用）：

| 字段 | 必需 | 说明 |
| --- | --- | --- |
| `name` | ✅ | 模型可见工具名 |
| `description` | ✅ | 工具描述 |
| `parameters` | ✅ | DSL 属性表，必填项写 `required: true` |
| `output` | ✅ | `{ schema: ValueSchemaSpec, render(args, value): ContentBlock[] }`，两者都必需 |
| `execute` | ✅ | `(args, exec: ToolRunContext) => Promise<JsonValue>` |
| `host` | 可选 | `'bound' \| 'explicit' \| 'independent'` |
| `guidance` | 可选 | 不鼓励新工具使用 |
| `timeoutMs` `deferLoading` `isConcurrencySafe` `presentCall` `presentResult` `finalizeContent` `projectContent` | 可选 | |

**定义形状（`tool.ts` 的实际实现）**：

```ts
const definition: ToolDefinitionFace = {
  name: DELEGATE_TOOL_NAME,
  host: 'independent',
  isConcurrencySafe: () => true,
  description: '…',
  parameters: delegateParametersSchema(),      // ← 原生 JSON Schema
  output: {
    schema: delegateOutputSchema(),             // ← 原生 JSON Schema
    render: (_args, value) => [{ type: 'text', text: `started subagent ${value.name}` }],
    presentationMeta: (_args, value) => ({ kind: value.kind, name: value.name }),
  },
  async execute(args, exec) { /* … */ },
}
```

> `host: 'independent'` 的依据：`ToolHostMode` 注释说明 —— 工具的效果不依赖某台机器
> （委派发生在本地）就该用它，`'explicit'` 和 `'independent'` 的调用永不指定执行主机，
> 因此在任何 host 选择下都能运行。`contracts.ts:110-122`、`:190`。

### 2.3 ❌ E2：`agentOptions: { model }` 缺少 `provider` 会失败

设计稿 §5.3 写：

```ts
...(card.model === null ? {} : { agentOptions: { model: card.model } })
```

`resolveChildAgentOptions`（`child-agent.ts:91-112`）的合并顺序是：

```ts
const resolved = {
  ...parent.provider,   // ← 父级的 provider 先落位
  ...parent.model,
  ...parent.reasoningEffort,
  ...parent.maxTokens,
  ...requested,         // ← 请求只覆盖了 model，provider 仍是父级的
  subagentDepth: childDepth,
}
```

随后 `SubagentManager.validateModelSelection()` 会调用
`llm.resolveCallConfig(selection)`（`manager.ts:727-738`）。**路由必须由该 provider 真实提供**。
本例中父级 provider 是 `workbuddy`；若卡片写 `model: deepseek-v4-pro`，而 workbuddy
目录里恰好有同名模型，那就侥幸通过；写了一个它没有的模型就当场抛 `LlmError`，
委派失败。

**修正**：frontmatter 的模型字段必须是 **`provider/model` 组合**。

```markdown
---
name: reviewer
description: 审查改动、指出风险与遗漏。
model: workbuddy/deepseek-v4-pro      # ← provider/model，两者都可选但要么都写要么都不写
---
```

解析规则：

| 写法 | 结果 |
| --- | --- |
| 省略 | 完全继承父级（provider + model + effort） |
| `provider/model` | `agentOptions: { provider, model }`，effort 由新模型默认 |
| 只写 `model` | **发现阶段记 warning 并忽略整条模型覆盖**——不做「赌父级 provider 有它」这种碰运气行为 |
| 只写 `/model` | 同上忽略 |

> 另：`provider` 与 `model` 必须成对，这一点在 `dsh-tool-subagent` 里也是硬约束
> （`modelSelection` 的 `provider`/`model` 成对校验）。

### 2.4 ⚠️ E3（已推翻）：目录条目注册为 `context`，**不是** `section`

> **本节结论已被后续修正推翻。** 最初的决定是 `section()`（理由是省 token、
> 缓存前缀内稳定），但那是**错的定位**：一个管理用户自建角色的插件，没有理由去改
> 官方 system prompt。现在的决定是 `systemPrompt.context()`，宿主把它包进
> `<system-reminder>` 并作为 user 角色快照写进会话历史。

两条通道的差别（实测，DSH 0.3.0-rc.5）：

| | `section()` | `context()` |
| --- | --- | --- |
| 位置 | **官方 system prompt 的一部分** | 会话历史里的 user-role 快照 |
| 外框 | 无，文本就是指令 | 宿主包 `<system-reminder>…</system-reminder>` |
| 内容变化时 | 使从该 order 起的缓存失效（一次性重算） | 追加一份新快照，旧的不消失（永久增长） |
| 模型如何理解 | 这是必须遵守的指令 | 这是注入的上下文，不是用户说的话 |
| 适合 | 第一方工具说明、persona | 会随会话变化的运行事实（如委派深度提示） |

`context()` 的代价是真实的：目录文本每变一次，就往历史里追加一份快照且不会回收。
会触发新快照的原因只有几类：用户编辑/启停卡片、首次缓存扫描完成、切换工作区、开关
agents 模块、插件重载。模型路由和 locale **不会**触发，因为它们不参与目录文本
（§2.4 硬约束）。**用「不污染官方 system prompt」换这一点代价，是值得的。**

**决定：用 `context()`，order 取 `getContextOrder('SUBAGENT_DELEGATION') + 2`（122），
`required: true`。**

```ts
const base = runtimeContext.getContextOrder('SUBAGENT_DELEGATION')
if (!Number.isFinite(base)) return () => undefined   // 未知 order：warn 并跳过，不抛错
runtimeContext.context({
  name: 'plugin-manager:agent-catalog',
  order: base + 2,
  interpolate: false,
  required: true,
  text: (context) => {
    const agent = context?.agent
    // 深度门控：不能再委派的 Agent 不需要这份目录。
    const depth = agent?.session.header.delegationDepth ?? 0
    if (deps.maxDepth !== undefined && depth >= deps.maxDepth) return ''
    const cwd = agent === undefined || deps.workingDirectory === undefined
      ? deps.fallbackWorkspace()
      : deps.workingDirectory.get(agent.session)
    return renderCatalog(deps.catalog.cachedFor(cwd), {
      maxChars: deps.maxChars,
    })
  },
})
```

`renderCatalog` 是**纯函数**（`(cards, opts) => string`），`text` 只负责把
「同步缓存 + 上下文」翻译成它的入参。这样测试可以完全绕开 DSH 运行时。

六点说明：

1. **外框不归本插件**。`<system-reminder>` 的开场白、覆盖措辞与清空文案由
   `dsh-agent-loop/src/runtime-context.ts` 拥有；本插件只贡献正文，**绝不自己拼外框**，
   否则会出现两层外框。测试里有一条断言钉住「渲染文本里没有 `system-reminder`」。
2. **`interpolate: false` 必须显式写**。默认 `true` 会把卡片描述里的 `{{name}}`
   当成提示词变量，未知变量会让整次组装失败。
3. **order 走宿主 + 2**。`SUBAGENT_DELEGATION = 120` 是官方委派指引的位置，官方
   `subagent:identity` / `tool:subagent:depth` 也在 120；同值按插入顺序排，会随插件
   加载顺序变动。同时官方 `timeline:maintenance` 硬编码占用 121，`+ 1` 会与它同值；
   `+ 2`（122）让目录稳定排在官方上下文之后，且仍远小于下一个官方位 200。
4. **不要依赖当前模型路由**。早期按 `currentRoute` 隐藏「推荐模型」，导致切换模型就
   改写目录文本、再追加快照；现在始终输出推荐模型，目录文本只取决于卡片。
5. **`required: true`**。目录是使用 `delegate_agent` 的操作前提；若作为可选上下文，
   preset 调用 `suppressRuntimeContext()` 时会连同目录一起消失，而工具仍在。
6. **排序用码元比较**，不用 `localeCompare`：后者受运行环境 locale/ICU 影响，跨机器
   会改变顺序并多追加快照。

**必须遵守的硬约束**（否则历史里会堆满重复快照）：

1. `text` 必须是同步纯函数，**不得 `await`**。
2. 输出必须**确定性有序**（按 `name` 排序），不得含时间戳、随机值、绝对路径以外的易变字段。
3. 同一会话两次组装必须逐字节相同，除非磁盘上的卡片真的变了。

> 备选方案已用尽：**不要**再退回 `section()`。若确需更强的控制，正确做法是改用
> `ctx.tools` 侧的 schema（工具描述），而不是往 system prompt 里写。

### 2.5 ⚠️ E4：`workingDirectory.get()` 是同步的 —— R1 已解除

设计稿 R1 把「`AssembleContext` 里 cwd 的取法」列为未验证项。已确认：

```ts
// dsh-working-directory/src/index.ts:163-165
get(session: Session): string {
  return this.workingDirectoryProjectionHandle.stateOf(session) ?? this.defaultDirectory
}
```

同步、无 I/O。所以：

```ts
const cwd = context?.agent !== undefined
  ? workingDirectory?.get(context.agent.session)
  : undefined
```

**但 R7 仍然成立**：卡片要从磁盘读，读是异步的。`text` 不能 await。所以：

- `text` 只读 `catalog.cachedFor(cwd)`；
- 缓存未命中 → 返回空串，并**同步触发**一次后台刷新（`void catalog.refresh(cwd)`）；
- `/agents` 请求与 `agent-save` 成功后都会显式 `invalidate`。

### 2.6 ⚠️ E5：团队编排需要 `maxDepth ≥ 2`，而默认是 1

`resolveChildDepth`（`child-agent.ts:49-58`）计算 `父深度 + 1`；根深度为 0，
所以**根的直接子级深度是 1**。而 Host 设置 `subagent.maxDepth` 默认 `1`
（`dsh-tool-subagent/README.zh.md`）。

后果：**子智能体自己再调 `delegate_agent` 会被 `DEPTH_EXCEEDED` 拒**。

所以「团队」若设计为「编排者再唤起成员」，必须满足 `maxDepth ≥ 2`。处理方式见 §6.3。

### 2.7 ❌ E6：现有 `parseFrontmatter()` **解析不了 YAML 列表**——`mcpServers:` 会变成空串

这条是我读本仓库 `src/host/frontmatter/parse.ts` 时发现的，设计稿没提。

`parseYamlBlock()` 处理「键的值为空」时的逻辑是：向下收集**缩进的 `key: value` 行**作为
`NestedBlock`；收集不到就赋 `''`（`parse.ts:76-96`）。而 YAML 序列行形如 `- codegraph`，
**没有冒号**，`splitKeyValue()` 返回 `undefined`，被跳过 → `children.length === 0` →
`data['mcpServers'] = ''`。

**后果**：设计稿 §3.3 里写的

```markdown
mcpServers:
  - codegraph
```

解析结果是 `''`，**列表被静默丢光**，且不报错。`members` 用列表写法时同理。

**修正（本期）**：卡片格式**只支持逗号分隔单行**，并在 `parse-card.ts` 里做三路归一化：

```ts
/** 把 `a, b` / NestedBlock / 其它三种形态归一化成字符串数组。 */
function stringList(value: unknown): readonly string[] {
  if (typeof value === 'string') {
    return value.split(',').map(item => item.trim()).filter(item => item !== '')
  }
  if (isNestedBlock(value)) {
    // `block:` 下写 `- key: value` 形态时，解析器把 `- key` 当键、`value` 当值。
    return value._block.map(([key]) => key.trim()).filter(key => key !== '')
  }
  return []
}
```

并在发现阶段对「`mcpServers` / `tools` / `members` 出现了但归一化为空」的卡片记一条
warning，提示改成逗号分隔——**不要静默**。

**修正（可选，下一期）**：给 `parse.ts` 增加 `- item` 序列分支。这会同时影响技能解析，
需要单独回归，本模块不动它。

### 2.8 修正汇总表

这套事实核对的完整清单（含六个修正点的证据与结论）：

| 编号 | 设计稿 | 修正为 | 严重度 |
| --- | --- | --- | --- |
| E1 | `defineTool` 无 `output` | 补 `output.schema` + `output.render` | **阻断** |
| E2 | `agentOptions: { model }` | `agentOptions: { provider, model }`，成对；裸 model 记 warning 忽略 | **阻断**（静默失败或抛错） |
| E3 | `systemPrompt.context()` | ~~`section()`~~ → **维持 `context()`**（§2.4 已推翻；外框归宿主） | 中（token 永久增长，换来不改官方 system prompt） |
| E4 | R1 未验证 cwd | 已验证可用，R1 关闭 | 低（降低风险） |
| E5 | 团队未展开 | 明确 `maxDepth ≥ 2` 的三种处置 | 中（功能不可用） |
| E6 | `mcpServers:` 用 YAML 列表写法 | 本期只支持逗号分隔；`parse.ts` 不动 | 中（**静默丢数据**） |

---

## 3. 数据模型

新增到 `src/shared/types.ts`。**`AgentCard` 不得含 `body`**。

### 3.1 来源与优先级

```ts
/** 智能体卡片来源。`AGENT_SOURCE_RANK` 决定重名优先级。 */
export type AgentSource =
  | 'workspace-dsh'
  | 'workspace-agents'
  | 'workspace-claude'
  | 'custom'
  | 'global-dsh'
  | 'global-agents'
  | 'global-claude'

export const AGENT_SOURCE_RANK: Readonly<Record<AgentSource, number>> = {
  'workspace-dsh': 100,
  'workspace-agents': 200,
  'workspace-claude': 220,
  custom: 300,
  'global-dsh': 400,
  'global-agents': 500,
  'global-claude': 520,
}

export type AgentCategory = 'workspace' | 'global'

export const AGENT_SOURCE_CATEGORY: Readonly<Record<AgentSource, AgentCategory>> = {
  'workspace-dsh': 'workspace',
  'workspace-agents': 'workspace',
  'workspace-claude': 'workspace',
  custom: 'global',
  'global-dsh': 'global',
  'global-agents': 'global',
  'global-claude': 'global',
}
```

> 与技能的 `SOURCE_RANK` 保持同一套数值节奏（100 / 200 / 300 / 400 / 500），
> 便于维护者建立「同一象限」的直觉。`.claude` 排在同层的 `.agents` 之后：
> 用户自己的 DSH 约定优先于兼容层。

### 3.2 卡片

```ts
/** 一张智能体卡片的元数据。不含 `body`——列表接口绝不返回正文。 */
export interface AgentCard {
  readonly name: string
  /** 何时该用这个角色。主模型唯一能看到的文字，必须写清楚。 */
  readonly description: string
  /** 补充场景，拼在 description 之后进入目录。 */
  readonly whenToUse: string | null
  /** 推荐模型路由；`null` 表示跟随父级。 */
  readonly model: AgentModelRoute | null
  /**
   * frontmatter 的 `tools:`。**仅作推荐展示，不会被强制执行。**
   */
  readonly tools: readonly string[]
  /** frontmatter 的 `disallowedTools:`。只解析、只展示、标「未生效」。 */
  readonly disallowedTools: readonly string[]
  /** 推荐关联的 MCP Server 名。仅展示。 */
  readonly mcpServers: readonly string[]
  /** 团队卡片才有：成员名列表（只存名字，不存成员正文）。 */
  readonly members: readonly string[]
  /** frontmatter `disabled: true`：仍列出，但不进目录、不可委派。 */
  readonly disabled: boolean

  readonly path: string
  readonly dir: string | null
  readonly source: AgentSource
  readonly category: AgentCategory
  readonly rank: number
  readonly workspaceRoot: string | null
  /** 重名时赢得本名字的来源；本行胜出时为 `null`。 */
  readonly shadowedBy: string | null
  /** 正文可重写（工作区 / 全局的普通文件）。 */
  readonly bodyWritable: boolean
  /** 正文字节数，用于面板的 token 预估。 */
  readonly bodyBytes: number
  /** 是否团队卡片。 */
  readonly team: boolean
}

/** 已解析并可用的模型路由。provider 与 model 必须同时存在。 */
export interface AgentModelRoute {
  readonly provider: string
  readonly model: string
}

/** 一张卡片的完整内容，供预览与编辑。`GET /agent` 专用。 */
export interface AgentDetail extends AgentCard {
  readonly body: string
}

/** `GET /agents` 响应。 */
export interface AgentsPayload {
  readonly workspace: string
  readonly cards: readonly AgentCard[]
  readonly warnings: readonly string[]
  /** 同名但被遮蔽的卡片数，面板显示「另有 N 个被覆盖」。 */
  readonly shadowedCount: number
  /** 委派是否可用（`subagents` 服务是否挂载）。false 时前端禁用「试跑」。 */
  readonly delegationReady: boolean
}
```

### 3.3 文件格式

```markdown
---
name: reviewer
description: 审查改动、指出风险与遗漏。当用户要求 code review 或改动影响面大时使用。
whenToUse: 合并前自检、重构后回归
model: workbuddy/deepseek-v4-pro
tools: Read, Grep, Bash
disallowedTools: Write
mcpServers: codegraph
---

你是一名严格的代码审查者。
```

> `mcpServers: codegraph` 用**逗号分隔单行**，不是 YAML 列表——原因见 §2.7：
> 现有解析器会静默丢掉 `- item` 形态。多值时写 `mcpServers: codegraph, memory`。

团队卡片用同一格式，多一个 `members`：

```markdown
---
name: refactor-squad
description: 重构一个模块时的三人小组：审查、实现、验证。
team: true
members: reviewer, implementer, tester
---

你是这次重构的编排者。先让 reviewer 读现状，再按它的结论分派……
```

**字段表**

| 字段 | 必填 | 类型 | 说明 |
| --- | --- | --- | --- |
| `name` | ✅ | kebab-case | 复用 `isSkillName()` 的语法 |
| `description` | ✅ | string | 空则跳过 + warning |
| `whenToUse` | | string | 拼在 description 后 |
| `model` | | `provider/model` | 见 §2.3；裸 model 记 warning 忽略 |
| `tools` | | 逗号分隔 | 仅展示（列表写法会被忽略，见 §2.7） |
| `disallowedTools` | | 逗号分隔 | 仅展示，标「未生效」 |
| `mcpServers` | | 逗号分隔 | 仅展示（同上） |
| `team` | | boolean | `true` 时按团队处理 |
| `members` | | 逗号分隔 | 仅 `team: true` 有效；成员为其他卡片名 |
| `disabled` | | boolean | `true` 时不进目录、不可委派，但仍列出 |

**正文不得为空**：空正文（trim 后）→ 跳过 + warning。团队卡片正文为空同理。

**解析注意**：现有 `parseFrontmatter()` 只支持一层嵌套 block 与标量
（`src/host/frontmatter/parse.ts`），**不支持 `- item` 序列**（§2.7）。
所以 `tools` / `disallowedTools` / `mcpServers` / `members` 一律按**逗号分隔单行**读，
由 `agents/parse-card.ts` 的 `stringList()` 归一化。**不要为此改写 `parse.ts`**。

---

## 4. 目录发现

### 4.1 扫描形态

| 形态 | 示例 |
| --- | --- |
| 单文件 | `<root>/reviewer.md` |
| 目录包 | `<root>/reviewer/AGENT.md` |

**不递归**，与 `dsh-skill-filesystem` 一致。`.claude/agents` 原生是单文件，兼容。

### 4.2 新增文件

```
src/host/agents/
  index.ts        re-export
  roots.ts        根目录表
  parse-card.ts   frontmatter 归一化（含 tools 切分、model 解析、团队字段）
  scan.ts         单根扫描
  merge.ts        跨根合并与遮蔽
  catalog.ts      组装 + 缓存（同步 cachedFor / 异步 refresh）
  prompt.ts       目录条目（runtime context）
  tool.ts         delegate_agent
  writer.ts       原子写 / 复制 / 删除到 .trash
```

### 4.3 `roots.ts`

与 `src/host/scan/roots.ts` 同构（**不共享代码，只共享写法**）：

```ts
export interface AgentRootSpec {
  readonly source: AgentSource
  readonly category: AgentCategory
  readonly rank: number
  readonly root: string
  readonly workspaceRoot: string | null
}

export function resolveAgentRoots(input: {
  dshHome: string | null
  agentsHome: string | null
  customAgentDirs: readonly string[]
  workspaceRoot: string | null
}): AgentRootSpec[]
```

根表：

| source | 路径 |
| --- | --- |
| `workspace-dsh` | `<ws>/.dsh/agents` |
| `workspace-agents` | `<ws>/.agents/agents` |
| `workspace-claude` | `<ws>/.claude/agents` |
| `custom` | Config `customAgentDirs` |
| `global-dsh` | `<dshHome>/agents` |
| `global-agents` | `<agentsHome>/agents` |
| `global-claude` | `~/.claude/agents` |

排序：`rank` 升序，同 rank 按 `root` 字典序。相同 `(source, root)` 去重。

> `global-claude` 的 `~` 取值：优先 `$CLAUDE_CONFIG_DIR`，否则 `path.join(homedir(), '.claude')`。
> 与 `agentsHome`（`$DSH_AGENTS_HOME`）同风格，便于测试注入。

### 4.4 `scan.ts`

```ts
export async function scanAgentRoot(spec: AgentRootSpec): Promise<{
  cards: AgentCard[]
  warnings: string[]
}>
```

要点：

- `readdir` 得到 `withFileTypes`；接受 `*.md` 文件与包含 `AGENT.md` 的目录。
- 并发上限 24（对齐 `scan-root.ts`）。
- 一次 `readFile('utf8')` 同时拿 frontmatter 与正文；不额外 `stat`。
- 符号链接直接接受（不 `realpath`），在卡片上不额外标记。
- `bodyBytes = Buffer.byteLength(body, 'utf8')`。
- `bodyWritable`：`workspace-*` 与 `global-*` 为 `true`；`*-claude` 与 `custom`（若指向外部工具目录）为 `false`。
- 名称不合法 / 必填缺失 / 正文为空 → 跳过 + warning（warning 带相对路径）。

### 4.5 `merge.ts`

```ts
export function mergeAgentCards(rows: readonly AgentCard[]): {
  cards: AgentCard[]
  shadowedCount: number
}
```

1. 按 `rank` 升序，同 rank 按 `root` 字典序。
2. 同名第一个胜出，其余 `shadowedBy = 胜出者 source`，**仍保留在数组里**（让「被覆盖」可见）。
3. `shadowedCount` 只数真正被遮蔽的行。
4. **团队成员解析**：`members` 里出现未定义的名字 → 记 warning，但不失败（成员可能来自另一工作区）。

### 4.6 `catalog.ts` —— 同步读、异步刷新

```ts
export interface AgentCatalog {
  /** 同步读快照；未命中返回空数组，并触发一次后台刷新。给 `context.text` 用。 */
  cachedFor(workspaceRoot: string): readonly AgentCard[]
  /** 异步读；`/agents` 与工具 `execute` 用。内部有 in-flight 去重。 */
  cardsFor(workspaceRoot: string): Promise<readonly AgentCard[]>
  /** 显式失效并重新扫描。写操作与 `/agents` 刷新时调用。 */
  invalidate(workspaceRoot?: string): void
}
```

实现约束：

- 每个 `workspaceRoot` 一个 `Map<string, CacheEntry>`；`CacheEntry = { cards, warnings, at, inFlight? }`。
- `invalidate(workspaceRoot)` 只丢弃该工作区的缓存；不带参数（或传 null）才清空全部——改到全局卡片时用后者，否则其它工作区会一直看到旧列表。
- `cachedFor` **绝不 await**；未命中时 `void this.refresh(root)` 后返回 `[]`。
- 缓存无 TTL（用户改文件靠 `/agents` 请求与写操作后 `invalidate`）。这与技能的
  「显式刷新」策略一致，避免后台定时器。
- **`invalidate()` 必须同时 `ctx.emit('skills/change')`?** → **不**。技能那边需要它是因为
  技能注册表有独立缓存；智能体目录只服务本插件，不广播。

---

## 5. Host 侧接线

### 5.1 依赖获取

**`export const inject` 保持不变**（`['webServer','skills','sessions','workspaceRegistry']`），
避免在没有 subagents 的组合里整个插件不激活。

三个新服务分两种获取方式：

- **目录条目**所需（`systemPrompt`、`workingDirectory`）→ 立即可选获取；
- **委派工具**所需（`tools`、`subagents`）→ 用 `ctx.inject` 等它们就绪。

```ts
// 立即需要的（目录条目）：可选同步获取，只用它的 context API
const systemPrompt = optionalService<SystemPromptService>(ctx, 'systemPrompt',
  s => typeof s.context === 'function' && typeof s.getContextOrder === 'function')
const workingDirectory = optionalService<WorkingDirectoryService>(ctx, 'workingDirectory',
  s => typeof s.get === 'function')

// 需要等就绪的（工具注册）：用 ctx.inject 等它出现
ctx.inject?.(['tools', 'subagents'], (child) => { /* 注册 delegate_agent，见 5.5 */ })
```

`optionalService` 的形态（追加到 `src/host/cordis.ts`）：

```ts
export function optionalService<T>(
  ctx: HostContext,
  key: string,
  isShape: (value: T) => boolean,
): T | undefined {
  try {
    const value = ctx.get(key, false)
    if (value !== undefined && value !== null && isShape(value as T)) return value as T
  } catch {
    // 服务在查找期间被卸载：当作没有。
  }
  return undefined
}
```

Cordis 的 `inject` 是 **`ctx.plugin({ inject, apply })` 的简写**，不是「订阅服务出现」的钩子：

```ts
// cordis/src/registry.ts:176
inject(deps: Inject, callback: Plugin.Function<void>): Fiber & PromiseLike<Fiber>
```

`on?` 已在 `HostContext` 上；再补一个 `inject?`：

```ts
inject?(deps: readonly string[], apply: (ctx: HostContext) => void): unknown
```

回调里**不要** `return` disposer 指望它被调用；用 `child.effect(...)`（本仓库既有的写法）：

```ts
ctx.inject?.(['tools', 'subagents'], (child) => {
  const subagents = getSubagents(child)
  const tools = optionalService<ToolsService>(child, 'tools', s => typeof s.register === 'function')
  if (subagents === undefined || tools === undefined) return
  child.effect(() => tools.register(createDelegateTool({ /* … */ })), 'skill-manager: delegate tool')
})
```

> 为什么工具用 `ctx.inject` 而不用 `optionalService`：`subagents` 在 Host 平面由
> `dsh-base` 的 `subagent` 行提供，可能晚于本插件激活。一次性 `get` 会漏掉它，
> 插件就永远没有工具。`inject` 会等。

### 5.2 目录条目 `prompt.ts`

**G2 的执行点**：主模型能看见的全部内容在这里生成。

```ts
export interface PromptDeps {
  readonly catalog: AgentCatalog
  readonly workingDirectory: WorkingDirectoryService | undefined
  readonly fallbackWorkspace: () => string
  readonly maxChars: number      // 默认 4000
  readonly maxDepth: number | undefined
}

export function registerAgentCatalogContext(
  systemPrompt: SystemPromptService,
  deps: PromptDeps,
): () => void
```

> 注意 `PromptDeps` 里**没有 `subagents`**：目录条目不需要它（深度门控只看
> `delegationDepth` 与 `maxDepth`）。少一个依赖，阶段 2 就能在 `subagents` 缺席的
> 组合里独立上线——这是把阶段 2 与阶段 3 解耦的关键。

渲染：

```markdown
可用的预置子智能体（用 `delegate_agent` 委派，`agent` 取下列名字）：

- `reviewer` — 审查改动、指出风险与遗漏。当用户要求 code review 或改动影响面大时使用。
- `tester` — 生成并运行测试。（推荐模型：workbuddy/deepseek-v4-pro）
- `refactor-squad` — 重构小组：审查、实现、验证。（团队，成员：reviewer、implementer、tester）
```

规则（每条都要落到代码里）：

1. 只输出 `name` + `description`（+ `whenToUse` 拼在同一行）。
2. `model` 有值就追加 `（推荐模型：provider/model）`；不与该 Agent 当前路由比较，
   避免切换模型触发新的运行时上下文快照。
3. `tools` / `disallowedTools` / `mcpServers` **不进目录**——给人看，不给模型看。
4. 团队行额外输出 `（团队，成员：a、b、c）`——这是**路由信息**（决定它能不能拆活），
   且只有名字，没有成员正文。
5. 超过 `maxChars` → 按条目整行截断，末尾追加 `（另有 N 个未列出）`。
6. **无卡片 → 返回 `''`**（Cordis 视为无贡献）。
7. **深度门控**：当前 agent 已达 `maxDepth` 时返回 `''`——它不能委派，目录只是噪音。
   判定见 §2.4 的 `text` 实现（`depth >= deps.maxDepth` 即返回空串）。
   > `delegationDepth` 在会话 header 上（`dsh-session/src/types.ts:139`），
   > 校验为非负 safe integer；根为 0 或缺省。

8. 输出按 `name` 升序，**确定性**（§2.4 硬约束）。

**`renderCatalog` 的签名与实现要点**：

```ts
export interface CatalogRenderOptions {
  readonly maxChars: number
}

/** 纯函数：卡片 → 目录段落文本。不读盘、不看时间、不依赖调用身份。 */
export function renderCatalog(
  cards: readonly AgentCard[],
  options: CatalogRenderOptions,
): string
```

排序与过滤都在这个函数里完成（`cards.filter(c => !c.disabled).sort(byName)`），
所以 `cachedFor` 返回什么顺序都不影响输出稳定性。

### 5.3 委派工具 `tool.ts`

**G3 的执行点**：正文只在这里进入子智能体。

```ts
export const TOOL_NAME = 'delegate_agent'

export interface DelegateDeps {
  readonly catalog: AgentCatalog
  /** 现读盘取正文；不进 `AgentCard`，也不进任何缓存。 */
  readonly bodyOf: (card: AgentCard) => Promise<string>
  readonly subagents: SubagentsService
  readonly workingDirectory: WorkingDirectoryService | undefined
  readonly fallbackWorkspace: () => string
  readonly providerName: string        // 默认 'spawn'
  readonly maxDepth?: number
}
```

`bodyOf` 的实现放在 `catalog.ts`（它持有 roots 表与 path）：

```ts
async function bodyOf(card: AgentCard): Promise<string> {
  const { readFile } = await import('node:fs/promises')
  return parseFrontmatter(await readFile(card.path, 'utf8')).body
}
```

> 重新解析整个文件，而不是「跳过 frontmatter 的字节偏移」：卡片正文本来就小，
> 而偏移算法在 CRLF / BOM / 无 frontmatter 三种情况下都容易错。正确优先。

`schema.parameters`：

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `agent` | string | ✅ | 卡片名。**不写 `enum`**（§5.4） |
| `task` | string | ✅ | 完整任务；子智能体看不到本会话 |
| `description` | string | | 3–5 词，用于界面 |

**没有 `name` 参数**。设计稿里让模型传子智能体短名会带来 `DUPLICATE_AGENT_NAME`
（名字在创建者的子级间必唯一），模型重复用同一个名字第二次就失败。改为：

```ts
// 先尝试用卡片名（便于 send_message 寻址）
// 撞名则以 DUPLICATE_AGENT_NAME 失败 —— 其次不带 name，自动得到 agent-N
```

即：`name: card.name` 尝试一次，捕获 `DUPLICATE_AGENT_NAME` 后去掉 `name` 重试一次。
两次都失败则抛原错误。这段逻辑要有单元测试。

`execute` 主体：

```ts
/** 当前调用所在的目录；取不到就用默认工作区。 */
function cwdOf(exec: ToolRunContext, deps: DelegateDeps): string {
  const agent = exec.agent
  if (agent !== undefined && deps.workingDirectory !== undefined) {
    try {
      return deps.workingDirectory.get(agent.session)
    } catch {
      // 目录服务在查找期间被卸载：退回默认工作区。
    }
  }
  return deps.fallbackWorkspace()
}

async execute(args, exec) {
  const parent = exec.agent
  if (parent === undefined) throw new Error('delegate_agent 需要一个调用的 Agent')

  const cwd = cwdOf(exec, deps)
  const cards = await deps.catalog.cardsFor(cwd)
  const card = cards.find(c => c.name === args.agent && !c.disabled)
  if (card === undefined) {
    const names = cards.filter(c => !c.disabled).map(c => c.name)
    throw new Error(`未知的智能体角色 "${args.agent}"。可用：${names.join(', ') || '（无）'}`)
  }

  const body = (await deps.bodyOf(card)).trim()
  if (body === '') throw new Error(`角色 "${card.name}" 的正文为空`)

  // 团队卡片能否再委派成员，取决于子级深度 + 1 是否仍在 cap 内。
  const childDepth = (parent.session.header.delegationDepth ?? 0) + 1
  const canDelegate = deps.maxDepth === undefined || childDepth < deps.maxDepth

  const prompt: ContentBlock[] = [
    { type: 'text', text: renderRoleGuidance(card, body, canDelegate) },
    { type: 'text', text: `# 任务\n\n${args.task}` },
  ]

  const base = {
    provider: deps.providerName,
    label: args.description ?? card.name,
    prompt,
    parent,
    signal: exec.signal,
    delivery: 'parent' as const,
    ...(card.model === null ? {} : { agentOptions: card.model }),   // ← { provider, model }
    ...(deps.maxDepth === undefined ? {} : { maxDepth: deps.maxDepth }),
  }

  let started
  try {
    started = await deps.subagents.startActivation({ ...base, name: card.name })
  } catch (error) {
    if (!isDuplicateName(error)) throw error
    started = await deps.subagents.startActivation(base)
  }

  return { kind: 'activation' as const, name: started.name }
}
```

> 返回值必须满足 `output.schema`（`kind` + `name`），不是自由形状。
> `started.name` 是**从根起的完整名字**（如 `reviewer`、`reviewer/checker`），
> 可直接用于后续 `send_message` 寻址。

`renderRoleGuidance`（**正文的唯一注入形态**）：

```ts
function renderRoleGuidance(card: AgentCard, body: string, canDelegate: boolean): string {
  const lines = [
    `你现在扮演子智能体角色「${card.name}」。`,
    '你拥有与主会话相同的工具集；按角色职责使用它们。',
    '你不能向用户直接提问——把需要澄清的点写进最终回答。',
  ]
  if (card.team) {
    lines.push(
      canDelegate
        ? `这是一个团队角色，成员：${card.members.join('、')}。你可以用 ${TOOL_NAME} 委派给成员完成分工。`
        : `这是一个团队角色，成员：${card.members.join('、')}。`
          + '但当前委派深度已到上限，无法再委派成员——请自己完成全部工作，并在结论里说明本应由谁承担。',
    )
  }
  lines.push(
    '',
    '---',
    card.description,
    '',
    body,
    '---',
    '',
    '以上是本角色的职责说明。下面是被分配的任务。',
    '',
    '结束时请用不超过 300 字给出：结论 / 关键证据 / 未完成项。',
    '父级只会看到这段文字，看不到你的工具输出和推理过程。',
  )
  return lines.join('\n')
}
```

> 三句固定前缀都有明确目的：
> ① 「工具集相同」→ 本方案不隔离工具面，不说清楚模型会自造限制；
> ② 「不能直接提问」→ 子智能体的 approval 被钉为 `never`，问也没人答；
> ③ 「结论/证据/未完成」→ 这是本方案唯一的摘要约束手段（运行时不让我们改通知格式）。

### 5.4 为什么 `agent` 不写 `enum`

`defineTool` 的 `parameters` 是**定义期静态对象**，而卡片随工作区变化。两条路：

| 方案 | 代价 |
| --- | --- |
| A. `agent` 只声明 `type: 'string'`，`execute` 里校验并列出可用名字 | 模型可能传错（一次往返纠正） |
| B. 按 cwd 动态重建工具定义 | 每次 cwd 变化都重注册 → 工具目录变动 → KV cache 失效 + 复杂度 |

**选 A**。名字清单已经在注入会话的目录条目里（§5.2），模型本来就看得到；
`schema.enum` 只会**重复**同一份信息并额外消耗 token，反而违背 token 原则。

### 5.5 集成到 `src/host/index.ts`

在 `apply()` 末尾追加，**不改动既有逻辑**：

```ts
// ------------------------------------------------------------ agents
const agentRoots = (workspaceRoot: string | null): AgentRootSpec[] =>
  resolveAgentRoots({
    dshHome,
    agentsHome,
    customAgentDirs: config.customAgentDirs ?? [],
    workspaceRoot,
  })

const agentCatalog = createAgentCatalog({ roots: agentRoots, warn })

const systemPrompt = optionalService<SystemPromptService>(ctx, 'systemPrompt',
  s => typeof s.context === 'function' && typeof s.getContextOrder === 'function')
const workingDirectory = optionalService<WorkingDirectoryService>(ctx, 'workingDirectory',
  s => typeof s.get === 'function')

if (systemPrompt !== undefined) {
  ctx.effect(
    () => registerAgentCatalogContext(systemPrompt, {
      catalog: agentCatalog,
      workingDirectory,
      fallbackWorkspace: defaultWorkspace,
      maxChars: config.agentsPromptMaxChars ?? 4000,
      // 深度上限只在 subagents 就位时可知；缺席时不做门控（目录照常显示）。
      maxDepth: getSubagents(ctx)?.resolveMaxDepth?.(config.delegateMaxDepth),
    }),
    'skill-manager: agent catalog',
  )
}

// 工具需要等 tools/subagents 就绪
ctx.inject?.(['tools', 'subagents'], (child) => {
  const subagents = getSubagents(child)
  const tools = optionalService<ToolsService>(child, 'tools', s => typeof s.register === 'function')
  if (subagents === undefined || tools === undefined) return
  child.effect(
    () => tools.register(createDelegateTool({ /* … */ })),
    'skill-manager: delegate tool',
  )
})
```

两条都失败时**不报错**：插件在没有 subagents 的组合里仍然是技能管理器
（`AgentsPayload.delegationReady = false`，前端据此禁用「试跑」）。

### 5.6 Config 扩展

```ts
export interface Config {
  readonly enabled?: boolean
  readonly dshHome?: string
  readonly agentsHome?: string
  readonly customSkillDirs?: readonly string[]
  /** 额外的智能体根目录，rank 300。 */
  readonly customAgentDirs?: readonly string[]
  /** 目录条目字符上限，默认 4000。 */
  readonly agentsPromptMaxChars?: number
  /** 委派使用的 subagent provider 名，默认 'spawn'。 */
  readonly subagentProvider?: string
  /** 子智能体递归深度上限；不写则由 Host 设置决定。 */
  readonly delegateMaxDepth?: number
}
```

---

## 6. 智能体团队

### 6.1 定位

DSH 的 `ctx.agentTeams` 只有「一个开关 + 一块任务板」，**没有成员对象**。本模块的
「团队」是自己的一层数据：**一张带 `members` 的卡片 + 一段编排正文**。

运行时展开方式：**注入团队正文，由编排者自行拆分**（对应你原 spec 的待确认项 1）。
理由：直接展开全部成员正文需要并发开 N 个上下文并合并结果，成本不可控；而「拆活」
本身需要推理。

### 6.2 成员可见性

编排者只拿到**成员名字**（在 `renderRoleGuidance` 的团队行里），正文通过
`delegate_agent` 各自注入。这满足原 spec 的「子智能体不应默认获得其他子智能体正文」。

### 6.3 `maxDepth` 的三种处置

因为子级深度 = 父+1，而默认上限是 1（§2.6）：

| 场景 | 处置 |
| --- | --- |
| 用户直接派团队（根 → 编排者） | 深度 1，**可用**；但编排者再派成员会被拒 |
| 需要编排者再派成员 | 必须把 Host 的 `subagent.maxDepth` 调到 ≥ 2，或在 Config 里设 `delegateMaxDepth: 2` |
| 都不能改时 | 团队退化为「单角色」：只注入团队正文，编排者自己把活干完，并在正文里说明「若无法分派则自行完成」 |

**实现要求**：`prompt.ts` 与 `tool.ts` 都要在团队卡片上检查可用深度。

- 目录条目里，团队行在 `effectiveMaxDepth < 2` 时追加 `（当前深度上限为 1，成员不会被自动展开）`；
- `tool.ts` 在 `card.team && canDelegateFromChild === false` 时**仍然启动**，
  但把 §6.3 第三行的说明追加进 `renderRoleGuidance`。

这样用户永远拿到一个能跑的东西，而不是一个 `DEPTH_EXCEEDED`。

---

## 7. 路由

沿用 `src/host/routes/index.ts` 风格，新增一组 handler。

```ts
// src/shared/constants.ts
export const ROUTES = {
  …,
  agents: `${API_PREFIX}/agents`,
  agentRead: `${API_PREFIX}/agent`,
  agentSave: `${API_PREFIX}/agent-save`,
  agentDelete: `${API_PREFIX}/agent-delete`,
  agentCopy: `${API_PREFIX}/agent-copy`,
  agentDetect: `${API_PREFIX}/agent-detect`,
} as const
```

| 路由 | 方法 | 请求 | 响应 |
| --- | --- | --- | --- |
| `/agents` | GET | `?workspace=` | `AgentsPayload` |
| `/agent` | GET | `?workspace=&name=` | `AgentDetail` |
| `/agent-save` | POST | `{ workspace, name, scope, description, whenToUse, model, team, members, body, existingPath? }` | `{ name, path, root }` |
| `/agent-delete` | POST | `{ workspace, name, scope }` | `{ trashed: string }` |
| `/agent-copy` | POST | `{ workspace, name, from }` | `{ card: AgentCard }` |
| `/agent-detect` | POST | `{ sourceType, … }` | `DetectPayload`（复用技能的形状） |

**复用原则**：`.trash`、原子写、路径规范化、`detect` 的三条通道全部复用
`src/host/install/*` 与 `src/host/archive/zip.ts`，**不新写一套文件操作**。

**写保护**：

- `bodyWritable === false` 的卡片禁用编辑，但允许「复制到我的目录」（`/agent-copy`）。
- 任何情况下**不回写** `.claude/`、`.codex/`、`.trae/`。
- `name` 校验复用 `isSkillName()`；保存前检查目标目录可写。
- 编辑已有卡片时客户端必须带上 `existingPath`：store 会核对它确实是当前目录里可写、未被遮蔽的那张卡，并写回原文件（`<name>/AGENT.md` 仍是目录包，不会变成扁平的 `<name>.md`）；新建卡片若目标位置已有同名扁平文件或目录包则拒绝，不会静默遮蔽。
- 编辑保存时 frontmatter 以原文件为基底：编辑器不管理的 `tools` / `disallowedTools` / `mcpServers` / `disabled` 与未知键原样保留，只有被清空的受管字段会被删除；写入复用 `writeDocumentAtomic`。
- 所有 `/agents`、`/agent*` 路由都经过 `isLoopbackRequest` 本机栅栏（跨站/代理返回 403），带请求体的方法还要求 JSON `Content-Type`。
- **信任模型**：`workspace` 参数接受任意绝对路径（与技能模块的 `asWorkspace` 一致），服务端会按该路径解析卡片并以它为目标写入 `.dsh/agents`；这条写路径只靠 loopback/同源栅栏保护，默认调用方是用户自己的本机 Shell，不限制为已注册工作区。
- **软链编辑语义**：保存走 `writeDocumentAtomic`（写临时文件再 rename），会替换掉卡片文件本身的软链，而不是写回链接指向的源文件；需要保留链接时请用「复制到我的目录」。
- **错误分类**：store 抛 `AgentStoreError`（`invalid` → 400、`not-found` → 404、`conflict` → 409、`read-only` → 403、`io` → 500），路由不再按错误文案猜测状态码。
- **扫描失败不缓存**：目录扫描失败时不会把空结果记为已加载，下一次 `cardsFor` 会重试；已加载的缓存仍只在写入、`/agents` 读取或显式失效时清除。

**写入后必须 `agentCatalog.invalidate(workspace)`**，否则下一次委派读到旧快照。

---

## 8. 前端

`TopTab` 已有 `'agents'` 占位值（`src/shared/types.ts:289`）。把它切成真实页。

### 8.1 新增文件

```
src/client/components/
  agent-card.tsx      单张卡片
  agent-group.tsx     按来源分组
  agent-dialog.tsx    预览 / 编辑
  agent-team-row.tsx  成员徽标
src/client/agents-pane.tsx   列表容器
```

### 8.2 交互

| 位置 | 行为 |
| --- | --- |
| 列表 | 按来源分组，与技能列表同构（工作区 / 全局） |
| 卡片 | `name`、`description`、推荐模型徽标、正文字节数、团队标记 |
| 被遮蔽 | 置灰 + 「被 `<来源>` 覆盖」 |
| 主按钮 | 「预览」→ 只读正文 |
| 次按钮 | 「编辑」（仅 `bodyWritable`）或「复制到我的目录」 |
| 团队卡片 | 展开成员名列表，标记未解析成员 |
| 顶部提示 | **「正文只在这个角色被委派时注入子智能体；主模型只看到描述。」** |
| `delegationReady === false` | 顶部黄条「当前组合没有 subagents 服务，无法委派」 |

### 8.3 必须显示的三条免责说明

进 `src/client/i18n.ts`：

1. **工具不隔离** — 「`tools` / `disallowedTools` 仅作记录，不会被强制执行；子智能体拥有父会话的全部工具。」
2. **不是系统提示词** — 「正文作为子智能体的首条指令注入，不是系统提示词。」
3. **MCP 不隔离** — 「`mcpServers` 仅作记录；子智能体使用当前全部 MCP Server。」

---

## 9. Token 账

| 位置 | 成本 | 说明 |
| --- | --- | --- |
| 目录条目（runtime context） | ≤ `agentsPromptMaxChars`（默认 4000 字符 ≈ 1000 token） | 常驻；文本不变时宿主不会追加新快照 |
| `delegate_agent` 调用 | `agent` + `task` | 一次 |
| `delegate_agent` 返回 | 一行 `started subagent <name>` | 一次 |
| **正文** | **0（主上下文）** | 只进子会话 |
| 子智能体结果 | 完成通知（≤ 300 字，由正文末段约束） | 每 activation 一次 |

对照：正文常驻方案的成本是 `Σ body`。本方案把它降到 0 —— 这就是核心收益。

**不做**（第一版）：按首条用户消息粗筛目录。先保证正确性。

---

## 10. 错误与失败矩阵

| 情形 | 表现 | 代码位置 |
| --- | --- | --- |
| `subagents` 未挂载 | 不注册工具；`delegationReady: false` | `index.ts` |
| `tools` 未挂载 | 同上 | `index.ts` |
| 模型写了不存在的 `agent` | 抛错并列出可用名字 | `tool.ts` |
| 卡片正文为空 | 抛错（发现阶段已被过滤，此处是兜底） | `tool.ts` |
| `model` 只写了 model 没有 provider | 发现阶段 warning + **忽略整条路由覆盖** | `parse-card.ts` |
| 模型路由不被 LLM 接受 | 保留 `LlmError`，工具结果报错 | manager 内置 |
| 子智能体名字重复 | 先重试不带 name，仍失败则抛 `DUPLICATE_AGENT_NAME` | `tool.ts` |
| 容量满（默认 8） | `ACTIVATION_LIMIT_REACHED`，明确报错不排队 | manager 内置 |
| 深度超限（团队） | 见 §6.3 的降级，不抛错 | `tool.ts` |
| 工作区不可用 | 目录条目退回 `fallbackWorkspace()`，面板标「按默认工作区显示」 | `prompt.ts` |
| 卡片被删除后仍有委派 | 无影响——正文已进子会话，运行时不依赖磁盘 | 设计保证 |

---

## 11. 开发任务分解

每阶段独立可交付、独立验收。**顺序不可调换**——E1/E2 未修正时阶段 3 一定失败。

### 阶段 0：契约冒烟（0.5 天）· **先做**

- 手写 `~/.dsh/agents/reviewer.md`。
- 写一个最小 `tool.ts`（只有 `describe` 能力：打印卡片名与 `bodyBytes`），挂到
  `ctx.inject(['tools'], …)`，确认工具出现在 `cordis_inspect` 的 `Tool.listTools`。

**验收**

- [ ] 工具出现在本会话工具表
- [ ] `output.render` 返回的文本在工具结果里可见
- [ ] 在会话日志里能找到目录条目：一条 `user/message`，`source.kind: 'runtime-context'`，
      文本被 `<system-reminder>` 包住；**系统提示本身不含本插件任何文本**

> 阶段 0 的唯一目的：在写 6 个文件之前，证明 **E1 的 `output` 必填** 与
> **E3 的 `context` 生效**这两点。半天买断后续两天的返工。

### 阶段 1：只读发现（1 天）

- `shared/types.ts` 加 §3 的类型
- `agents/{roots,parse-card,scan,merge,catalog}.ts`
- `GET /agents` / `GET /agent`
- 面板 `agents` tab 出列表（只读）

**验收**

- [ ] 七类根目录中的卡片都能列出（至少验证 `.claude` / `.dsh` / `.agents` 三处）
- [ ] 同名两处：工作区胜出，另一个置灰并标出来源
- [ ] `disallowedTools` 有值 → 带「未生效」
- [ ] `model` 写成裸 model → 出现 warning，且卡片 `model` 为 `null`
- [ ] **列表响应体里 grep 不到任何正文片段**

### 阶段 2：目录条目（0.5 天）

- `agents/prompt.ts` + 接 `index.ts`

**验收**

- [ ] 会话里问「你能用哪些预置智能体」，模型报出名字与描述
- [ ] 模型报不出任何正文片段
- [ ] 无卡片时 prompt 无多余内容
- [ ] 同一会话连续两次请求，目录文本**逐字节相同**（不会多出第二份快照）
- [ ] 达到 `maxDepth` 的会话看不到目录

### 阶段 3：委派工具（1 天）

- `agents/tool.ts` + 接 `index.ts`

**验收**

- [ ] `delegate_agent(agent='reviewer', task='…')` 成功
- [ ] **子会话首条消息含完整正文**
- [ ] 工具返回值只有 `{ name, status }`，**不含正文**
- [ ] 未知 `agent` 名 → 错误列出可用名字
- [ ] `model: provider/model` 有值 → 子智能体用该路由；无值 → 跟随父
- [ ] 同名委派两次 → 第二次自动降级为 `agent-N` 而不是报错

### 阶段 4：团队（0.5 天）

- `parse-card.ts` 的 `team` / `members`
- §6.3 的降级逻辑

**验收**

- [ ] 团队卡片出现在目录，带成员列表
- [ ] `maxDepth = 1` 时派团队：启动成功，正文含「成员不会被自动展开」说明
- [ ] `maxDepth = 2` 时：编排者能成功再派成员
- [ ] 成员名未解析 → 面板标记，但不阻断委派

### 阶段 5：写入与导入（1 天）

- `agent-save` / `agent-delete` / `agent-copy` / `agent-detect`
- 编辑对话框

**验收**

- [ ] 新建卡片立即出现在列表，**下一次委派可用**（无缓存陈旧）
- [ ] 删除进 `.trash`，可从磁盘恢复
- [ ] `.claude/agents` 卡片不可编辑，但能复制
- [ ] 导入后源目录**逐字节不变**

---

## 12. 测试策略

仓库现有 `npm run test` 跑 `tests/unit.test.mjs` + `tests/render.test.mjs`（`dist-test/`）。
新增测试要能在**没有 DSH 运行时**的情况下跑，所以：

| 层 | 测法 |
| --- | --- |
| `parse-card.ts` | 纯函数，直接单测。必测：逗号分隔 `tools`、`NestedBlock` 形态 `mcpServers`、裸 `model` 产生 warning、空正文跳过 |
| `merge.ts` | 纯函数。必测：rank 遮蔽、`shadowedCount`、成员未解析告警 |
| `roots.ts` | 纯函数。必测：去重、排序确定性 |
| `catalog.ts` | 注入假 `roots`，验证 `cachedFor` 未命中返回 `[]` 且触发刷新 |
| `prompt.ts` | 把 `context` 的 `text` 归一化为可测函数：`renderCatalog(cards, opts)`，直接断言字符串。**必测**：正文不出现、超限截断、深度门控、确定性排序；注册层断言「注册的是 `context` 而不是 `section`」「`interpolate: false`」「渲染文本不含 `system-reminder`」 |
| `tool.ts` | 用假 `subagents.startActivation` 记录参数，断言 `prompt[0].text` 含正文、`agentOptions` 形状、撞名重试 |
| 路由 | 现有路由测试模式（见 `routes/index.ts` 的 handler 形态），只测纯分支 |
| 写入 | `writer.ts` 的 `serializeAgentCard()` 复用现有 `serializeFrontmatter()`，测「round-trip 不丢未知键」 |

**测试设施提醒**：本仓库现在零测试依赖，`tests/*.test.mjs` 跑在 `node --test` 上。
上表里需要「假 DSH 服务」的两项（`catalog`、`tool`）用**普通对象字面量**即可，
不要引入 sinon / vitest：

```js
const fakeSubagents = {
  calls: [],
  async startActivation(spec) {
    this.calls.push(spec)
    return { childId: 'c1', name: spec.name ?? 'agent-1', result: Promise.resolve(), dispose: async () => {} }
  },
}
```

**禁用**：不要为测试引入新的 mock 框架；仓库现在零测试依赖。

---

## 13. 风险清单（更新自 `plan-agents.md` §10）

| # | 风险 | 状态 | 处置 |
| --- | --- | --- | --- |
| R1 | `AssembleContext` 的 cwd 取法未验证 | ✅ **已解除**（§2.5） | 用 `workingDirectory.get(session)` |
| R2 | 正文进的是用户消息，不是 system prompt | 保留 | UI 文案直说；正文用强措辞 |
| R3 | 子智能体继承父的全部工具面 | 保留 | 正文里明说「工具集相同」；`disallowedTools` 标「未生效」 |
| R4 | `parameters` 不能动态 `enum` | 保留 | 名字清单进目录条目，`execute` 里校验 |
| R5 | 卡片多时目录条目超限 | 保留 | `maxChars` 硬截断 + 「另有 N 个未列出」 |
| R6 | 列表路径读全文 | 已按设计规避 | `AgentCard` 不含 `body` |
| R7 | `context.text` 是同步的 | 保留 | `cachedFor` 同步读 + 后台刷新 |
| R8 | 卸载插件后已委派的子智能体 | 无影响 | 写进 README（本方案优于 preset 方案） |
| **R9** | **裸 `model` 导致 `resolveCallConfig` 抛错** | ✅ 已解决（§2.3） | 要求 `provider/model` |
| **R10** | **快照增长面**：目录文本一改，历史里就多一份不回收的 user-role 快照 | **新增** | 文本保持确定性（码元排序、不依赖模型路由/locale）；只有改卡片、首次扫描、切工作区、开关模块或重载会追加 |
| **R11** | **绕过 `/model-selection-settings`** | **新增，接受** | 本工具直接调 `startActivation`，不受 UI 白名单限制；文档明示 |
| **R12** | **两处缓存不同步**：`catalog` 与磁盘 | **新增** | 写路由后 `invalidate`；`/agents` 与 `agentRead` 前 `invalidate` |
| **R13** | **团队成员的正文永不注入编排者** | 设计保证 | 只传名字，正文各自由 `delegate_agent` 注入 |

> R10 值得展开：运行时上下文是**只增不减**的。若目录文本每轮都抖（例如把时间戳或
> 未排序的数组拼进去），每轮都会往历史里追加一份新快照，token 永久上涨。所以 §2.4
> 的三条硬约束是硬性要求，不是建议。

---

## 14. 已实现状态与验收记录

### 14.1 交付清单

| 文件 | 职责 |
| --- | --- |
| `src/host/agents/parse-card.ts` | frontmatter → `AgentCard`；列表归一化、`provider/model` 成对校验、丢失列表检测 |
| `src/host/agents/roots.ts` | 七类根目录、rank 排序、`writableRootFor` 写入策略 |
| `src/host/agents/scan.ts` | 单根扫描，并发 24，不递归 |
| `src/host/agents/merge.ts` | 重名遮蔽、`shadowedCount`、成员解析告警、`routableCards` |
| `src/host/agents/catalog.ts` | 同步快照 + 异步刷新 + 进行中去重 + `bodyOf` |
| `src/host/agents/prompt.ts` | `renderCatalog` 纯函数 + `registerAgentCatalogContext` |
| `src/host/agents/tool.ts` | `delegate_agent` 定义与执行 |
| `src/host/agents/store.ts` | 写 / 删（移入 `.trash`）/ 复制 |
| `src/client/components/agent-card.tsx` | 单张卡片 |
| `src/client/components/agents-pane.tsx` | 分组列表 + 预览/编辑弹窗 + 三条免责说明 |

### 14.2 端到端验收（真实运行，非模拟）

在本机 Desktop 实例上依次确认：

| # | 检查 | 结果 |
| --- | --- | --- |
| 1 | 放置 `~/.dsh/agents/reviewer.md` 后 `GET /agents` 列出该卡片 | ✅ `source: global-dsh`，`bodyBytes: 381` |
| 2 | 列表响应**不含正文** | ✅ 响应里无正文片段 |
| 3 | 目录条目注入主会话 | ✅ 本会话上下文出现「可用子智能体（用 `delegate_agent`…）」，**只有描述与推荐场景**。当时是 `section`；现已改为 `context`（§2.4），需重新验收「系统提示里不再有本插件文本」 |
| 4 | `delegate_agent` 出现在工具表 | ✅ 停用/启用插件后 `delegationReady: true` |
| 5 | 调用 `delegate_agent(agent='reviewer', task=…)` | ✅ 返回 `started subagent reviewer`，**不含正文** |
| 6 | 子智能体确实收到了注入的正文 | ✅ 子智能体准确复述了正文里的 4 步工作流程、角色名、适用场景与「不能直接提问」约束 |

第 6 项是最关键的一条：子智能体在**没有读取任何文件**的前提下，说出了只有正文里才有的
内容，证明正文经首条 prompt 进入了它的独立会话。

### 14.3 实现期间发现并修正的两个缺陷

| # | 缺陷 | 表现 | 修正 |
| --- | --- | --- | --- |
| F1 | 用直通函数假扮 `defineTool` | `register` 静默拒绝，`delegationReady` 恒为 `false`，工具**完全不出现在工具表** | 直接构造合法 JSON Schema（§2.2），并加 `delegationNotes` 暴露注册失败原因 |
| F2 | 目录条目重复句号 | 描述以 `。` 结尾时渲染成 `。。` | `renderLine` 对每段先 `trimStop` 再 `。` 连接 |

### 14.4 运维要点

**插件改完要重载**：HMR 只监视 profile 与 patch 文件，**不监视插件 dist 产物**。
改 `dist/host/index.js` 后必须停用再启用插件行，否则运行的仍是旧模块——
F1 的排查之所以绕了远路，就是起初误以为是代码问题而非加载问题。

排查顺序建议：

1. `GET /api/dsh-plugin-manager/agents` 看 `delegationReady` 与 `delegationNotes`；
2. `cordis_inspect` 的 `Tool.listTools` 看 `delegate_agent` 是否在表里；
3. 若两者不符 → 十有八九是没重载。

---


### 14.5 与 MCP/技能预览合并后的整合（0.6.0）

agent 模块在合并后的基础上重新接线，**未改动 MCP 与技能模块的现有代码**：

| 边界 | 归 agent 模块的文件 | 复用的公共设施 |
| --- | --- | --- |
| 共享类型 | `shared/agent-types.ts`、`shared/agent-constants.ts` | 仅 `constants.ts` 的 `ROUTES` 追加 5 条路由 |
| Host | `host/agents/*`（含新增 `routes.ts`） | `cordis.ts` 追加可选服务读取；`index.ts` 追加一段接线 |
| Client | `components/agent-card.tsx`、`components/agents-pane.tsx` | `api.ts` 追加 5 个方法；`i18n.ts` 追加 44 键；`panel.tsx` 加 `agentContent` 渲染入口；`page.tsx` 传入 AgentsPane |
| 测试 | `tests/agent.test.mjs`（18 项） | `render.test.mjs` 追加 3 项；`unit.test.mjs` 的路由挂载测试加入 agent 路由表 |

**DSH rc.2 对齐**：升级指南从 rc.1 到 rc.2 只有一项 CUA 构建产物清理，不影响本插件；实测
`subagent` / `tools` / `systemPrompt` / `workingDirectory` 的接口面与 rc.1 一致。
插件声明 `engines.dsh: ^0.3.0-rc.2`，Node 要求 `^24.22.3 || >=26.13.1`，客户端依赖
升级到 React 19（`@types/react ~19.3`）。

**合并后需注意**：`startActivation` 的 `prompt` 仍是 `ContentBlock[]`；`ctx.tools.register`
仍收编译好的 `ToolDefinition`（JSON Schema，不是 DSL）；`systemPrompt.context` 的签名
未变。三项与 rc.1 时期的设计修正一致。

### 14.6 运维要点（合并后版）

- **加完两个分支后，agent 代码要重新对齐三处接线**：`src/shared/constants.ts` 的
  `ROUTES`、`src/host/index.ts` 的 routes 注册（`[...routes, ...mcpRoutes, ...agentRoutes]`）、
  `src/client/page.tsx` 的 `agentContent` 渲染入口。漏掉任意一处，路由表测试会失败或
  面板看不到智能体页。
- **改完要重载插件**：HMR 不监视插件 dist 产物；停用再启用该行。

---

## 15. 未决问题（需要产品决策，不阻塞交付）

| # | 问题 | 当前默认 | 备选 |
| --- | --- | --- | --- |
| Q1 | 目录条目用 `section` 还是 `context` | **已定：`context`（§2.4）**——不改官方 system prompt，外框归宿主 | 不再讨论；真要更强控制就从工具 schema 入手 |
| Q2 | 团队成员的正文是否要「预展开」 | 否，编排者自行拆（§6.1） | 若要，需并发 `startActivation` + 结果合并，成本高 |
| Q3 | 摘要长度 | 正文末段要求 ≤300 字，代码不截断 | 若要走 `delivery: 'caller'` 才能截断，但那会丢掉完成通知 |
| Q4 | 推荐模型是否自动切换 | **是**（用户已在 frontmatter 显式写明即视为意图） | 面板加「仅提示」开关 |
| Q5 | 是否尊重 Host 的模型白名单 | 否（R11） | 读 `/model-selection-settings` 再校验，多一层依赖 |

---

## 16. 一页摘要

- **机制**：`ctx.subagents.startActivation({ prompt: [角色引导+正文, 任务], agentOptions: {provider, model} })`
- **主模型看见**：`systemPrompt.context()` 里 ≤4000 字符的名字 + 描述 + 推荐场景（+ 团队成员名），
  由宿主包进 `<system-reminder>`；**官方 system prompt 一个字都不改**
- **主模型看不见**：正文、正文长度、正文内容
- **不碰**：preset、profile patch、工具白名单、MCP 隔离
- **代价**：子智能体继承父全部工具面；正文权威等级是用户消息
- **收益**：零 profile 写入、零前端 preset 配置、卸载无副作用
- **代码量**：8 个新 Host 文件 + 2 处接线 + 1 组路由 + 2 个前端组件
- **最贵的一步**：阶段 0 的契约冒烟——它把 E1/E3 两个阻断项提前暴露
- **最隐蔽的一步**：改完必须重载插件（§14.4），否则一切排查都建立在旧模块上
