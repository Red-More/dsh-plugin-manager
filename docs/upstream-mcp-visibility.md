# 上游能力请求：MCP 工具来源与工作区可见性（DSH 0.4.x）

> 状态：提案。本插件按 issue #17 已用现有缝隙实现工作区可见性与调用拦截；本文记录当前
> 只能部分实现、需要 DSH 官方补足的能力。当前安装版：DSH 0.4.0-rc.2。

## 背景

MCP 服务器按服务器名共享公开工具命名空间 `mcp__<serverName>__<tool>`。本插件按工作区
禁用/启用 MCP 服务器时，需要在属于该工作区的会话里：

1. 把不可见服务器的工具从模型工具清单（Native root）或程序绑定（PTC root）中移除；
2. 拒绝对这些工具的调用；
3. 在该工作区只允许启用它的服务器可见，其他工作区不受影响。

## 当前已使用的能力

- `agent.ctx.tools.restrict({ deny: string[] })`：逐 Agent 隐藏继承工具；`deny` 可预先命名
  尚未注册的工具。
- `tools.guard(guard)`：单调、同步的调用拦截，读取 `exec.name`、`exec.agent` 与
  `exec.arguments`。
- `tools.getAll()`（无 scope）：枚举已注册工具名，用于计算每个 Agent 的 deny 列表。
- `connectors` Host 服务的 `watchServers` / `setServerEnabled`：把官方行同步为挂载需求。

## 能力请求

### 1. 工具注册项携带 MCP 服务器来源

`ToolDefinition` 目前没有 MCP 来源字段（`origin` 是 exec-host 副本用的）。本插件只能用
工具名开头 `mcp__<serverName>__` 推断归属，并按已知服务器名做最长前缀匹配；服务器名允许
下划线，`mcp__foo__bar__x` 可能属于 `foo` 或 `foo__bar`。更麻烦的是，一个静态
`dsh-mcp-client` 行、agent preset 内的同名行或其他插件注册的同名服务器会与本插件管理的
官方服务器互相干扰：可见性按名字生效，无法区分来源。

希望 `ToolDefinition`（或查询 API）提供稳定的服务器标识，例如：

```ts
interface McpToolProvenance {
  readonly serverName: string
  readonly source: 'mcp-client' | 'mcp-manager' | 'registered' | string
}
interface ToolDefinition {
  readonly mcp?: McpToolProvenance
}
```

本插件已在 `enforcement.ts` 中预留读取 `mcpServer` / `mcpServerName` 的兼容钩子：一旦注册项
带上这两个字段之一，会优先用它判定归属，而不是名字前缀。

### 2. PTC root 下的工具名枚举与按前缀限制

当前 `tools.restrict()` 只接受精确名称，无法按前缀/glob 匹配；且只挂载 PTC root 时
`tools.getAll()` 仅返回 `run_code`，Host 无法枚举可绑定的 MCP 工具名，因此
`restrict({ deny })` 不知道要写哪些名字（调用 guard 仍然生效）。希望能提供其一：

- `tools.getAll(agent)` 或独立 API 列出该 Agent 作用域内可用的工具注册（含 PTC 绑定）；
- 或 `tools.restrict({ denyPrefixes: ['mcp__foo__'] })` / 正则/glob 形态；
- 或在 PTC root 中暴露当前绑定的工具名清单，使插件能重建精确 deny 列表。

本插件在无法枚举时通过 `McpEnforcementStatus.visibilityDegraded` 在面板上明确提示
“调用仍会被拦截，但工具可能仍显示”，避免误导。

### 3. 按需加载（on-demand）工具的动态撤下

`toolLoading: on-demand` 会让模型用 `mcp__<serverName>__load_tools` 加载工具，已加载工具
注册在**调用方 Agent 自身作用域**，`tools.restrict()` 不会过滤自身作用域注册项。当前本插件
能隐藏 loader（阻止继续加载）并用 `tools.guard` 拒绝已加载工具的调用，但无法把它们从
模型工具清单里移除；工作区切换或禁用后也一样。

希望在满足以下任一条件时撤下这些已加载工具（或让它们受 Agent 层的 deny 过滤）：

- 隐藏该服务器的 loader / 该服务器对当前 Agent 不可见时，自动注销其已加载工具；
- 或为“按 Agent 动态加载的工具”提供统一的撤销/过滤接口。

### 4. （可选）官方 MCP 管理器的工作区维度

当前 `mcpManager` 只治理全局面，`enabled: false` 的条目不会挂载实例，`register()` 不允许
复用已有条目名。本插件通过维护自己的逻辑全局开关并自动切换官方行挂载位来实现
“全局禁用 + 工作区启用”，因此官方 Connectors 页可能显示为已启用。如果官方管理器将来
提供工作区级挂载/可见性，或允许“按工作区保持挂载”，本插件可去掉自动切换官方行开关的
补丁逻辑。

## 相关实现与文档

- `src/host/mcp/enforcement.ts`：可见性掩码、guard、降级检测。
- `src/host/mcp/mount.ts`：官方行挂载对账与失败重试。
- `docs/plan-mcp-module.md` 第 9、11 节：现有语义与限制。
- `README.md` / `README.en.md` 的“MCP 服务器 / 工作区层”章节。
