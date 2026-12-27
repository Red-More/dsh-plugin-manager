# MCP 模块 · 官方连接器同步入口（设计与实施记录）

> 状态：**已实现**（0.8.0）。
>
> 依据：本机运行的 DeepSeek Harness **0.4.0-rc.1（Desktop）** 源码与文档。
> 旧版（0.5.0–0.7.0）的自建 MCP 存储、工作区级覆盖与 Host 运行时已全部移除；
> 本文档记录当前实现，旧方案不再适用。

## 1. 范围与边界

本插件的 **MCP 标签页**是官方 Connectors 配置的第二个浏览器入口，不是第二套后端：

- **唯一数据源**：profile 中 `@deepseek-ai/dsh-mcp-manager/server` 的服务器行。
- **唯一写入路径**：官方 `connectors` Remote（`saveServer` / `removeServer` /
  `setServerEnabled`），以及官方插件管理器对行开关的切换；官方 `mcpManager` Remote 负责
  `watch` 运行状态、`probe` 连接测试与 `restart` 重启。
- **前端只做转换**：JSON ↔ 官方 `ServerDraft`、校验、视图切换都在浏览器端完成。
  不新增 Host 路由，不写 `mcp.json`，不保存工作区级 MCP 覆盖，不启动/隐藏 MCP 服务器。
- **与官方页双向实时同步**：两边订阅同一 `watchServers` 流；任一侧保存、启停或删除，
  另一侧在流推送后更新。官方 `mcpManager.watch` 提供与官方页一致的运行状态。
- **官方连接器组件不在列表内**（飞书、企微、钉钉、腾讯会议、Notion、腾讯文档、Linear 等）：
  它们由各自 Host 行注册，不是服务器行。
- **旧数据不自动迁移**：旧版本 `~/.dsh/dsh-plugin-manager/mcp.json` 和 `mcp:` 覆盖不再读取；
  需要在官方连接器中重新添加服务器行。

### 依赖的官方契约（DSH 0.4.0-rc.1）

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
| `src/client/mcp-controller.ts` | `McpSyncController`：`watchServers`/`mcpManager.watch` 流订阅；save/remove/setEnabled/probe/restart；RemoteResult 归一化、冲突重开流、运行时状态、探针取消、快照订阅（`useSyncExternalStore`）。 |
| `src/client/mcp-remotes.ts` | 等待 `remote:connectors` + `remote:mcpManager` 服务并绑定共享控制器；服务缺失时不附着，卸载时释放注入与流。 |
| `src/client/components/mcp-editor.tsx` | 默认 JSON / 表单双模式编辑器；实时校验；凭据值输入；JSON↔表单转换；保存、风险确认、删除确认、探测/重启；外部变化冲突处理。 |
| `src/client/mcp-panel.tsx` | MCP 标签列表、同步状态/错误横幅、行操作（启停、风险确认、编辑入口）。 |
| `src/client/components/mcp-dialogs.tsx` | 本地命令风险确认与删除确认对话框。 |
| `src/client/mcp-view.ts` | 纯视图辅助：运行状态摘要、目标摘要、行签名、保留字段名等。 |
| `src/client/index.tsx` | 创建共享控制器；调用 `bindMcpRemotes` 等待并绑定官方 Remote；传给页面与模块设置页。 |
| `src/client/page.tsx` | 保留 MCP 标签；MCP 对话框旧接线全部移除；`mcpContent` 渲染新面板。 |
| `src/client/components/module-settings.tsx` | 模块管理页：MCP 紧凑列表改为订阅官方服务器流；`modules.mcp` 只控制本插件 MCP 标签入口。 |
| `src/shared/constants.ts` | 删除 `/mcp/*` 路由；保留技能/子智能体/规则路由。 |
| Host | 删除 `src/host/mcp/**` 及 Host 中的 MCP 接线；保留技能、子智能体、规则与生命周期逻辑。 |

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
  不影响官方 Connectors 页、官方 MCP 服务器运行或 profile 配置。
- 模块管理页 MCP 紧凑列表从共享控制器快照读取（`entriesFromMcp(servers)`），实时反映
  官方流；控制器不可用/流错误时显示对应错误状态。
- 设置对话框的 MCP 段落更新为“MCP 数据同步”与“全局配置”说明（不再讲工作区层级）。

## 8. 旧后端移除清单

- 删除 `src/host/mcp/**`（catalog/profile/resolve/routes/runtime/store/profile-write）以及
  `src/shared/mcp-constants.ts`。
- `src/host/index.ts` 移除 MCP 存储、覆盖、目录、运行时、路由、生命周期 MCP 钩子与
  `mcpRuntime.reconcile()`；保留技能/子智能体/规则与生命周期。
- `src/host/cordis.ts` 移除仅 MCP 使用的 configEditor、mcpClientHost、mcpManager、connectors、
  tools 访问器与类型；保留 agents、workingDirectory、systemPrompt/runtime context 等。
- `src/shared/constants.ts` 移除 7 条 `/mcp/*` 路由；客户端删除 `mcp-api.ts` 与旧 MCP 组件
  （`mcp-card`、`mcp-form-dialog`、`mcp-group`、`mcp-risk`）。
- 旧 `~/.dsh/dsh-plugin-manager/mcp.json` 与 `mcp:` 覆盖不再读取/写入；不自动迁移。

## 9. 测试与验收

- `tests/mcp.unit.test.mjs`（26 项）：官方表单转换、JSON 语法/语义/保留字段/凭据规则、
  示例、格式化、共享引用、控制器流/变更/冲突/探测/重启/不可用/刷新/释放。
- `tests/mcp.render.test.mjs`（18 项）：列表（状态/运行时/继承/不可读/空态/错误横幅）、
  编辑器默认 JSON、凭据槽位、问题列表、风险与删除对话框、JSON/表单转换和保存参数、
  本地命令风险拦截、保留字段提示、列表启停风险确认。
- 更新 `tests/unit.test.mjs`（路由仍需覆盖，移除 `/mcp/*`）、`tests/render.test.mjs`
  （四模块开关、`entriesFromMcp` 新形态）；删除 `mcp.e2e`、`mcp.runtime` 旧套件。
- 验收命令：`npm run verify`（typecheck → build → tests），全部 289 项测试通过。
- 预览：`scripts/preview/build-mcp-preview.mjs` 以真实组件 + ready 快照桩控制器渲染静态页。

## 10. 限制与待办

- 官方 `connectors.saveServer` 只接受 `ServerDraft`：`toolLoading`、超时、`reconnect`、OAuth
  `credentialKey` 等非表单字段不能本页面修改/新建时设置；本页面不绕过官方接口。
- 无法读取的官方行（缺 `serverName`、未知 transport、含 `__jsExpr`）在列表中只读；
  需要到 profile 配置中处理（删除/启停由本页面不提供）。
- 跨行的不可读配置无法用于共享凭据引用检查，官方 Host 仍会拒绝并在横幅显示；
  OAuth 凭据键的唯一性由官方 MCP 管理器在启用时校验（本页不再提前拦截，与官方页一致）。
- 官方 Connectors 的“导入 Codex / Claude Code 配置”能力未在本页面提供；可在官方页使用。
- 旧 `mcp.json` 不迁移。
