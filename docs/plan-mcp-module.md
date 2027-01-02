# MCP 模块 · 官方连接器同步入口（设计与实施记录）

> 状态：**已实现**（0.8.0）；**工作区覆盖层已按 issue #17 恢复**（见第 9 节）。
>
> 依据：本机运行的 DeepSeek Harness **0.4.0-rc.1 / 0.4.0-rc.2（Desktop）** 源码、
> 包文档与运行时 `cordis_inspect`。
> 旧版（0.5.0–0.7.0）的自建 MCP 存储、工作区级覆盖与 Host 运行时已全部移除；
> 0.8.0 之后服务器定义、凭据与全局启停仍只由官方 Connectors / MCP 管理器拥有；
> 0.9.x 按 issue #17 在共享 `overrides.json` 上恢复了**只记录启用/可见性**的
> `mcp:<serverName>` 工作区覆盖，并新增插件自己的逻辑全局开关（`mcp-global.json`）与
> 官方行挂载对账，使「全局禁用、工作区启用」成立；不复用旧的 `mcp.json` 或自建 runtime。
> 按需求确认，**允许插件与官方 Connectors 页的开关显示不一致**。

## 1. 范围与边界

本插件的 **MCP 标签页**是官方 Connectors 配置的第二个浏览器入口，不是第二套后端：

- **唯一数据源**：profile 中 `@deepseek-ai/dsh-mcp-manager/server` 的服务器行。
- **唯一写入路径**：官方 `connectors` Remote（`saveServer` / `removeServer` /
  `setServerEnabled`），以及官方插件管理器对行开关的切换；官方 `mcpManager` Remote 负责
  `watch` 运行状态、`probe` 连接测试与 `restart` 重启。
- **前端只做转换**：JSON ↔ 官方 `ServerDraft`、校验、视图切换都在浏览器端完成；
  服务器定义、凭据、启停与运行状态不经过本插件自己的存储或 runtime。
- **只保存启用/可见性意图**：逻辑全局开关在 `mcp-global.json`（服务器名 → 布尔），
  工作区覆盖在共享 `overrides.json` 的 `mcp:<serverName>`（`enabled` / `disabled` /
  `default` 清除），由 Host 的 `/mcp-overrides`、`/mcp-global`、
  `/mcp-overrides/prune` 路由读写。工作区层真正生效靠 Host 用官方 `ctx.tools` 的逐 Agent
  限制与调用 guard；服务器挂载则由 Host 通过官方 `connectors` 服务把官方行同步为挂载需求。
  不写 `mcp.json`，不直接连接/启动 MCP 服务器实例。
- **与官方页双向实时同步**：两边订阅同一 `watchServers` 流；任一侧保存、启停或删除，
  另一侧在流推送后更新。官方 `mcpManager.watch` 提供与官方页一致的运行状态。
- **官方连接器组件不在列表内**（飞书、企微、钉钉、腾讯会议、Notion、腾讯文档、Linear 等）：
  它们由各自 Host 行注册，不是服务器行。
- **旧数据**：旧 `~/.dsh/dsh-plugin-manager/mcp.json` 不读取、不迁移；共享
  `overrides.json` 里遗留的 `mcp:<name>` 记录会被重新读取，`enabled` 与 `disabled`
  按四态矩阵生效（全局禁用 + 工作区启用现在会保持服务器运行并在该工作区可见）。

### 依赖的官方契约（DSH 0.4.0-rc.1 / 0.4.0-rc.2）

- Remote 命名空间是扁平服务 `remote:connectors`、`remote:mcpManager`（0.4 起使用 `:`
  而不是 `.`；客户端在根 `inject` 中声明 `remote`，并用 `ctx.inject(['remote:connectors',
  'remote:mcpManager'])` 等待两者）。
- `connectors/watchServers(signal)` → `{available:false}` 或
  `{available:true,revision,servers}`，`CustomServerView` 含 `id/name/state/raw?/inherited`。
- `connectors/saveServer(draft, revision, id?)`、`removeServer(id, revision)`、
  `setServerEnabled(id, enabled, revision)` 均返回 RemoteResult；错误码
  `connectors/conflict`（列表已变化）与 `connectors/refused`（校验/启动/权限失败）。
- `mcpManager/watch(signal)` → `McpManagedServerView[]`；`probe(name, signal)` →
  RemoteResult，值本身又是成功/失败结果；`restart(name)` → RemoteResult。
- 官方程序集在客户端提供 `@deepseek-ai/dsh-api-remotes`（挂载 `mcpManager`）与
  `@deepseek-ai/dsh-client-ui-connectors`（挂载 `connectors`）；插件 manifest 的
  `dsh.client.inject` 声明两者，缺失时加载器忽略不存在的依赖。
- 官方保存结构是 `ServerDraft`（表单字段），行配置中的其他字段由官方
  `entryFromDraft(draft, previousRaw)` 从上一份 raw 保留；因此前端不能借 JSON 写入
  官方表单不编辑的字段。

## 2. 文件与职责

| 文件 | 职责 |
| --- | --- |
| `src/shared/mcp-types.ts` | 官方 Connectors / MCP 管理器契约的本地类型声明（不改后端类型）。 |
| `src/shared/mcp-json.ts` | 官方表单转换规则（`draftFromEntry`/`validateDraft`/`entryFromDraft`/`entryRefs`/`ownedRefs`/`holdsExpression`）、严格 JSON 语法解析（行列）、JSON 文档校验、凭据槽位、示例与序列化。 |
| `src/shared/mcp-constants.ts` | `mcp:` 覆盖键、服务器名规则、`mcp__<name>__` 工具前缀、最长前缀归属判定、共享 MCP 资源工具名与 `server` 参数读取。 |
| `src/shared/mcp-enablement.ts` | 两层合并纯函数 `resolveMcpEnablement`：逻辑全局状态 + 工作区覆盖 → 生效状态（四态矩阵，面板与运行时共用）。 |
| `src/host/store/mcp-global-store.ts` | 逻辑全局开关持久化（`mcp-global.json`），只存服务器名 → 布尔，不存版本定义或凭据。 |
| `src/host/mcp/visibility.ts` | 可见性模型：逻辑全局开关（未记录时回退官方行状态）、工作区覆盖、`isVisible`、`mountDesired`、`enabledWorkspaces`、`visibleWorkspaces`、`states`。 |
| `src/host/mcp/mount.ts` | 官方行挂载对账：订阅 Host `connectors.watchServers`，按 `mountDesired` 调用 `setServerEnabled`；外部官方开关变更写回逻辑全局状态；每列表触发 prune。 |
| `src/client/mcp-controller.ts` | `McpSyncController`：`watchServers`/`mcpManager.watch` 流订阅；save/remove/setEnabled/probe/restart；RemoteResult 归一化、冲突重开流、运行时状态、探针取消、快照订阅（`useSyncExternalStore`）；工作区覆盖的 list/set/prune、工作区切换、服务端列表就绪后的孤立 `mcp:` 记录清理。 |
| `src/client/mcp-remotes.ts` | 等待 `remote:connectors` + `remote:mcpManager` 服务并绑定共享控制器；服务缺失时不附着，卸载时释放注入与流。 |
| `src/client/components/mcp-editor.tsx` | 默认 JSON / 表单双模式编辑器；实时校验；凭据值输入；JSON↔表单转换；保存、风险确认、删除确认、探测/重启；外部变化冲突处理。 |
| `src/client/mcp-panel.tsx` | MCP 标签列表、同步状态/错误横幅、工作区覆盖状态与暂停/不可用提示、行操作（三态胶囊、分割按钮 + 下拉、风险确认、编辑入口）。 |
| `src/client/components/mcp-dialogs.tsx` | 本地命令风险确认与删除确认对话框。 |
| `src/client/mcp-view.ts` | 纯视图辅助：运行状态摘要、目标摘要、行签名、保留字段名；`mcpRowEnablement`、三态标签、`mcpRowActions`（分割按钮与下拉命令；全局停用时工作区启用写 `enabled`）。 |
| `src/client/index.tsx` | 创建共享控制器；绑定官方 Remote 与本插件工作区覆盖路由；传给页面与模块设置页。 |
| `src/client/page.tsx` | 保留 MCP 标签；`mcpContent(workspaceRoot)` 把共享工作区选择器传给 `McpPanel`。 |
| `src/client/components/module-settings.tsx` | 模块管理页：MCP 紧凑列表订阅官方服务器流，并按解析出的宿主默认工作区直接调用 `/mcp-overrides` 读取覆盖与状态（不改写共享控制器的作用域，面板保持其选择器工作区的所有权）；`modules.mcp` 只控制本插件 MCP 标签入口。 |
| `src/shared/constants.ts` | 新增 `mcpOverrides`、`mcpOverridesPrune` 路由；其余技能/子智能体/规则路由保留。 |
| `src/host/mcp/overrides.ts` | `/mcp-overrides`（GET 读当前工作区覆盖 + 暂停/恢复/执行能力 + 各服务器 `states`；POST 写 `enabled` / `disabled` / `default`，已暂停 409）、`/mcp-global`（设置逻辑全局开关）与 `/mcp-overrides/prune`（清理记录、忘掉逻辑全局状态）。 |
| `src/host/mcp/enforcement.ts` | `createMcpEnforcement`：逐 Agent `agent.ctx.tools.restrict({ deny })` 可见性掩码 + 全局 `tools.guard` 调用拦截；`agent/created`/`agent/disposed`/`tools/change`/`mcp-manager/status`/`domain/changed`/`session/event('workspace-root/change')` 重算；重入保护、暂停忽略覆盖。 |
| Host（`src/host/index.ts`、`src/host/cordis.ts`） | 动态等待 `tools` 服务接入 enforcement、维护 `McpEnforcementStatus`；生命周期每次 pass 后重新同步掩码；注册 MCP 覆盖路由；`WorkspaceRegistryService` 增加可选 `resolveBySession`。 |
| 技能 provider / catalog | `recordsFor` 里带冒号前缀的 `agent:`/`rule:`/`mcp:` 记录被过滤，不再被误当作技能候选或重建为失效技能行。 |

## 3. JSON 文档

JSON 文本就是官方服务器行配置（一个对象）：

```json
{
  "serverName": "demo",
  "transport": "streamable-http",
  "url": "https://mcp.example.com/mcp",
  "headers": {
    "Authorization": "Bearer ${credential:MCP_DEMO_TOKEN}"
  }
}
```

- **必填**：`serverName`（官方名称规则 `^[A-Za-z0-9_-]{1,32}$`）、`transport`（`stdio` /
  `streamable-http`）。
- **stdio 专属**：`command`（非空）、`args`（字符串数组）、`env`（字符串映射）、`cwd`。
- **http 专属**：`url`（http/https）、`headers`（字符串映射）、可选 `oauth`。
- **拒绝**：`enabled`（行配置不接受，用开关）、`__jsExpr` 表达式、跨 transport 字段、
  重复的规范化行键、非法模板 `${…}`、新行保留字段等。
- **保留字段**：不在 `FORM_FIELDS` 中的已有 raw 字段（`toolLoading`、`toolCallTimeoutMs`、
  `startupTimeoutMs`、`closeTimeoutMs`、`reconnect`、未知字段）以及 OAuth 中
  `clientId`/`scope` 之外的字段（`credentialKey`、超时等）。编辑已有行时 JSON 必须保留它们
  且值不变；JSON 删除也会被官方保存恢复，所以列为错误；新建行不能写这些字段。
- **改名**：已有行 `serverName` 必须保持不变（官方 `saveServer` 拒绝重命名）。
- **OAuth**：名称规则（`^[a-z][a-z0-9-]*$`，仅当上一行没有 `credentialKey` 时）、
  `credentialKey` 必须为 `mcp-client/<名称>`（新行）或原值（已有行）、OAuth 与
  `Authorization` 头（含 Bearer 凭据）不能共存。
- **旧行保留**：编辑行时以该行当时的 raw 作为 `previousRaw`，确保保留字段、旧凭据引用、
  OAuth 元数据可以原样往返。

初始 JSON 由官方表单的等价转换生成：已有行是 `entryFromDraft(draftFromEntry(name, raw), raw)`，
新行是由 `emptyDraft()` 生成的最小文档；因此默认配置不是原样 raw 的排版，而是官方保存后的等价
配置（如参数修剪、Bearer 头名规范化），保留字段与未知字段仍会原样出现在 JSON 中。

## 4. JSON ↔ 官方 ServerDraft

- 转换规则逐条复刻官方 `dsh-client-ui-connectors/src/server-form.ts`：
  - 环境变量/请求头的**整值** `${credential:REF}` 成为 secret 行（`secret:true, ref:REF, value:''`）；
  - `Authorization: Bearer ${credential:REF}` 成为 `auth:'token', tokenRef:REF`，该头从 rows 中移除；
  - `oauth` 对象 → `auth:'oauth'`，`clientId`/`scope` 进入 draft；其余字段由官方保留；
  - 非 secret 值、部分内嵌模板保持字面值；
  - 其他（`args` 修剪、丢弃空参数、`command/url/cwd` 修剪等）由官方写入规则决定。
- **凭据引用规则**（对应官方 `writeServer` 的 `named`/`used` 检查）：
  - `used = entryRefs(previousRaw)`；已在 `used` 中的引用：保留 `ref`，值可空（保持已存）或
    填写新值（轮换）。
  - 不在 `used` 中但等于派生名称的引用：必须填写凭据值；保存时清除 `ref` 让官方
    `entryFromDraft` 按派生名存储值（`row.secret && value==='' && ref===undefined` 会被官方
    拒绝，因此前端先把“缺值”反馈给用户）。
  - 不在 `used` 中且不是派生名称的整值引用：报错（官方 Host 会以“names a credential
    reference its entry does not use”拒绝）。
  - 其他位置（URL、command、args、cwd、部分模板）的引用原样保留；它们引用已有凭据，不由此
    编辑器创建密钥。
- **共享引用**：`ownedRefs(name, entry)` 与其他可读行 raw 的 `entryRefs` 有交集时前端提示；
  不可读行只能由官方 Host 拒绝并在横幅显示原因。
- **预览保存**：前端准备的保存草稿已经把派生新引用的 `ref` 去掉，把用户填写的凭据值放进
  draft 的 `value`/`token`；官方 Host 的 `entryFromDraft` 会据此生成行配置与凭据写入。
  凭据值从不进入 JSON 文本或 show 回显。
- **表单保存**：表单草稿沿用官方字段模型；其 secret 行若 `ref` 属于已有引用则保留，
  新勾选的 secret 行没有 `ref`，必须填值；最终仍调用同一个 `connectors.saveServer`。

## 5. 校验

- **语法**：自写严格 JSON 解析器（不接受注释、尾逗号、单引号、NaN、非法数字等），
  记录每个值/键的路径与位置；语法错误带 1-based 行列，重复键带键名。最大 64 KiB。
- **语义**：结构/类型、已知/未知/保留字段、跨 transport 字段、`enabled`、`__jsExpr`、
  OAuth 规则、模板语法（与官方 `assertTemplateSyntax` 相同的“每个 `${…}` 必须正好是
  `${credential:REF}`”规则）、官方 `validateDraft` 的全部问题（名称/重复键/OAuth 名称/URL/
  命令/令牌/Authorization 头）、凭据引用规则与共享引用。问题带 JSON 路径与对应行列。
- **UI 额外检查**：新建/新引用的必填凭据值未填会显示在问题列表与凭据区，并禁用保存；
  官方 Remote 状态不 ready 时保存也禁用。

## 6. 编辑器与实时同步

- 打开新建或已有行时默认 JSON；顶部“JSON | 表单”切换。
  - JSON → 表单：要求 JSON 结构与语义有效且必需凭据值已填，否则保持 JSON 并提示。
  - 表单 → JSON：用当前表单草稿经 `entryFromDraft(draft, previousRaw)` 生成官方等价 JSON；
    表单中填写的凭据值转移到 JSON 模式的凭据槽位（仍不写进 JSON）。
  - 表单中已有行名称只读；保留字段在表单中有说明提示。
- 编辑器记录打开时的基线（行 id + raw 签名）：
  - 列表/行无本地未保存修改时，官方流带来该行 raw 变化 → 自动重新载入内容；
  - 有未保存修改时官方行变化 → 显示冲突横幅、禁用保存，只提供“重新加载官方配置”；
  - 行被删除或变为不可读 → 显示说明、返回列表；
  - 保存成功后回到列表（由上游流推送新列表）。
- 保存/删除/启停/重启均返回结果并显示失败原因；Remote 结果 `conflict` 时控制器重开
  `watchServers` 流，`refused`/异常显示消息。
- 保存与启用本地命令（`stdio` 且新建或当前非停用）必须经过风险确认（标题、命令、
  勾选确认）；已有行停用状态保存不触发确认。
- 可测试连接：仅官方行 `state==='on'` 且管理器可用；重启：仅当 runtime 流 ready、该行在
  官方管理器 `watch` 视图中 `configured===true` 时启用。探测结果（工具数/截断/失败消息）
  显示在编辑器。
- 删除：仅 `!inherited` 行显示，确认后调用 `removeServer`，说明会删除密钥与授权；
  删除后返回列表。

## 7. 模块开关与设置

- 保留 `settings.modules.mcp`（与 agents/skills/rules 一起），但语义改为**本插件 MCP 标签
  入口的开关**：关闭后仅隐藏/禁用本插件的 MCP 标签（TopNav 禁用 + `mcpContent` 不传），
  不影响官方 Connectors 页、官方 MCP 服务器运行或 profile 配置；已经保存的工作区覆盖
  仍由 Host 半执行（模块开关只关闭入口，不静默恢复被工作区禁用的服务器）。
- 模块管理页 MCP 紧凑列表：服务器行来自共享控制器快照，工作区覆盖与状态按解析出的
  宿主默认工作区直接调用 `/mcp-overrides` 读取，并用
  `entriesFromMcp(servers, overrides, paused, serverStates)` 计算生效状态，实时反映
  官方流；控制器不可用/流错误时显示对应错误状态。设置页不改写共享控制器的工作区
  作用域——面板拥有该作用域，设置页若重绑会让面板的行显示与行操作指向错误的工作区。
- 设置对话框的 MCP 段落更新为“MCP 数据同步”与“全局 + 工作区层”说明：`mcp.timing.scope`
  说明官方拥有定义/凭据/全局启停、本插件只额外保存工作区禁用覆盖，以及全局停用的服务器
  无法仅在工作区启用的原因。

## 8. 旧后端移除清单（0.8.0）

- 删除 `src/host/mcp/**`（catalog/profile/resolve/routes/runtime/store/profile-write）以及
  旧的 `src/shared/mcp-constants.ts`（0.9.x 按 issue #17 重新引入的常量与路由只用于工作区
  覆盖，不再包含 `mcp.json`/自建定义/自建 runtime 逻辑）。
- `src/host/index.ts` 移除 MCP 存储、覆盖、目录、运行时、路由、生命周期 MCP 钩子与
  `mcpRuntime.reconcile()`；保留技能/子智能体/规则与生命周期。
- `src/host/cordis.ts` 移除仅 MCP 使用的 configEditor、mcpClientHost、mcpManager、connectors、
  tools 访问器与类型；保留 agents、workingDirectory、systemPrompt/runtime context 等。
- `src/shared/constants.ts` 移除 7 条 `/mcp/*` 路由；客户端删除 `mcp-api.ts` 与旧 MCP 组件
  （`mcp-card`、`mcp-form-dialog`、`mcp-group`、`mcp-risk`）。
- 旧 `~/.dsh/dsh-plugin-manager/mcp.json` 不再读取/写入，也不自动迁移。

## 9. 工作区覆盖层（issue #17 恢复）

### 9.1 存储与合并语义

- **逻辑全局层** = 插件自己的开关（`mcp-global.json`，服务器名 → 布尔；未记录时回退
  官方行状态 `server.state !== 'off'`）。**工作区层** = `overrides.json` 的
  `mcp:<serverName>`，工作区键沿用 `OverrideStore` 的规范路径（realpath + Windows 小写）。
  `default` 无覆盖。官方 Connectors 行的 `enabled` 从此只表示**挂载位**，由 Host 对账维护，
  可以与逻辑全局开关显示不一致（需求确认“允许插件与官方不一致”）。
- 合并公式（`src/shared/mcp-enablement.ts`，Host 与浏览器共用）恢复为与技能一致的四态：

  | 逻辑全局 | 工作区覆盖 | 本工作区生效 | 面板标记 |
  | --- | --- | --- | --- |
  | 启用 | — | 启用 | 全局启用 / 本工作区生效：启用 |
  | 启用 | `disabled` | 禁用 | 工作区覆盖：禁用 / 本工作区生效：禁用 |
  | 启用 | `enabled` | 启用 | 工作区覆盖：启用 |
  | 禁用 | — | 禁用 | 全局禁用 / 本工作区生效：禁用 |
  | 禁用 | `disabled` | 禁用 | 工作区覆盖：禁用 |
  | 禁用 | `enabled` | **启用** | 工作区覆盖：启用 / 本工作区生效：启用 |

- **可见工作区与挂载需求**（`src/host/mcp/visibility.ts`）：
  - `mountDesired(name) = 逻辑全局启用 || 存在非暂停工作区的 enabled 覆盖`；
  - `enabledWorkspaces(name)` = 所有值为 `enabled` 且未暂停的工作区根（按规范路径去重）；
  - `visibleWorkspaces(name)` = 逻辑全局启用时所有已知工作区减去 `disabled` 覆盖（暂停工作区
    忽略覆盖、跟随逻辑全局）；逻辑全局禁用时只有 `enabledWorkspaces(name)`；
  - `isVisible(W, name)`：暂停 W → 逻辑全局；否则 `enabled` → true、`disabled` → false、
    无覆盖 → 逻辑全局。`visibleWorkspaces` 可视为「维护一份可见工作区」的对外结果，
    由覆盖与逻辑全局实时派生并在 `GET /mcp-overrides` 的 `states` 中返回。

### 9.2 Host 路由

- `GET /api/dsh-plugin-manager/mcp-overrides?workspace=W` →
  `{ workspace, overrides: Record<serverName,'disabled'|'enabled'>, paused, restorable, enforcement, states }`；
  `states[server]` 为 `{ name, globalEnabled, mountDesired, enabledWorkspaces, visibleWorkspaces }`；
  只暴露合法的 `mcp:<name>` 记录，其他模块键不会出现。`workspace` 省略时用 `defaultWorkspace()`，
  路径按 `path.resolve` 规范化。处理前 `await ready` 并跑一次 `lifecycle.run()`，保证暂停/
  保留记账与逻辑全局初始状态（`ensureKnownServers` 从官方 manager 列表/状态补齐）已是最新。
- `POST /api/dsh-plugin-manager/mcp-overrides` `{ workspace?, name, override }`：
  `name` 必须符合官方 `^[A-Za-z0-9_-]{1,32}$`；`override` 接受 `enabled` / `disabled` /
  `default`；写入前 `ensureGlobal`（把当时官方行状态记为逻辑全局状态，避免随后为挂载而
  开启官方行被误认为全局启用），已暂停工作区返回 409；写入后再次 `lifecycle.run()` 并调用
  `onChanged()`（同步运行期掩码与挂载对账）。`default` 删除记录。
- `POST /api/dsh-plugin-manager/mcp-global` `{ name, enabled }`：设置逻辑全局开关，
  `ensureGlobal` 后写入 `mcp-global.json`，返回 `{ ok, name, globalEnabled, mountDesired }`，
  并触发 `onChanged()`。
- `POST /api/dsh-plugin-manager/mcp-overrides/prune` `{ keep: string[] }`：遍历
  `store.all()`，只删除合法 `mcp:<name>` 且 `name ∉ keep` 的记录，使用
  `OverrideStore.removeRecord`（**不删根记录/保留期/恢复询问记账**）；非 `mcp:` 记录、
  非法的 `mcp:` 键不碰；失去最后一条覆盖的服务器同时忘掉其逻辑全局记录。删除数 >0 时
  再跑一次 `lifecycle.run()` 并 `onChanged()`。
- **保守清理边界**：Host 挂载对账只对“曾经可读、现在从官方行列表完全消失”的服务器调用
  `removeMcpServers`（显式名字集合，而不是 keep 全量），删除其覆盖并忘掉逻辑全局状态。行
  暂时不可读（`raw === undefined`）时用 `rowNameById` 记住上次的 `serverName` 并保护其覆盖；
  首次启动即无法归属的残留覆盖不自动删除，而是由 `GET /mcp-overrides` 在官方行集合
  `complete === true` 时计算成 `orphans` 返回，面板显示“孤立覆盖”横幅并提供“清除孤立覆盖”
  按钮（调用 prune 路由）。`visibility.cleanupGlobals()` 清理既不在 manager 列表也无覆盖的
  陈旧 `mcp-global.json` 键（manager 不可用时不清理，避免误删）。
- 三个路由都套用与其余插件路由相同的本地同源 loopback fence；非回环请求 403。
- **挂载对账（`src/host/mcp/mount.ts`）**：Host 通过动态注入获取官方 `connectors` 服务，
  订阅 `watchServers(signal)`；每个就绪列表上：
  1. 新出现的可读行：`mcp-global.ensure(name, officialEnabled)` 初始化逻辑全局；
  2. 无待确认切换时，官方开关相对上次观察发生变化 → 视为用户在官方页切换，写入逻辑全局
     状态并触发 `onChanged`（工作区覆盖保留）；有 pending 时以确认状态为准；
  3. 消失的行：忘掉逻辑全局状态；列表同时用于 prune `mcp:` 覆盖；
  4. 按 `visibility.mountDesired(name)` 对齐官方 `enabled`：每次只调用一次
     `setServerEnabled(id, desired, revision)`，成功/handled conflict 后等待新列表再继续；
     写操作串行排队。`connectors/refused` 等失败会记录 `mountError` 并按
      `retryDelaysMs`（默认 `[1500, 5000, 15000]`，可由配置 `mcpMountRetryDelaysMs` 覆盖）
      做有限次退避重试；`connectors/conflict` 不报错，等流推送新 revision 再试；重试预算
      耗尽后保留错误直到用户再次修改或对账条件变化。成功发出的切换若官方流迟迟不确认，
      `pending` 在 `pendingTimeoutMs`（默认 30000，配置 `mcpMountPendingTimeoutMs`，
      `0` 关闭等待）后解除并计入同一重试预算，不会永远占住该行。挂载状态以 `mountPending` /
     `mountError` / `mountNotice` 合并进 `states`，面板显示“正在同步挂载状态”“挂载状态
     同步失败”以及外部开关反馈标签（`official-toggle-reverted` / `official-toggle-adopted`）。
  因此面板关闭时也会由 Host 持续保持挂载；只有插件服务或官方 Connectors 服务不可用时，
  对账才不存在（此时面板也显示不可用）。

### 9.3 运行期可见性与调用拦截

- 依赖的官方缝隙（DSH 0.4.0-rc.2 已核实）：`agent/created`（serial，payload `{agent}`）、
  `agent/disposed`、`tools/change`、`tools.restrict({ deny })`（必须经 scoped context：
  `agent.ctx.tools.restrict`；`deny` 接受尚未注册的名字）、`tools.guard(guard)`（单调、
  同步，在 pre-execute 与审批之后）、`session/event`（`workspace-root/change`）、
  `domain/changed`（`domain === 'workspace'`）、`mcp-manager/status`、`tools.getAll()`
  （无 scope 读取注册表可见注册项）、`mcpManager.list()`（服务器名集合，用于命名冲突时
  最长前缀归属）。
- **工作区归属**：`workspaceRegistry.resolveBySession(sessionId)` 存在时优先取成员工作区的
  `environments.mainDirectory(defaultEnvironmentId)`（会话移入子目录/worktree 仍属于原工作区）；
  否则用 `workingDirectory.get(session)`；再回退 `session.header.cwd`；都没有时不应用覆盖。
- **可见性（restrict）**：Host 为每个 Agent 维护一份掩码，`deny` = 当前 `tools.getAll()` 中
  属于当前工作区**不可见**服务器（`visibility.isVisible` 为 false：全局禁用且无 enabled 覆盖、
  覆盖为 `disabled`，或暂停时全局禁用）的工具名（含 `mcp__<名字>__load_tools`）。工具归属用
  `mcpServerOfTool(toolName, knownServers)`：服务器名允许下划线（`foo` 与 `foo__bar` 会与
  `mcp__foo__bar__x` 前缀歧义），因此按已知服务器名（`visibility.serverNames()`：
  `mcpManager.list()` ∪ 所有 `mcp:` 覆盖名 ∪ `mcp-global.json` 名）取**最长匹配**。掩码只在
  deny 集合变化时替换（先 lift 旧限制，再按需注册新限制），
  避免无意义抖动与缓存前缀失效。
  如果某个工具定义带 `mcpServer`/`mcpServerName` 元数据（上游能力请求见
  `docs/upstream-mcp-visibility.md`），归属优先取该元数据，否则才按名字最长前缀推断。
  当本工作区所有已知 MCP 服务器都不可见且 manager 至少有一个已知服务器时，把三个共享资源
  工具（`list_mcp_resources` / `list_mcp_resource_templates` / `read_mcp_resource`）也
  加入 `deny`，避免显示只能失败的共享工具；至少有一个可见服务器时不隐藏它们，调用时仍按
  `server` 参数逐次拦截。
- **调用拦截（guard）**：插件作用域注册一个全局 `tools.guard`：
  - `exec.name` 的归属服务器对当前工作区不可见 → 返回 `{ reason, info: { name, code:
    'MCP_WORKSPACE_DISABLED' } }`；
  - 共享 MCP 资源工具（`list_mcp_resources` / `list_mcp_resource_templates` /
    `read_mcp_resource`）的 `server` 参数指向不可见的服务器 → 同样拒绝（其名字不按服务器
    命名空间隔离，只能按参数拦截；可见性上不隐藏它们，避免影响其他工作区的可见服务器）。
- **同步时机**：启动时对 `agents.list()` 中已有 Agent 建立掩码；`agent/created` 同步新
  Agent；`agent/disposed` 解除；`tools/change`、`mcp-manager/status`、`domain/changed
  (workspace)` 重算全部 Agent；`session/event` 的 `workspace-root/change` 重算该会话 Agent；
  覆盖写入/prune、生命周期 `run`/`decide` 之后由 `onChanged`/生命周期包装重算。`tools/change`
  由我们自己的 `restrict`/lift 也会触发，用 `applying` 重入计数忽略自身回声；监听器全部
  try/catch，绝不让异常影响其他插件的工具注册或 Agent 创建。
- **暂停**：`lifecycle.isPaused(root)` 为真时覆盖视为不存在，可见性等于逻辑全局开关：
  全局启用时可见（不建立掩码、guard 不拒绝）；全局禁用时仍隐藏并拒绝。暂停工作区的 enabled
  覆盖也不计入 `enabledWorkspaces`/`mountDesired`。`restore=true` 或放弃（purge）后通过
  生命周期包装的 `syncMcpState` 重新同步掩码与挂载。
- **能力检测与降级**：动态 `ctx.inject(['tools'], ...)` 等待 `tools` 服务（缺失 → 状态
  `no-tools`）；`workingDirectory` 缺失 → `no-working-directory`；无事件缝隙 → `no-events`；
  注册 guard 抛错 → `unsupported`；未加载前 `not-loaded`。`enforcement.available=false` 时
  面板显示横幅并禁用所有工作区开关（保留全局开关），不提供不生效的开关。
- **已知运行期边界**：
  - `toolLoading: on-demand` 已经加载进 Agent 自身作用域的工具不受 `restrict` 过滤；
    调用仍被 guard 拒绝；加载器 `mcp__<名字>__load_tools` 会被隐藏以阻止继续加载。PTC 模式
    程序在开始时绑定工具，效果相同。
  - 可见性掩码需要枚举已注册的 MCP 工具名（`tools.getAll()` 无 scope）。只挂载 PTC 根且
    `getAll()` 只返回 `run_code` 的部署里，Host 无法列出 MCP 工具名，掩码为空（可见性无法
    隐藏），但 guard 仍按名字/前缀拒绝调用。检测到该形态（`getAll()` 仅返回 `run_code` 且
    存在已知 MCP 服务器）时，`enforcement.visibilityDegraded()` 为真，
    `McpEnforcementStatus.visibilityDegraded` 透出到面板显示降级警告，而不是声称工具清单
    已隐藏。默认 Native 根部署不受影响；这是当前官方 API 未提供“按名称枚举注册项”或
    “按前缀 deny”时的限制，已写入 README 与本节。
  - 系统提示中 MCP 服务器 instructions / 按需目录段落由官方按作用域渲染；本次拦截作用于
    工具可见性与调用，不改写官方 prompt 段落。

### 9.4 面板交互、模块页与文案

- `SkillManagerPanel` 已把共享工作区 `workspaceSel` 传给 `mcpContent(workspaceSel)`；
  `page.tsx` 现在把它传给 `McpPanel workspace=...`，`McpPanel` 再调用
  `controller.setWorkspace(workspace)` 读取/清空覆盖（切换工作区先清空旧覆盖再异步读取，
  epoch 丢弃过期响应）。
- 每行展示三部分：逻辑全局状态胶囊（全局启用/全局禁用；官方行失败时显示启动失败）、
  覆盖胶囊（工作区覆盖：启用/禁用）、生效胶囊（本工作区生效：启用/禁用）；
  row 带 `data-mcp-global`、`data-mcp-override`、`data-mcp-effective`、`data-mcp-state`
  属性便于测试与样式。统计行的“已启用/未生效”按合并后的生效状态计数。
- 行上还会显示：逻辑全局禁用但 `mountDesired` 时的“为工作区保持运行”标签（tooltip 列出
  `visibleWorkspaces`）、`mountPending` 时的“正在同步挂载状态…”、`mountError` 的失败原因、
  外部开关反馈标签。工作区规则的常驻长说明收进标题旁 `InfoTip`（`mcp.workspace.hint`），
  列表区更紧凑。执行能力降级时显示 `mcp.enforcement.degraded` 警告横幅；存在孤立覆盖时显示
  横幅与“清除孤立覆盖”按钮（保持官方就绪服务器名作为 keep 调用 prune）。
- 行操作改用共享 `EnablementSplit` + `AnchoredMenu`：
  - 生效启用：主按钮“禁用”（全局关闭并清除覆盖）；下拉 `禁用（工作区）`（写
    `disabled`）+ `禁用`（全局关闭）。
  - 生效禁用且全局停用：主按钮“启用”（全局启用并清除覆盖）；下拉 `启用`（全局）+
    `启用（工作区）`（写 `enabled`；Host 让官方行保持挂载，其他工作区仍隐藏）。
  - 生效禁用且是本工作区 `disabled`（全局仍启用）：主按钮“启用”只清除覆盖
    （`override=default`），不重写官方开关；下拉 `启用`（全局，带清除覆盖）+
    `启用（工作区）`（清除覆盖）。
  - 全局停用且本工作区 `enabled`：生效启用，主按钮“禁用”（全局关闭并清除覆盖），下拉
    `禁用（工作区）`（改 `disabled`）+ `禁用`。
  - 暂停时工作区方向置灰并说明原因，全局开关仍可用。
  - 只有真正启动本地命令（官方行当前为 off，且动作是全局启用或工作区写 `enabled`）时
    `stdio` 行才需要风险确认；清除覆盖/禁用/对已运行行操作不弹风险框。
- 性能：`visibility.states()` 一次遍历 `store.all()` 按服务器分组，避免按服务器反复扫描；
  `mcp-manager/status` 监听器仅在服务器名集合变化时重新同步掩码（工具增删仍由
  `tools/change` 驱动）。
- 模块管理页紧凑列表按 `entriesFromMcp(servers, overrides, paused, serverStates)` 显示
  生效状态（全局开关取 Host 逻辑状态）；暂停时忽略覆盖。设置对话框 MCP 段落与
  `mcp.timing.scope` 改为逻辑全局 + 工作区覆盖 + 官方挂载差异说明；新增/复用 i18n 覆盖
  状态、原因、错误横幅、暂停横幅、执行能力横幅与清除动作（中英文键一致，测试校验字典）。
- 技能 provider 与技能 catalog 重建循环跳过名字含冒号的共享存储记录（`agent:`、`rule:`、
  `mcp:`），否则技能注册表会因非法技能名拒绝整个 provider 观察结果，且技能列表会为这些
  记录重建无效的技能行。

## 10. 测试与验收

- `tests/mcp.unit.test.mjs`：官方表单转换、JSON 语法/语义/保留字段/凭据规则、示例、格式化、
  共享引用、控制器流/变更/冲突/探测/重启/不可用/刷新/释放；新增工作区覆盖加载/切换丢弃过期
  响应、写入/清除/拒绝、官方列表就绪与变化后的 prune、`available:false` 后重置并重新清理。
- `tests/mcp.render.test.mjs`：列表（状态/运行时/继承/不可读/空态/错误横幅）、编辑器默认
  JSON、凭据槽位、问题列表、风险与删除对话框、JSON/表单转换和保存参数、本地命令风险拦截、
  保留字段提示、列表启停风险确认；新增三态展示（含暂停忽略覆盖、执行能力不可用横幅、遗留
  `enabled` 未生效）、主按钮只清覆盖、caret 写工作区禁用、`entriesFromMcp` 合并状态。
- `tests/mcp.workspace.test.mjs`：共享键/工具归属/四态合并矩阵；运行期逐 Agent 掩码与
  guard（全局禁用无覆盖全工作区隐藏、全局禁用 + 目标工作区启用只在目标区可见、暂停忽略
  覆盖但保留全局禁用、最长前缀归属、共享资源工具 server 参数、`tools/change` 重入与工具
  增删、会话目录变化、dispose/agent disposal 解除、工作区成员关系优先、子代理祖先工作区
  回退）；覆盖与全局路由（读写/清除/校验/暂停 409/默认工作区/`/mcp-global`/states/
  `visibleWorkspaces`/prune 只清 `mcp:` 并忘掉逻辑全局/`removeRecord` 保留生命周期记账/
  非法键不猜/loopback 403）；挂载对账（逻辑全局禁用 + 工作区启用 → 官方行开启；清除最后
  启用覆盖 → 官方行关闭；初始逻辑状态从官方行取得；外部官方开关作为逻辑全局变更；外部
  关闭后仍为启用工作区重新挂载）；只有 MCP 覆盖的工作区进入生命周期并可恢复/清理；
  技能 provider 与 catalog 忽略命名空间记录；`mcpRowActions` 各状态/暂停/不可写分支。
- 优化补测：共享资源工具在无可见服务器时隐藏；PTC-only 注册表报告
  `visibilityDegraded` 且 guard 仍拦截；`McpGlobalStore` 持久化/损坏与超限回退/并发写入
  串行化；挂载对账的拒绝重试与预算耗尽、多行按 revision 顺序切换、外部开关反馈标签、
  不可读行保留覆盖、从未见过的服务器作为孤项不自动删除；路由 `orphans` 仅在官方行完整时
  返回并合并 `mountStatus`；面板孤立覆盖横幅/清除交互、保持运行与挂载状态标签、降级横幅。
- 临时 profile 烟测脚本：`scripts/smoke-mcp-workspace.mjs`（`DSH_CLI=...` 或 PATH 中的
  `dsh`）创建临时 `DSH_HOME`，从默认 `web` 模板生成 profile，安装当前 worktree 插件并
  检查 `--dump-config` 包含本插件与 `mcp-manager`/`connectors` 行；不会改动用户真实 profile。
- `tests/unit.test.mjs` 路由挂载检查纳入新路由；`tests/render.test.mjs` 缩略列表
  `entriesFromMcp` 新签名向后兼容。删除了旧的 `mcp.e2e`、`mcp.runtime` 套件（0.8.0）。
- 验收命令：`npm run verify`（typecheck → build → tests），全部测试通过（见本次提交输出）。
- 预览：`scripts/preview/build-mcp-preview.mjs` 以真实组件 + ready 快照桩控制器渲染静态页。

## 11. 限制与待办

- 官方 `connectors.saveServer` 只接受 `ServerDraft`：`toolLoading`、超时、`reconnect`、OAuth
  `credentialKey` 等非表单字段不能本页面修改/新建时设置；本页面不绕过官方接口。
- 无法读取的官方行（缺 `serverName`、未知 transport、含 `__jsExpr`）在列表中只读；
  需要到 profile 配置中处理（删除/启停由本页面不提供），也不能写入工作区覆盖。
- 跨行的不可读配置无法用于共享凭据引用检查，官方 Host 仍会拒绝并在横幅显示；
  OAuth 凭据键的唯一性由官方 MCP 管理器在启用时校验（本页不再提前拦截，与官方页一致）。
- 官方 Connectors 的“导入 Codex / Claude Code 配置”能力未在本页面提供；可在官方页使用。
- 旧 `mcp.json` 不迁移；旧 `overrides.json` 中的 `mcp:` 记录会被重新读取（见 9.1）。
- **允许插件与官方不一致**：官方行开关作为挂载位由 Host 自动对齐，官方 Connectors 页
  可能与插件显示的全局状态不同；外部官方开关变更会被视为逻辑全局变更，但只要仍有启用
  工作区，官方行会被保持挂载（在官方页“关掉”不会让启用该服务器的工作区失效，请在本插件
  面板切换全局状态）。若上游 Connectors / MCP 管理器将来提供工作区维度或独立挂载能力，
  可去掉自动改官方行开关的补丁逻辑。
- 按需加载已加载工具、PTC-only 根下可见性枚举的限制见 9.3；调用拦截始终生效。
- 同名工具归属仍依赖名字前缀；上游能力请求见 `docs/upstream-mcp-visibility.md`。
- 服务器 instructions / 按需目录段落仍由官方按全局服务器集合渲染；本插件只控制工具可见
  性与调用拦截，不改写官方 prompt 段落。
