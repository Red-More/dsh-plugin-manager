# MCP 模块 · 自有仓库与独立配置文件体系（设计与实施记录）

> 状态：**已实现**（0.11.0）。
>
> 本版本把 MCP 模块从“同步官方 Connectors 服务器行”的架构整体替换为
> **插件自有 MCP 仓库 + 独立配置文件体系 + 自建挂载运行时**。不再读写官方
> MCP 配置（连接器）或 profile，不再调用官方 `mcpManager` / `connectors` 服务，
> 也不再与官方 MCP 管理器面板产生任何交互、同步或冲突。

## 1. 目标与边界

- **自有仓库**：`<DSH_HOME>/dsh-plugin-manager/mcp-repo.json` 保存全部 MCP
  服务器定义（名称、描述、连接定义、创建/更新时间），不保存启用标记、隐藏列表
  或工作区覆盖。
- **全局启用/禁用**：
  - 全局启用：把仓库的**全部内容**写入
    `<DSH_HOME>/dsh-plugin-manager/mcp.json`，文件存在即全量全局启用。
  - 全局禁用：直接删除 `mcp.json`。
- **工作区启用/禁用**：
  - 工作区启用：把对应服务器配置写入
    `<workspace>/.agent/mcp.json` 的 `mcpServers` 映射。
  - 工作区禁用：移除对应条目；条目为空时自动删除文件；也可一键删除整个
    `.agent/mcp.json`。
  - 读取、解析、写入、删除均支持；手动放入 `.agent/mcp.json` 的合法条目会被
    识别为“仅当前工作区”的服务器。
- **并集语义**：工作区 W 的生效服务器集合 = 全局启用文件中的服务器 ∪
  W 的 `.agent/mcp.json` 中的服务器。不存在“全局禁用时隐藏所有工作区”的覆盖
  模型，也不单独维护“不隐藏列表”。
- **完全隔离官方体系**：不读取、不写入官方 Connectors 配置、profile 行或官方
  `mcpManager` 状态；不注册 `remote:connectors` / `remote:mcpManager` 依赖。
  官方连接器与 MCP 管理面板保持原样。

## 2. 文件格式

### 2.1 自有仓库（`mcp-repo.json`）

```json
{
  "version": 1,
  "servers": [
    {
      "name": "codegraph",
      "description": "Code graph index",
      "definition": {
        "transport": "stdio",
        "command": "npx",
        "args": ["-y", "codegraph-mcp"],
        "env": [{ "key": "API_KEY", "value": "", "secret": true }],
        "cwd": ""
      },
      "createdAt": 1767330000000,
      "updatedAt": 1767330000000
    }
  ]
}
```

- 损坏/超限（> 1 MiB）的仓库降级为空仓库并记录警告，不阻断面板；下一次保存
  会重写文档。
- 名称规则沿用 `[A-Za-z0-9_-]{1,32}`；同名校验大小写不敏感；支持用
  `original` 显式重命名，也允许以同名直接更新。

### 2.2 启用文件（`mcp.json` / `.agent/mcp.json`）

两处使用同一种格式：

```json
{
  "mcpServers": {
    "codegraph": {
      "transport": "stdio",
      "command": "npx",
      "args": ["-y", "codegraph-mcp"],
      "env": { "API_KEY": "${credential:API_KEY}" }
    }
  }
}
```

- `stdio` 字段：`transport: "stdio"`、`command`、`args`、`env`、可选 `cwd`。
- `streamable-http` 字段：`transport: "streamable-http"`、`url`、`headers`，
  可选 `oauth`（`credentialKey: "mcp-client/<名字>"`、`clientId`、`scope`）。
- 支持 `toolLoading: "on-demand"`；`Authorization: Bearer ${credential:REF}` 会
  被读回为 token 认证。
- 读取端宽容：接受 `type: "http" | "stdio"` 别名、缺省 transport 时按
  `url`/`command` 推断；非法名称或条目跳过并给出警告。
- 写入端严格：目标目录不存在会创建；若目标文件已存在但无法解析，写入报错且
  **不覆盖**损坏文件。
- 密钥以 `${credential:REF}` 引用保存，不落明文；运行时通过
  `mcpClientHost` 的模板展开解析。

## 3. 主机实现

| 模块 | 职责 |
| --- | --- |
| `src/host/mcp/definition.ts` | 定义规范化；仓库定义 ↔ `mcpServers` 条目双向转换；配置文本解析与序列化。 |
| `src/host/mcp/repository.ts` | `McpRepository`：`mcp-repo.json` 的加载、CRUD、重命名、原子写入与损坏降级。 |
| `src/host/mcp/config-files.ts` | `McpConfigFiles`：全局 `mcp.json` 的写入/同步/删除；工作区 `.agent/mcp.json` 的读取、解析、启用条目写入、条目移除、整文件重写与删除。所有写操作串行化。 |
| `src/host/mcp/manager.ts` | 组合仓库、配置文件、运行时；实现并集可见性、`list` 目录载荷、仓库变更后同步全局/工作区文件、重命名/删除清理。 |
| `src/host/mcp/runtime.ts` | 通过低层 `mcpClientHost` 挂载当前启用的服务器（全局 ∪ 各已知工作区），提供状态、重启与不落盘的 probe；不接触官方 `mcpManager`。 |
| `src/host/mcp/enforcement.ts` | 逐 Agent `restrict({ deny })` 掩码 + 全局 `tools.guard`；按 Agent 工作区判断服务器是否生效；隐藏共享资源工具并拒绝其指向未生效服务器的调用。不再依赖共享 `OverrideStore` 或暂停状态。 |
| `src/host/mcp/routes.ts` | `/mcp/list`、`/mcp/save`、`/mcp/delete`、`/mcp/set-global`、`/mcp/set-workspace`、`/mcp/clear-workspace`、`/mcp/probe`、`/mcp/reconnect`、`/mcp/config`；全部经 loopback 栅栏并受 `modules.mcp` 开关控制。 |
| `src/host/index.ts` | 创建运行时/管理器、启动时对账、注册路由与 enforcement；`modules.mcp` 切换会卸载/恢复自有服务器；不再注入 `connectors`，不再读取官方 `mcpManager`。 |

### 3.1 同步规则

- 仓库新增/编辑：若全局文件存在则重写为当前仓库全量；已存在于工作区文件中的
  同名条目同步为新定义。
- 仓库重命名：全局文件按新名称重写；各工作区文件中的旧键迁移到新键。
- 仓库删除：全局文件重写；各工作区文件移除同名条目（文件为空则删除）。
- 全局启用：写入仓库全部条目；全局禁用：删除全局文件。
- 工作区启用：从仓库（或当前工作区已有条目）取定义写入 `.agent/mcp.json`；
  工作区禁用：移除该条目。工作区停用不影响全局文件，全局停用也不删除工作区
  文件。
- `manager.refresh()` 每次读取时确保存在的全局文件与仓库一致；外部删除全局文件
  即视为全局禁用，不会自动重建。

## 4. 运行期可见性与调用隔离

- 运行时挂载集合 = 全局文件 ∪ 已知工作区（注册表、会话目录、API 访问过的
  工作区）的 `.agent/mcp.json` 中的服务器并集；模块关闭时集合为空。
- 每个 Agent 的 `restrict({ deny })` 隐藏不在其工作区生效的服务器工具（含
  `mcp__<名字>__load_tools`）；当工作区没有任何可见 MCP 服务器时，三个共享资源
  工具（`list_mcp_resources` / `list_mcp_resource_templates` /
  `read_mcp_resource`）也会隐藏。
- `tools.guard` 对指向未生效服务器的直接调用与共享资源工具调用返回结构化的
  `MCP_WORKSPACE_DISABLED` 拒绝。
- 工作区归属优先取注册表成员关系；否则回退工作目录、会话起始目录、最近祖先
  工作区根。Agent 创建/销毁、工具变化、工作区变化、会话目录变化、配置变更都会
  重算掩码。
- 服务器为任意工作区启用时仍在全局工具层挂载一次（DSH 没有按工作区挂载点），
  其他工作区通过掩码和 guard 隔离。

## 5. 客户端与界面

- `src/client/mcp-api.ts`：插件自有 `/mcp/*` 路由的类型化客户端（列表、保存、
  删除、全局启停、工作区启停、清空工作区、探测、重连）；不再有 Remote 绑定。
- `src/client/mcp-panel.tsx`：标签页顶部显示全局文件/工作区文件状态与操作按钮
  （全局启用/禁区、清空工作区、刷新、新建）；列表按“自有仓库 / 仅当前工作区”
  分组；每行卡片展示全局/工作区/生效状态与运行时状态，行按钮只切换当前工作区
  的启用条目。
- `mcp-form-dialog.tsx`：新建/编辑/复制/删除对话框与连接测试；本地 `stdio`
  命令保存/启用前要求风险确认。
- 模块管理页的紧凑列表改为调用 `/mcp/list`，不再订阅官方服务器流。
- 设置对话框中的 MCP 段落更新为自有配置文件与并集语义说明；中英文 i18n
  同步维护。

## 6. 移除的旧实现

- 删除 `src/host/mcp/overrides.ts`、`mount.ts`、`visibility.ts` 以及
  `src/host/store/mcp-global-store.ts`：不再有 `mcp-global.json` 逻辑全局开关、
  `mcp:<name>` 共享覆盖、官方行挂载对账或“全局禁用时全工作区隐藏/维护不隐藏
  列表”的逻辑。
- 删除 `src/shared/mcp-enablement.ts`、`src/shared/mcp-json.ts` 中的官方表单
  转换/校验与 Remote 契约类型。
- 删除 `src/client/mcp-controller.ts`、`mcp-remotes.ts`、`components/mcp-editor.tsx`、
  `components/mcp-dialogs.tsx`；客户端不再注入 `remote:connectors` /
  `remote:mcpManager`，`package.json` 的 client inject 移除
  `@deepseek-ai/dsh-api-remotes` 与 `@deepseek-ai/dsh-client-ui-connectors`。
- `overrides.json` 中历史遗留的 `mcp:` 记录不再被 MCP 模块读取；旧
  `mcp-global.json` 不再读取。

## 7. 验证

- `tests/mcp.unit.test.mjs`：定义转换、配置文本解析、仓库 CRUD/损坏降级、全局
  `mcp.json` 全量写入与删除、工作区 `.agent/mcp.json` 读取/解析/写入/移除/删除、
  并集与文件同步、运行时挂载/probe、全部 `/mcp/*` 路由与 loopback/模块关闭栅栏。
- `tests/mcp.workspace.test.mjs`：全局禁用 + 工作区启用只在目标工作区可见；
  全局启用为全量并集；全局禁用后工作区条目独立生效；共享资源工具隐藏与参数拦截；
  手动工作区配置、模块关闭卸载、Agent 掩码/销毁重建、行操作纯函数。
- `tests/mcp.render.test.mjs`：列表状态与文件提示、工作区行操作、全局启停（禁用需
  确认删除文件）、清空工作区、对话框、紧凑列表、中英文字典一致性。
- `npm run verify`：类型检查 + 构建 + 全部测试。
- 验证期间不修改官方 profile 配置，不调用官方 Connectors / MCP 管理器服务。
