# 智能体模块实施方案（免 Preset · 提示词注入）

> 状态：**设计定稿，待实施**。
>
> ⚠️ **实施请读 [`dev-agents.md`](./dev-agents.md)**：它是本文的落地版，并修正了本文
> 三处会导致实现失败的契约错误（`defineTool` 缺 `output`；`agentOptions` 缺 `provider`；
> 目录的注入通道）。注：第三条最初被改成 `section()`，后来**又改回 `context()`**
> （不改官方 system prompt，由宿主包 `<system-reminder>`），见 `dev-agents.md` §2.4。
> **本文保留为设计决策记录，数值与接口以 `dev-agents.md` 为准。**
>
> 依据：本机 DeepSeek Harness **0.3.0-rc.1（Desktop，profile `desktop`）** 的运行时
> `cordis_inspect`（`ctx.subagents` / `ctx.systemPrompt` / `ctx.tools` / `ctx.workingDirectory`）
> 与 `@deepseek-ai/dsh-tool-subagent`、`@deepseek-ai/dsh-subagent-spawn-in-process` 的源码。
> 目标读者：本仓库的维护者。

---

## 0. 一句话

**把预写好的智能体正文，通过一次工具调用塞进子智能体的初始上下文；主模型只看见描述。**

不新建 preset，不碰 profile patch，不做工具白名单，不做前端 preset 配置页。

---

## 1. 目标与非目标

### 目标

| # | 目标 | 验收方式 |
| --- | --- | --- |
| G1 | 从磁盘发现智能体卡片（frontmatter + 正文） | 面板能列出全部卡片及来源分组 |
| G2 | 主模型只看见 `name` + `description` | 目录条目里不出现正文任何片段 |
| G3 | 主模型能按名字委派，正文只进子智能体 | 子智能体首条消息含正文；工具返回值只有一个名字 |
| G4 | 每个角色可选指定推荐模型 | frontmatter `model:` 生效于子智能体 |
| G5 | 工作区级卡片与全局卡片分层、重名时工作区胜出 | 同名两个文件，只列工作区那个 |

### 非目标（明确不做，避免后续反复讨论）

| # | 不做 | 原因 |
| --- | --- | --- |
| N1 | 生成 / 修改 Agent Preset | 需要 profile 写入、代际锁定处理、卸载后会话拒恢复的修复，成本最高 |
| N2 | 按角色限制可用工具 | DSH 的 preset 只有「挂载即拥有」语义，没有排除语法 |
| N3 | 按角色隔离 MCP Server | 需要 preset 里挂 `dsh-mcp-client` 行 |
| N4 | 每角色独立的系统提示词 | 注入落在**初始用户消息**，权威等级低于 system prompt；这一点必须在 UI 文案上说清 |
| N5 | 与 `ctx.agentTeams` 任务板集成 | Team 的成员就是 subagent，注入对成员生效即已覆盖 |

---

## 2. 决策记录：为什么是「工具调用注入」而不是 Preset

### 2.1 官方 API 的原始形状

`ctx.subagents.startActivation()` 的 `prompt` 字段类型是 **`ContentBlock[]`**：

```ts
// @deepseek-ai/dsh-subagent/src/types.ts
export interface SubagentStartRequest {
  readonly cwd?: string
  readonly agentPreset?: string        // ← 可选
  readonly label?: string
  readonly prompt: ContentBlock[]      // ← 任意 block 数组
  readonly parent: Agent
  readonly signal: AbortSignal
  readonly agentOptions?: AgentOptions // ← 模型路线
  readonly outputSchema?: ObjectJsonSchema
  readonly maxDepth?: number
}
```

官方 `subagent` 工具只往里放了一个 text block：

```ts
// @deepseek-ai/dsh-tool-subagent/src/index.ts:343
prompt: [{ type: 'text', text: args.prompt }] as ContentBlock[],
```

**结论：多放一个 block 就是官方支持的用法，不是 hack。**

### 2.2 spawn provider 的能力声明

```ts
// @deepseek-ai/dsh-subagent-spawn-in-process
class SpawnInProcessProvider implements SubagentProvider {
  readonly capabilities: SubagentCapabilities = {
    agentOptions: true,   // 不带 preset 也能指定 model
    agentPreset: true,    // 可选
    outputSchema: true,
    depthLimit: true,
  }
  readonly inheritsParentContext = false  // 子智能体看不到父会话
  readonly continuable = true
}
```

`inheritsParentContext = false` 意味着子智能体是**全新会话**，注入的正文不会与父会话内容竞争——这正是我们想要的。

### 2.3 放弃 preset 换来的与失去的

| | 有 preset | 本方案（无 preset） |
| --- | --- | --- |
| 角色正文 | system prompt（`persona.prefix`） | 首条用户消息 |
| 工具白名单 | ✅ 能 | ❌ 继承父的全部工具 |
| MCP 隔离 | ✅ 能 | ❌ 不能 |
| 推荐模型 | ✅ 能 | ✅ 能（`agentOptions`） |
| 需要写 profile | ✅ 要 | ❌ 不要 |
| 需要前端 preset 配置页 | ✅ 要 | ❌ 不要 |
| 卸载后会话拒恢复的风险 | ✅ 有 | ❌ 无 |

**这笔交易成立**：失去的两项恰好是本次不需要的「约束」能力，换掉的是最贵的三项工作量。

---

## 3. 数据模型

新增到 `src/shared/types.ts`。

### 3.1 来源

```ts
/** 智能体卡片来源。按 `AGENT_SOURCE_RANK` 决定重名优先级。 */
export type AgentSource =
  | 'workspace-dsh'      // <ws>/.dsh/agents
  | 'workspace-agents'   // <ws>/.agents/agents
  | 'workspace-claude'   // <ws>/.claude/agents
  | 'custom'             // Config.customAgentDirs
  | 'global-dsh'         // ~/.dsh/agents
  | 'global-agents'      // ~/.agents/agents
  | 'global-claude'      // ~/.claude/agents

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
```

> `.claude/agents` 排在 `.agents` 之后：用户自己的 DSH 约定优先于兼容层。

### 3.2 卡片

```ts
/** 一张智能体卡片的元数据（不含正文，供列表使用）。 */
export interface AgentCard {
  readonly name: string
  /** 何时该用这个角色。这是主模型唯一能看到的文字，必须写清楚。 */
  readonly description: string
  /** 额外的适用场景补充，可选。 */
  readonly whenToUse: string | null
  /** 推荐模型。空串表示跟随父智能体。 */
  readonly model: string | null
  /**
   * frontmatter 的 `tools:`。
   *
   * **仅作推荐展示，不会被强制执行**——本方案不隔离工具面。
   */
  readonly tools: readonly string[]
  /**
   * frontmatter 的 `disallowedTools:`。
   *
   * 只解析并展示，并在 UI 上明确标注「未生效」。
   */
  readonly disallowedTools: readonly string[]
  /** 推荐关联的 MCP Server 名。仅展示。 */
  readonly mcpServers: readonly string[]

  readonly path: string
  readonly dir: string | null
  readonly source: AgentSource
  readonly category: AgentCategory
  readonly rank: number
  readonly workspaceRoot: string | null
  /** 重名时，赢得这个名字的来源；本行胜出时为 null。 */
  readonly shadowedBy: AgentSource | null
  /** 正文可写（工作区 / 全局的普通文件）。 */
  readonly bodyWritable: boolean
  /** 正文的字节数，用于面板上的 token 预估。 */
  readonly bodyBytes: number
}

/** 一张卡片的完整内容（含正文），供预览与编辑。 */
export interface AgentDetail extends AgentCard {
  readonly body: string
}

/** `GET /agents` 响应。 */
export interface AgentsPayload {
  readonly workspace: string
  readonly cards: readonly AgentCard[]
  readonly warnings: readonly string[]
  /** 同名但被遮蔽的文件数量，面板上要显示「另有 N 个被覆盖」。 */
  readonly shadowedCount: number
}
```

### 3.3 文件格式

沿用用户给定的格式，扩展两个可选键：

```markdown
---
name: reviewer
description: 审查改动、指出风险与遗漏。当用户要求 code review 或改动影响面大时使用。
model: deepseek-v4-pro
tools: Read, Grep, Bash
disallowedTools: Write
mcpServers:
  - codegraph
---

你是一名严格的代码审查者。

工作流程：
1. 先读 diff
2. 标出会影响运行时行为的改动
3. 只报告能复现的问题
```

**必填**：`name`（kebab-case）、`description`。
**可选**：`whenToUse`、`model`、`tools`、`disallowedTools`、`mcpServers`、`disabled`。

**正文不得为空**——空正文的卡片在发现阶段被跳过并记 warning。

---

## 4. 目录发现

### 4.1 扫描规则

| 形态 | 示例 | 说明 |
| --- | --- | --- |
| 单文件 | `<root>/reviewer.md` | 推荐形态，也是 `.claude/agents` 的原生形态 |
| 目录包 | `<root>/reviewer/AGENT.md` | 便于携带同目录资源 |

**不做递归**。理由同 `dsh-skill-filesystem`：一层深，明确的路径，不要变成全盘爬。

### 4.2 新增模块

```
src/host/agents/
  index.ts       re-export
  roots.ts       根目录表（复用 scan/roots.ts 的形态）
  scan.ts        单根扫描 → AgentCard[]
  merge.ts       跨根合并、重名遮蔽
  catalog.ts     组装 AgentsPayload（并缓存）
  tool.ts        delegate_agent 工具定义
  prompt.ts      目录条目（systemPrompt.context）
```

### 4.3 `roots.ts`

与 `src/host/scan/roots.ts` 同构，只是根目录名从 `skills` 换成 `agents`：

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

排序：`rank` 升序，同 rank 按 `root` 字典序（与 skill 一致，保证输出稳定）。

### 4.4 `scan.ts`

```ts
export async function scanAgentRoot(spec: AgentRootSpec): Promise<{
  cards: AgentCard[]
  warnings: string[]
}>
```

要点：

- 并发上限 24（与 `scan-root.ts` 一致，避免几百个卡片时串行卡顿）。
- 符号链接直接取 `readdir` 的 `isSymbolicLink()`，不额外 `realpath`。
- 一次 `readFile` 同时拿到 frontmatter 与正文，不 `stat` 两次。
- 解析复用现有 `parseFrontmatter()`（`src/host/frontmatter/parse.ts`）。
- 名称不合法 → 跳过 + warning；正文为空 → 跳过 + warning。

**列表路径不读正文全文**：只需要 `bodyBytes`。实现上仍然要读文件（frontmatter 在文件开头），但**不把正文放进 `AgentCard`**，避免几十万字进入 HTTP 响应。

### 4.5 `merge.ts`

```ts
export function mergeAgentCards(rows: readonly AgentCard[]): {
  cards: AgentCard[]
  shadowedCount: number
}
```

规则：

1. 按 `rank` 升序，同 rank 按 `root` 字典序。
2. 同名时第一个胜出，其余标记 `shadowedBy = 胜出者的 source`，**仍然保留在 `cards` 里**（与技能列表的行为一致，让「被覆盖」可见而不是消失）。
3. `shadowedCount` 只统计真正被遮蔽的行数。

---

## 5. Host 三件套

### 5.1 依赖注入

现有 `src/host/index.ts` 的 `inject` 是：

```ts
export const inject = ['webServer', 'skills', 'sessions', 'workspaceRegistry']
```

**不修改 `inject`**。三个新服务全部走可选获取，缺失时对应能力静默关闭：

```ts
// src/host/cordis.ts 追加
export interface SubagentsService {
  startActivation(spec: SubagentActivationSpec): Promise<SubagentActivation>
  getProvider(name: string): SubagentProviderLike | undefined
}

export interface SystemPromptService {
  context(entry: PromptContext): () => void
  getContextOrder(name: string): number
}

export interface ToolsService {
  register(tool: ToolDefinitionLike): () => void
}

export interface WorkingDirectoryService {
  get(session: unknown): string
}
```

获取方式（与 `getLoader` 同风格）：

```ts
function optionalService<T>(ctx: HostContext, key: string, shape: (v: T) => boolean): T | undefined
```

### 5.2 目录条目（`prompt.ts`）

**这是 G2 的执行点**：主模型能看见的全部内容在这里生成。

```ts
export interface PromptDeps {
  readonly cardsFor: (cwd: string) => Promise<readonly AgentCard[]>
  readonly maxChars: number   // 默认 4000
}

export function registerAgentPrompt(
  systemPrompt: SystemPromptService,
  deps: PromptDeps,
): () => void
```

注册：

```ts
systemPrompt.context({
  name: 'plugin-manager:agents',
  order: systemPrompt.getContextOrder('SUBAGENT_DELEGATION'),
  text: (context) => {
    // 1. 取 context.agent 的工作目录；取不到就用默认工作区
    // 2. 读该工作区可见的卡片
    // 3. 渲染成下面这段
  },
})
```

**渲染格式**（唯一允许出现正文以外信息的地方）：

```markdown
可用的预置子智能体（用 `delegate_agent` 委派，`agent` 取下列名字）：

- `reviewer` — 审查改动、指出风险与遗漏。当用户要求 code review 或改动影响面大时使用。
- `tester` — 生成并运行测试。（推荐模型：deepseek-v4-pro）
```

规则：

- **只输出 `name` + `description`**；`whenToUse` 若有则拼在 description 后，一段。
- `model` 只在与当前父模型不同时附加，避免噪音。
- `tools` / `disallowedTools` / `mcpServers` **不进目录**——它们是给人看的，不是给模型看的（主模型只需要知道「有这个角色」，选哪个由人设定）。
- 超过 `maxChars` 时按条目截断，并在末尾追加 `（另有 N 个未列出）`。
- **没有卡片时返回空串**，Cordis 会当作无贡献，不污染 prompt。

> **待实现时确认**：`AssembleContext` 里 cwd 的确切取法。候选是
> `context.agent` + `ctx.workingDirectory.get(...)`。若拿不到，退回
> `RouteDeps.defaultWorkspace()`。这一点在 §10 列为第一个验证项。

### 5.3 委派工具（`tool.ts`）

**这是 G3 的执行点**：正文只在这里进入子智能体。

```ts
export interface DelegateDeps {
  readonly subagents: SubagentsService
  readonly cardsFor: (cwd: string) => Promise<readonly AgentCard[]>
  readonly bodyOf: (card: AgentCard) => Promise<string>
  readonly providerName: string   // 默认 'spawn'
  readonly maxDepth?: number
}
```

工具定义：

```ts
defineTool({
  name: 'delegate_agent',
  host: 'independent',
  description:
    '把一个任务委派给一个预置的子智能体角色。'
    + '子智能体看不到本会话，因此 task 必须自包含。'
    + '每个角色的专长由它的描述说明；角色正文会自动注入到子智能体的上下文，'
    + '你不需要也不应该复述它。',
  parameters: {
    agent: {
      type: 'string',
      required: true,
      enum: [...],          // ← 当前可见的卡片名，见下
      description: '预置角色的名字。',
    },
    task: {
      type: 'string',
      required: true,
      description: '交给这个角色的完整任务。它看不到本会话，所以要写全。',
    },
    description: {
      type: 'string',
      description: '3-5 个词的短描述，用于界面显示。',
    },
    name: {
      type: 'string',
      description: '可选的子智能体短名（小写字母、数字、连字符）。',
    },
  },
  ...
})
```

**关于 `enum`**：DSL 的 `parameters` 是静态对象，而卡片是按工作区动态变化的。两种做法：

- **方案 A（推荐）**：`agent` 只声明为 `type: 'string'`，不写 `enum`，在 `execute` 里校验并给出可用名字列表。简单、无状态。
- **方案 B**：按 cwd 动态重建工具定义。复杂度高且会牵动 KV cache。

**选 A**。错误信息里列出可用名字即可，模型会自己纠正。

`execute` 实现：

```ts
async execute(args, exec) {
  const parent = exec.agent
  if (!parent) throw new ToolContextUnavailableError('delegate_agent 需要调用者是一个 Agent')

  const cards = await deps.cardsFor(cwdOf(exec))
  const card = cards.find(c => c.name === args.agent)
  if (!card) throw new Error(`未知的智能体角色 "${args.agent}"。可用：${cards.map(c => c.name).join(', ')}`)

  const body = await deps.bodyOf(card)
  if (body.trim() === '') throw new Error(`角色 "${card.name}" 的正文为空`)

  const prompt: ContentBlock[] = [
    { type: 'text', text: renderRoleGuidance(card, body) },  // ← 正文注入
    { type: 'text', text: `# 任务\n\n${args.task}` },
  ]

  const started = await deps.subagents.startActivation({
    provider: deps.providerName,
    label: args.description ?? card.name,
    ...(args.name === undefined ? {} : { name: args.name }),
    prompt,
    parent,
    signal: exec.signal,
    delivery: 'parent',
    ...(card.model === null ? {} : { agentOptions: { model: card.model } }),
    ...(deps.maxDepth === undefined ? {} : { maxDepth: deps.maxDepth }),
  })

  return { kind: 'activation' as const, name: started.name }
}
```

`renderRoleGuidance`：

```ts
function renderRoleGuidance(card: AgentCard, body: string): string {
  return [
    `你现在扮演子智能体角色「${card.name}」。`,
    '你拥有与主会话相同的工具集；按角色职责使用它们。',
    '你不能向用户直接提问——把需要澄清的点写进最终回答。',
    '',
    '---',
    card.description,
    '',
    body,
    '---',
    '',
    '以上是本角色的职责说明。下面是被分配的任务。',
  ].join('\n')
}
```

> **为什么加「你拥有与主会话相同的工具集」**：本方案不隔离工具面，如果不说，模型可能因为角色描述里提到某些工具而误以为别的工具不可用。诚实地告诉它，比让它猜更好。

> **为什么不设 `agentPreset`**：不传该字段，子智能体继承父的 preset 代际，工具面完整。

### 5.4 集成到 `src/host/index.ts`

在 `apply()` 末尾追加一段（不改动既有逻辑）：

```ts
// ----------------------------------------------------------- agents
const agentsRoots = (workspaceRoot: string | null): AgentRootSpec[] =>
  resolveAgentRoots({ dshHome, agentsHome, customAgentDirs: config.customAgentDirs ?? [], workspaceRoot })

const agentCatalog = createAgentCatalog({ roots: agentsRoots, warn })

// 1) 目录条目
const systemPrompt = optionalService<SystemPromptService>(ctx, 'systemPrompt', s => typeof s.context === 'function')
if (systemPrompt !== undefined) {
  registerAgentPrompt(systemPrompt, {
    cardsFor: (cwd) => agentCatalog.cardsFor(cwd),
    maxChars: config.agentsPromptMaxChars ?? 4000,
  })
}

// 2) 委派工具
const subagents = optionalService<SubagentsService>(ctx, 'subagents', s => typeof s.startActivation === 'function')
const tools = optionalService<ToolsService>(ctx, 'tools', s => typeof s.register === 'function')
if (subagents !== undefined && tools !== undefined) {
  const dispose = tools.register(createDelegateTool({ ... }))
  ctx.effect(() => dispose, 'skill-manager: delegate tool')
}
```

两条都失败时**不报错**——插件在没有 subagents 的组合里仍然是个技能管理器。

### 5.5 Config 扩展

```ts
export interface Config {
  readonly enabled?: boolean
  readonly dshHome?: string
  readonly agentsHome?: string
  readonly customSkillDirs?: readonly string[]
  /** 新增：额外的智能体根目录，rank 300。 */
  readonly customAgentDirs?: readonly string[]
  /** 新增：目录条目的字符上限，默认 4000。 */
  readonly agentsPromptMaxChars?: number
  /** 新增：委派使用的 subagent provider 名，默认 'spawn'。 */
  readonly subagentProvider?: string
  /** 新增：子智能体递归深度上限；不写则由 Host 设置决定。 */
  readonly delegateMaxDepth?: number
}
```

---

## 6. 路由

沿用 `src/host/routes/index.ts` 的分组风格，新增一组 handler。

```ts
// src/shared/constants.ts
export const ROUTES = {
  ...,
  agents: `${API_PREFIX}/agents`,
  agentRead: `${API_PREFIX}/agent`,
  agentSave: `${API_PREFIX}/agent-save`,
  agentDelete: `${API_PREFIX}/agent-delete`,
  agentDetect: `${API_PREFIX}/agent-detect`,
} as const
```

| 路由 | 方法 | 说明 |
| --- | --- | --- |
| `/agents` | GET | 列表。参数 `workspace`。回 `AgentsPayload` |
| `/agent` | GET | 单张卡片 + 正文。参数 `workspace`、`name` |
| `/agent-save` | POST | 新建或覆盖。`{ workspace, name, scope: 'workspace'\|'global', description, whenToUse, model, body }` |
| `/agent-delete` | POST | 移到旁边的 `.trash`（与技能一致，不真删） |
| `/agent-detect` | POST | 复用 `install/sources.ts` 的 folder / zip / github 三条通道 |

**复用原则**：`detect` 与 `install` 的素材读取、`.trash`、原子写、路径规范化全部复用现有 `src/host/install/*` 与 `src/host/archive/zip.ts`，**不新写一套文件操作**。

**写保护**：

- `bodyWritable === false` 的卡片（来自 `.claude/agents` 等外来源）在 UI 上禁用编辑，但**允许「复制到我的目录」**。
- 任何情况下**不回写** `.claude/`、`.codex/`、`.trae/`。

---

## 7. 前端

`TopTab` 里已经有 `'agents'` 这个值（占位页）。把它从占位切成真实页。

### 7.1 新增文件

```
src/client/components/
  agent-card.tsx     单张卡片
  agent-group.tsx    按来源分组
  agent-dialog.tsx   预览 / 编辑
```

### 7.2 交互

| 位置 | 行为 |
| --- | --- |
| 列表 | 按来源分组，与技能列表同构：工作区 / 全局两档 |
| 卡片 | 显示 `name`、`description`、推荐模型徽标、正文字节数 |
| 被遮蔽 | 置灰 + 「被 `<来源>` 覆盖」 |
| 主按钮 | 「预览」→ 打开只读正文 |
| 次按钮 | 「编辑」（仅 `bodyWritable`）或「复制到我的目录」 |
| 提示 | 顶部一行说明：**「正文只在这个角色被委派时注入子智能体；主模型只看到描述。」** |

### 7.3 必须显示的三条免责说明

这是本方案与 preset 方案最大的差别，不说清楚会招致误用：

1. **工具不隔离** — 「`tools` / `disallowedTools` 仅作记录，不会被强制执行；子智能体拥有父会话的全部工具。」
2. **不是系统提示词** — 「正文作为子智能体的首条指令注入，不是系统提示词。」
3. **MCP 不隔离** — 「`mcpServers` 仅作记录；子智能体使用当前全部 MCP Server。」

对应三条文案进 `src/client/i18n.ts`。

---

## 8. Token 账

| 位置 | 成本 | 说明 |
| --- | --- | --- |
| 目录条目 | ≤ `agentsPromptMaxChars`（默认 4000 字符 ≈ 1000 token） | 每次请求都在，是主要固定成本 |
| `delegate_agent` 调用 | 参数（`agent` + `task`） | 一次调用 |
| `delegate_agent` 返回 | 一行 | `started subagent reviewer` |
| **正文** | **0（主上下文）** | 只进子智能体 |

对照：如果把 N 个角色的正文全塞进目录，成本是 `Σ body`。本方案把它降到 0——**这就是「工具调用注入」的核心收益**。

**可优化点**（实施后可加）：目录条目按当前会话第一条用户消息做粗筛，只列出相关角色。**第一版不做**，先保证正确性。

---

## 9. 实施顺序与验收

每个阶段都可独立交付、独立验收。

### 阶段 1：只读发现（半天）

- `src/shared/types.ts` 加 `AgentSource` / `AgentCard` / `AgentsPayload`
- `src/host/agents/{roots,scan,merge,catalog}.ts`
- `GET /agents` / `GET /agent`
- 面板 `agents` tab 出列表（只读，无编辑）

**验收**

- [ ] `~/.claude/agents/`、`~/.dsh/agents/`、`<ws>/.agents/agents/` 三处的卡片都能列出
- [ ] 同名两处，工作区那个胜出，另一个置灰并标出来源
- [ ] `disallowedTools` 有值的卡片带「未生效」标记
- [ ] 列表响应体里**不含正文**

### 阶段 2：目录条目（半天）

- `src/host/agents/prompt.ts` + 接到 `src/host/index.ts`

**验收**

- [ ] 会话里问「你能用哪些预置智能体」，模型能报出名字与描述
- [ ] 模型报不出任何正文片段
- [ ] 没有卡片时，prompt 里没有任何多余内容（用 `cordis_inspect` 的 `systemPrompt` 间接验证，或看会话日志）

### 阶段 3：委派工具（一天）

- `src/host/agents/tool.ts` + 接到 `src/host/index.ts`

**验收**

- [ ] 主模型调用 `delegate_agent(agent='reviewer', task='...')`
- [ ] 子智能体首条消息里能看到完整正文
- [ ] 工具返回值只有 `{ kind: 'activation', name }`，没有正文
- [ ] 未知 `agent` 名时，错误信息列出可用名字
- [ ] `model:` 有值时子智能体用该模型；无值时跟随父

### 阶段 4：写入与导入（一天）

- `agent-save` / `agent-delete` / `agent-detect`
- 面板编辑对话框

**验收**

- [ ] 新建的卡片立即出现在列表，且下一次委派可用（无缓存陈旧）
- [ ] 删除进 `.trash`，可从磁盘恢复
- [ ] `.claude/agents` 里的卡片不可编辑，但能「复制到我的目录」
- [ ] 导入后源目录内容**逐字节不变**

### 阶段 5（可选）：批量委派

- `delegate_agent` 增加 `tasks: [{agent, task}]` 形态

**验收**

- [ ] 一次调用启动 N 个子智能体，容量超限时明确报错而不是静默丢弃

---

## 10. 风险与实现坑

| # | 坑 | 影响 | 处理 |
| --- | --- | --- | --- |
| R1 | `AssembleContext` 里 cwd 的取法未验证 | 目录条目可能永远显示默认工作区的卡片 | **实施第一章先验证**；拿不到就退回 `defaultWorkspace()`，并在面板上明示「按默认工作区显示」 |
| R2 | 正文进的是**用户消息**，不是 system prompt | 角色约束力弱于 preset | UI 文案直说（§7.3 第 2 条）；正文里用强措辞（「必须」「禁止」） |
| R3 | 子智能体继承父的**全部工具面** | 角色描述里说的「你只能读」不成立 | 正文里明确写「你拥有全部工具」；`disallowedTools` 标「未生效」 |
| R4 | `parameters` 不能动态 `enum` | 模型可能传错名字 | 错误信息列可用名字（§5.3 方案 A） |
| R5 | 卡片多时目录条目超限 | 挤占系统提示词预算 | `maxChars` 硬截断 + 尾部提示「另有 N 个未列出」 |
| R6 | 列表路径读全文 | 几百张卡片时 HTTP 响应过大 | `AgentCard` 不含 `body`；只算 `bodyBytes`（§4.4） |
| R7 | `defaultWorkspace()` 是同步的，卡片读取是异步的 | `text` 是同步函数，不能 await | 目录条目用**上一次的缓存快照**（`catalog.cachedFor(cwd)`），首次调用触发后台刷新并返回空串。这与 `dsh-claude-code-mods` 的「未服务时报告、下次生效」是同一策略 |
| R8 | 卸载插件后已委派的子智能体 | 无影响 | 与 preset 方案不同，**子智能体不依赖插件存活**——这是本方案的一个额外好处，可以写进 README |

> R7 值得展开：`systemPrompt.context` 的 `text` 是同步的。因此目录条目必须读缓存。缓存在 `/agents` 请求与后台定时（或首次 miss）时更新。**不要**在 `text` 里 `await`。

---

## 11. 与既有模块的关系

```
src/host/
  agents/            ← 新增
    roots.ts
    scan.ts
    merge.ts
    catalog.ts
    prompt.ts
    tool.ts
  scan/              技能扫描（复用 roots 的写法，不共享代码）
  frontmatter/       ← 复用 parseFrontmatter()
  install/           ← 复用 detect / writeBundle / .trash
  routes/            ← 新增一组 handler
```

**共用而不耦合**：`frontmatter` 与 `install` 是被调用的工具模块，`agents/` 不反向被它们依赖。这与现有「Host 侧与浏览器侧只在 `src/shared` 相遇」的约束一致。

---

## 12. 一页摘要

- **机制**：`ctx.subagents.startActivation({ prompt: [正文, 任务] })`
- **主模型看见**：`systemPrompt.context()` 里约 4000 字符的名字 + 描述
- **主模型看不见**：正文、正文长度、正文内容
- **不碰**：preset、profile patch、工具白名单、MCP 隔离
- **代价**：子智能体继承父全部工具面
- **收益**：零 profile 写入、零前端 preset 配置、卸载无副作用
- **代码量**：约 6 个新文件 + 2 处接线 + 1 组路由 + 3 个前端组件
