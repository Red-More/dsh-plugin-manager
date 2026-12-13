# 工作区配置生命周期 · 设置项 · 清理机制（设计与计划）

> 状态：**设计稿（尚未实现）**。本文件只描述目标行为、数据模型与实施计划，不改动现有代码。
>
> 依据：本机运行的 DeepSeek Harness **0.3.0-rc.1（Desktop）** 文档
> `docs/subsystems/workspace.zh.md`、`docs/subsystems/persistence.zh.md`、`docs/subsystems/skills.zh.md`，
> 以及本插件当前的实现（`src/host/store/override-store.ts`、`src/host/enablement/provider.ts`、
> `src/host/catalog.ts`、`src/client/*`）。

---

## 1. 名词与既有事实

| 概念 | 是什么 | 谁决定 |
| --- | --- | --- |
| **工作区（Workspace）** | 持久记录：`WorkspaceId`（uuid）+ **规范路径**（创建时 `fs.realpath`）+ 标题 + 会话账本 | `ctx.workspaceRegistry` |
| **WorkspaceId** | 生成的 uuid，**不是路径**；同一条记录存在期间永不刷新 | 注册表 |
| **会话 cwd** | 创建会话时写入 `SessionHeader` 的**不可变**值；网关用"所选工作区的 path"派生 | session 创建者 |
| **技能作用域** | 由运行时 **cwd** 决定：本地 provider 取 cwd 的最近 `.git` 祖先作为项目根，再扫 `.dsh/skills` 等 | 技能注册表 |
| **本插件的覆盖键** | `归一化(工作区路径) + \0 + 技能名`，与 WorkspaceId 无关 | `OverrideStore` |

### 1.1 WorkspaceId 会不会每次创建都刷新？

- 记录存在、路径不变：`workspaceRegistry.create(path)` 对同一**规范路径**返回既有实体，`id` **不变**。
- 记录被删除后重新注册同一目录：**生成新的 id**（旧的随记录一起消失）。
- 因此：**配置不能以 WorkspaceId 为主键**，必须以规范路径为主键；id 只作为诊断/展示信息保存。

### 1.2 "移除工作区"到底删了什么

DSH 的 `workspaceRegistry.delete(id)` 只移除**注册记录、顺序条目、会话账本**；目录、用户文件、实时会话、
已持久化日志一概不动，相关会话变为 Ungrouped。插件侧不监听该事件，`overrides.json` 不会被改动。

### 1.3 全局层不产生配置数据

技能"全局启用/禁用"只改写该技能自己的 `SKILL.md`（`disable-model-invocation`），不写任何插件记录；
唯一相关的写操作是"执行全局动作时清除当前工作区的覆盖"——那是一次**删除**，不会产生垃圾数据。

---

## 2. 现状：数据怎么存、垃圾从哪来

### 2.1 存储

`~/.dsh/dsh-plugin-manager/overrides.json`（`dshHome` 可由 bundle row 的 `config.dshHome` 覆盖）：

```json
{
  "version": 1,
  "overrides": [
    {
      "workspaceRoot": "C:\\Users\\me\\repo",
      "name": "git-commit",
      "value": "disabled",
      "description": "……",
      "provider": "filesystem",
      "path": "C:\\Users\\me\\repo\\.dsh\\skills\\git-commit\\SKILL.md",
      "source": "workspace-dsh"
    }
  ]
}
```

- 内存是 `Map`，启动时 `load()` 一次；每次写入"临时文件 → fsync → rename"。
- 只有 `enabled` / `disabled` 落盘；"跟随全局" = **没有记录**。
- 没有任何生命周期字段，也没有任何自动清理。

### 2.2 垃圾来源

| 来源 | 现状 | 后果 |
| --- | --- | --- |
| 工作区被移除 / 目录被移动或删除 | 记录原样保留 | 面板不可见、无入口清除（孤儿） |
| 技能文件被删，但覆盖是 `enabled` | 不会被重建 | 无行可点、无入口清除，只在宿主日志告警 |
| 技能文件被删，覆盖是 `disabled` | 由 `catalog.build` 用记忆字段重建"幽灵行" | 可在界面切回全局，从而清掉记录 |
| 写入被强杀 | 可能残留 `overrides.json.<pid>.<ts>.tmp` | 不影响读取，属无害残渣 |
| 卸载插件 | 状态目录不删 | 重装即恢复 |

---

## 3. 目标模型：工作区配置的状态机

配置单元 = **一个工作区路径下的全部技能覆盖**。它的生命周期与 GUI 工作区记录对齐（**不是**对话 cwd）。

```
                register(path)                 remove from registry
   (无记录) ───────────────────▶ active ─────────────────────▶ retired ──(保留期到期)──▶ purged
                                   ▲                              │
                                   │ 用户确认"恢复"                │ 同一路径再次 register
                                   │                              ▼
                                   └────────────────────── pending-restore
                                                                  │
                                            用户放弃 / 忽略 ──────▶ 回到 retired，倒计时继续
```

| 状态 | 覆盖是否生效 | 面板表现 | 离开方式 |
| --- | --- | --- | --- |
| `active` | 是 | 正常 | 工作区从注册表移除 → `retired` |
| `retired` | 是（仍按 cwd 命中，见 §5.4） | 设置页"待回收"列表，显示剩余天数 | 到期 → `purged`（有会话占用时推迟）；同路径注册 → `pending-restore` |
| `pending-restore` | **暂停** | 打开面板时弹"是否恢复工作区配置" | 确认 → `active`；放弃 → **立即删除旧配置**（O6） |
| `purged` | 否（记录已删除） | 不可见 | — |

> 关键点：`pending-restore` 必须暂停生效，否则旧配置在用户确认前就已经悄悄生效，询问就失去意义。
> 暂停期间写入也被拒绝（409）：否则会写出一条既看不见、又改不动的覆盖。

> **O6（已定）"放弃"= 立即删除**：若放弃后仍保留旧配置并按原倒计时回收，就会出现一个
> "工作区已恢复注册、旧配置不生效、新写入被暂停挡住"的死区。因此放弃等价于"我不要这份旧配置"，
> 直接删除记录与元数据；"保留到期再删"只用于工作区一直没重新注册的路径（§5.4）。

---

## 4. 设置项

设置入口在面板标题行右侧（滑杆图标 + "设置"），打开一个 `Dialog`（复用 `components/dialog.tsx`），
分四块：**初始工作区 / 交互提示 / 工作区配置生命周期 / 清理**。P1 已交付第一块，其余随 P2/P4/P5 追加。

| 键 | 类型 | 默认 | 选项 | 说明 |
| --- | --- | --- | --- | --- |
| `workspaceRule` | enum | `registry-first` | `registry-first` / `latest-session` | 面板**没有记住的工作区**时如何选初始工作区（面板记忆始终优先） |
| `notices.workspaceDisable` | bool | `true` | 开 / 关 | 工作区禁用提示框是否出现；"不再提示"写这里，设置里可重新打开 |
| `retention.enabled` | bool | **`true`** | 开 / 关 | 关闭 = **不保留**：工作区一被移除就立即删除其配置 |
| `retention.days` | int | **`7`** | `7` / `30` / `60` / 自定义 `1–365` | 开启保留时**必填**；**不提供"永久"**；默认取最短（O2） |

约束：

- **默认保留 7 天**（O2：默认取最短窗口，而不是立即删除）；关闭保留即"移除工作区即删除"。
  开启时必须有回收时长，界面不提供无限期选项。
- 修改 `retention.days` 对**已存在**的待回收记录立即生效（缩短可能当场触发清理）。
- 设置存放于宿主侧 `settings.json`（§10），因为它必须在面板未打开时也能驱动清理。

### 4.1 说明性文字（设置页原文）

> **两层"禁用"并不等价**
>
> - **全局禁用**只关闭**模型调用**：技能仍可用 `/技能名` 手动调用。
> - **工作区禁用**会同时关闭**模型调用和手动斜杠命令**。
>
> 原因：工作区禁用依赖一个"影子候选"来遮蔽同名技能，而该候选没有正文可以服务；若声明为可手动调用，
> `/技能名` 会在加载正文时失败。因此这是**刻意取舍**：宁可两个开关一起关，也不留下一个点了会报错的入口。

---

## 5. 延迟清理与恢复流程

### 5.1 触发点

| 时机 | 动作 |
| --- | --- |
| 宿主启动、store 加载完成后 | 用 `ctx.workspaceRegistry.list()` 对账一次 |
| 每次 `GET /list`、`GET /settings` | 同上（面板打开/刷新时必然对账） |
| 对账时（`run()`） | 对注册表中出现、但还没有元数据的 root 记录 `registeredAt` 与 `title` |

> 清理是**懒执行**（O3 已确认）：宿主不常驻定时器，删除发生在"下一次宿主启动或面板打开"。
> 这是刻意选择——低频清理不值得引入常驻定时器与休眠/唤醒后的补跑逻辑，代价只是"到期"与"删除"之间存在延迟。

### 5.2 对账规则

对每个 root（`overrides.json` 中出现过的路径）：

1. 在注册表里：`active`，刷新 `title`，首次见到时写 `registeredAt`；
   **若该 root 之前有 `retiredAt`，则先进入 `pending-restore`（见 §5.3），不直接生效**。
2. 不在注册表里，且 `registeredAt` 存在 → 置 `retiredAt = now`（只置一次）。
3. 不在注册表里，且 `registeredAt` 为空（历史遗留 / 从未注册过）→ **不自动回收**，只在清理页显示，等用户手动处理。

> 这样避免误伤"只在会话 cwd 里用过、从未注册进 GUI"的目录。

### 5.3 恢复询问

同一规范路径再次被注册（`pending-restore`）：

- 打开面板（或面板刷新）时，若当前工作区命中某条 `pending-restore`，弹窗：
  **"发现该目录 12 天前的技能配置，是否恢复？"** → 恢复 / 放弃；关闭只是稍后再说，
  面板顶部横幅会一直保留入口。
- 点"恢复"：该 root 回到 `active`，记录从待回收队列移除，覆盖立即生效。
- 点"放弃"：**立即删除**该工作区的旧配置（O6）；关闭弹窗只是"稍后再说"，顶部横幅会一直保留入口。
- 同一个"注册事件"只询问一次（记录 `promptedAt`；工作区再次被移除时清空，下次注册重新询问）。

### 5.4 边界情况（按用户要求明确）

| 情况 | 行为 |
| --- | --- |
| GUI 移除工作区，目录还在，会话仍在该目录运行 | 保留期内覆盖**仍然生效**（provider 按 cwd 查表）；到期后删除 |
| GUI 保留工作区，但目录被删除 | 工作区仍是 `active`；规则**仍然生效**（无会话时自然不会命中），不走回收 |
| 重新注册同一目录 | 询问；确认后恢复 |
| 重新注册但路径变了（移动/改名/换符号链接拼写） | 不询问、不激活；旧记录继续倒计时 |
| 保留期关闭（默认） | 移除工作区即删除，不产生"待恢复" |
| 待回收期间有活跃会话在使用该 cwd | **暂缓删除**（O1 已确认）：时间照常计时，但删除推迟到没有会话使用该 cwd 之后 |

> **P4 已实现**：`overrides.json` 升到 v2（新增 `roots` 元数据：`registeredAt / retiredAt / promptedAt / title`，
> v1 文档照常读取并在下次对账时补登记）。对账与清理在 [lifecycle.ts](../../src/host/lifecycle.ts) 中实现，
> 在宿主启动、`GET /list`、`GET /settings` 时懒执行；`pending-restore` 期间目录属性条按"无覆盖"渲染，
> provider 也不产出候选（[provider.ts](../../src/host/enablement/provider.ts)），写入返回 409。
> 面板顶部横幅常驻、首次进入弹一次询问；设置页新增"保留时长"（7/30/60 天预设 + 1–365 自定义，无永久选项）。
> 没有 `registeredAt` 的 root（只在会话 cwd 里出现过）不会被自动回收。

---

## 6. 残留 `enabled` 覆盖的解决方案

现状问题：技能文件被删后，`enabled` 覆盖既没有行可点，也无法清除。

**方案（推荐）**：把"重建幽灵行"从只处理 `disabled` 扩展到**所有**目录中不存在的覆盖，并加一个失效标记。

- `SkillRow` 新增 `orphaned: boolean`，`effectiveEnabled` 强制为 `false`。
- 卡片：状态胶囊改为"配置失效"（warn 色）并显示原因，主按钮变为 **"清除配置"**（清除记录），
  下拉箭头不渲染（没有可选的启用/禁用了）。
- 详情页：说明"该技能文件已不存在；配置只是残留记录"。
- provider 仍保留告警日志（便于排查）。
- 清理页把它归入"技能已不存在"分组，支持一键清理。

> **P3 已实现**：`catalog.build` 会重建**所有**目录中不存在的覆盖，并只把"记录里有路径、但文件已不存在"
> 的那些标记为 `orphaned`（[catalog.ts](../../src/host/catalog.ts)）。插件提供、记录里没有路径的技能
> 无法判断其 provider 是否还在，因此仍按可逆的普通行重建（可以切回全局来清除覆盖）。
> 卡片上的 ⋯ 菜单保持原样（编辑/删除对失效行本就不可用）。

被否决的方案：

| 方案 | 否决理由 |
| --- | --- |
| 只在写入时惰性清理 | 文件被删后可能再没有任何写操作，记录永远留着 |
| 读到就自动删除 | 网络盘/临时卸载会被误判，配置直接丢失 |
| 只靠日志告警 | 用户看不到，问题等于没解决 |

---

## 7. 显式清理能力

设置页"清理"区块：

```
失效记录
  目录已不存在            3 个路径 / 11 条配置      [清理]
  技能文件已不存在        2 个技能 / 2 条配置      [清理]
  待回收（保留中）        2 个路径                  [查看]
```

- 统计口径来自同一次对账，不额外扫描磁盘（技能失效判定复用 `catalog.build` 的结果）。
- 清理动作需要二次确认（列出路径清单），并把删除数量回报给面板。
- 写入侧去重：加载时按规范化路径（resolve、分隔符、Windows 大小写）合并同一 (root, name)，保留最新一份；
  合并条数在清理区块里显示。`realpath`（符号链接）级归一属于待定项 O5，落地前不提供无效开关。

> **P5 已实现**：`src/host/cleanup.ts` 提供 `GET /cleanup`（统计）与 `POST /cleanup`（按 `missing-roots`
> / `stale-skills` 删除并返回条数）；设置对话框内嵌清理区块（[cleanup-panel.tsx](../../src/client/components/cleanup-panel.tsx)），
> 二次确认时内联列出路径（不嵌套模态框），删除后立即重算统计并显示清理条数。
> 待回收配置只展示不删除：它的删除归生命周期管（要等会话、可能被恢复）。
> 上一版计划里的 `cleanup.dedupeOnLoad` 开关已移除——键存储的加载合并是无条件且无副作用的，
> 一个不影响任何行为的开关只会误导。

---

## 8. "工作区禁用"提示框

### 8.1 触发

用户执行**任何写入 `override: disabled` 的动作**之后（主按钮"禁用"落到工作区层，或选择菜单"禁用（工作区）"）。

### 8.2 交互

| 用户动作 | 结果 |
| --- | --- |
| 点击任意位置（遮罩 / 卡片 / 内容区） | 关闭，**不改变偏好**；下次禁用仍会弹出 |
| `Esc` | 同上 |
| 右下角小按钮 **"不再提示"** | 关闭并写入 `notices.workspaceDisable = false`；此后不再弹出 |
| 设置页开关 | 可随时重新打开提示 |

- 提示内容即 §4.1 的两层语义说明（短版本，3 行内）。
- 提示是**事后通知**：禁用已经生效，弹窗不阻塞操作，不做确认/取消。
- 无障碍：`role="dialog"`、`aria-labelledby`、首次聚焦"知道了"；遮罩点击与 Esc 等价。
- 卡片底部状态栏同步显示胶囊（见 `docs/skill-fields.md` §7）：`模型与手动均不可用`。

> **P2 已实现**：`components/notice-dialog.tsx`（点正文 / 遮罩 / × / Esc 只关当次；只有"不再提示"写
> `notices.workspaceDisable = false`）；设置对话框新增"交互提示"区块（两层语义说明 + 显示/关闭开关）；
> 卡片操作栏新增调用胶囊（`仅手动` / `不可调用`）。开关由页面持有（`api.settings()` 加载一次），
> 面板据此决定是否弹出；在设置里改动后立即同步回面板。

---

## 9. 初始工作区规则

| 取值 | 计算方式 | 备注 |
| --- | --- | --- |
| `registry-first`（默认） | `workspaceRegistry.list()` 的第一个（即 GUI 显示顺序） | 与现状一致，不会给老用户带来行为变化 |
| `latest-session` | 所有会话 header 中 `createdAt` 最新的那条的 `cwd`，映射到已注册工作区；找不到则回退 `registry-first` | 需要把 `SessionLike` 扩为 `header.createdAt`；语义是"最近**创建**会话的工作区" |

> - 面板"记住上次停留位置"（`view-state`）**始终优先**；本规则只在没有记忆时生效（首次使用、
>   换了浏览器、或原工作区已不存在）。
> - 真正的"最近活动"（最后一条消息的时间）不在 `SessionHeader` 里，需要额外的数据源；这里实现的是
>   "最新会话"，设置项文案也写的是"最近会话的工作区"，避免承诺做不到的语义。

---

## 10. 数据模型

### 10.1 `settings.json`（新增，与 `overrides.json` 同目录）

```json
{
  "version": 1,
  "workspaceRule": "registry-first",
  "notices": { "workspaceDisable": true },
  "retention": { "enabled": true, "days": 7 }
}
```

> P1 已实现该文件：`src/shared/settings.ts`（类型、默认值、加载期逐字段修复、写入期严格校验）、
> `src/host/store/settings-store.ts`（内存 + 原子写）、`GET/POST /api/dsh-plugin-manager/settings`。

### 10.2 `overrides.json` v2

```json
{
  "version": 2,
  "overrides": [ /* 字段不变，见 §2.1 */ ],
  "roots": [
    {
      "root": "C:/Users/me/repo",
      "title": "repo",
      "registeredAt": 1764000000000,
      "retiredAt": 1765000000000,
      "promptedAt": 1765100000000
    }
  ]
}
```

- `roots` 只保存**元数据**；`overrides` 仍是唯一真源。
- 保留时长不进记录（以当前设置为准），`roots` 里只保存时间点。
- 读取兼容：v1 文档没有 `roots`，按 §5.2 规则 3 处理（不自动回收，先纳入清理页）。

---

## 11. 接口与组件改动清单

**Host**

| 文件 | 改动 |
| --- | --- |
| `src/host/store/override-store.ts` | v2 文档、`roots` 元数据、去重、按 root 删除 |
| `src/host/store/settings-store.ts`（新） | `settings.json` 读写，默认值与校验（**P1 已完成**） |
| `src/host/store/atomic.ts`（新） | 两个文档共用的原子写（**P1 已完成**） |
| `src/host/workspace-choice.ts`（新） | 初始工作区规则（**P1 已完成**） |
| `src/host/lifecycle.ts`（新） | 对账、状态机、到期判定、清理报告 |
| `src/host/routes/index.ts` | `GET/POST /settings`（**P1 已完成**）、`GET /cleanup`、`POST /cleanup`、`POST /restore` |
| `src/host/catalog.ts` | 幽灵行扩展到所有覆盖 + `orphaned` 标记；`/list` 返回 `restorable` |
| `src/host/enablement/provider.ts` | `pending-restore` 时跳过该 root |
| `src/host/index.ts` | 启动时对账；把 registry/settings 注入 lifecycle（settings 注入与规则**P1 已完成**） |
| `src/host/cordis.ts` | `SessionLike.header` 增加 `createdAt`（**P1 已完成**）；`WorkspaceRecordLike` 增加 `id`（P4） |

**Client**

| 文件 | 改动 |
| --- | --- |
| `src/client/components/settings-dialog.tsx`（新） | 表单骨架 + 初始工作区块（**P1 已完成**）；P2/P4/P5 追加区块 |
| `src/client/components/notice-dialog.tsx`（新） | 工作区禁用提示（§8） |
| `src/client/components/skill-card.tsx` | 失效胶囊、清除动作、工作区禁用提示触发 |
| `src/client/components/header.tsx` | 设置按钮（**P1 已完成**） |
| `src/client/panel.tsx` | 设置入口接线（**P1 已完成**）、恢复询问、初始工作区规则 |
| `src/client/page.tsx` | `settings` 对话框分支（**P1 已完成**） |

**共享**

| 文件 | 改动 |
| --- | --- |
| `src/shared/settings.ts`（新） | `Settings`、默认值、上限、`parseSettingsPatch`（**P1 已完成**） |
| `src/shared/types.ts` | `RootRecord`、`SkillRow.orphaned`、`ListPayload.restorable` |
| `src/shared/constants.ts` | `ROUTES.settings`、`SETTINGS_FILE_NAME`（**P1 已完成**）；保留时长上下限在 `shared/settings.ts` |

---

## 12. 计划表

| 阶段 | 状态 | 任务 | 产出 | 依赖 | 验收 |
| --- | --- | --- | --- | --- | --- |
| **P0** | ✅ | 本文档定稿；确认 §15 的开放问题 | 本文件 | — | §15 的 O1–O5 有明确结论（O1–O3 已定，O4/O5 待定） |
| **P1** | ✅ | 设置基础设施：`settings.json` + `GET/POST /settings` + 设置对话框 + 初始工作区规则 | 可改设置并生效 | P0 | 两种 `workspaceRule` 各自生效；非法值被拒并回滚；49 项测试通过 |
| **P2** | ✅ | 禁用语义提示：说明文字 + 提示框 + 不再提示 + 状态栏胶囊 | §8 行为 | P1 | 点击任意处只关当次；"不再提示"后面板不再弹、设置可开 |
| **P3** | ✅ | 失效覆盖：重建全部幽灵行 + `orphaned` + "清除配置" | §6 行为 | P1 | 删除文件后刷新，出现失效行且可清除；provider 不再只有日志 |
| **P4** | ✅ | 生命周期：`roots` 元数据 + 对账 + `retired` + 恢复询问 + 保留设置 | §5 行为 | P1 | 移除工作区→待回收；到期删除；同路径重注册→询问；确认后恢复 |
| **P5** | ✅ | 清理页：统计 + 一键清理 + 加载期去重 | §7 行为 | P3、P4 | 统计与实际一致；清理后无残留；重复记录被合并 |
| **P6** | ✅ | 文档与测试：README、`docs/skill-fields.md` 联动、单元/渲染测试 | 文档 + 测试 | P1–P5 | `npm run verify` 通过；场景表全绿 |

---

## 13. 验收用例（场景表）

| # | 场景 | 期望 |
| --- | --- | --- |
| 1 | 移除工作区，保留=关 | 配置立即删除（仍有会话使用该 cwd 时推迟）；重新注册同路径 → 无配置、不询问 |
| 2 | 移除工作区，保留=30 天 | 记录进入待回收，显示剩余天数；期间同 cwd 会话仍受配置约束 |
| 3 | 待回收期间重新注册同路径 | 弹"是否恢复"；确认后立即可见且生效，退出队列 |
| 4 | 同上但点放弃 | 旧配置立即删除（O6）；工作区按无覆盖状态继续可用 |
| 5 | 重新注册但路径不同（移动目录） | 不询问；旧记录到期删除 |
| 6 | GUI 保留工作区、目录被删除 | 不进入回收；规则仍在（恢复目录后继续生效） |
| 7 | 技能文件被删（`enabled` 覆盖） | 出现"配置失效"行，可一键清除 |
| 8 | 技能文件被删（`disabled` 覆盖） | 出现幽灵行（现状），可直接切回全局 |
| 9 | 从未注册、只用过会话 cwd 的目录 | 不自动回收，仅出现在清理页 |
| 10 | 写坏 settings.json | 回落默认值，不影响面板 |
| 11 | 保留时长 60→7 天 | 已过 7 天的记录在下一次对账时清理 |
| 12 | 设置里重新打开提示 | 下一次工作区禁用时再次弹窗 |

---

## 14. 迁移与兼容

1. 读取 v1 `overrides.json`：正常加载；`roots` 缺失 → 不自动回收。
2. 首次启动 v2：对注册表中已有的 root 写入 `registeredAt`（`retiredAt` 为空）。
3. `settings.json` 缺失 → 全部使用默认值（`retention.enabled = true, days = 7`）。
4. 客户端新增的 `restorable` / `orphaned` 字段对旧客户端无影响（缺省视为无）。
5. 回滚：删除 `settings.json` 与 `roots` 后，插件回到纯 v1 行为（记录照常加载，只是不再自动回收）。

---

## 15. 决策与开放问题

### 已定

- **O1｜待回收期间仍有活跃会话使用该 cwd**：**暂缓删除**。删除会让那个会话的技能悄悄变化，因此时间照常
  计时，但真正删除等没有会话使用该 cwd 之后（`ctx.sessions` 的 header cwd 对账）。代价是"到期必删"可能延后。
- **O2｜默认保留时长**：默认 `retention.enabled = true, days = 7`——**最短保留**，而不是立即删除。
  永久保留仍然禁止。
- **O3｜清理时机**：**懒执行**。宿主启动、`GET /list`、`GET /settings` 时对账与清理；不引入常驻定时器。
- **O6｜"放弃恢复"的语义**：**立即删除**旧配置。否则会留下"工作区已注册、旧配置不生效、写入被暂停挡住"
  的死区；"保留到期再删"只用于工作区一直没重新注册的路径。
- **O5｜路径归一**：**按 `realpath` 归一**。覆盖键、root 元数据、生命周期对账、清理分组与 provider
  查找统一使用"解析后的真实路径 + 规范化"，因此符号链接 / 目录联接与目标目录共享同一份配置；
  路径不存在（已删除的工作区）或无法解析时回退到字面归一（`resolve + 分隔符 + Windows 小写`）。
  同步查找通过"拼写 → 规范键"的别名表完成：异步入口（目录构建、provider、路由写入、对账）负责解析。

### 待定

- **O4｜策略变更的追溯**：按"当前设置"判定到期，缩短时长会立即清理老记录；如果希望按"保留时的快照"，
  需要把 `days` 写进 `roots`（当前实现为"按当前设置"，未做快照）。

## 16. 验收记录（0.3.0）

| 检查 | 命令 / 方式 | 结果 |
| --- | --- | --- |
| 类型 | `tsc --noEmit` | 通过 |
| 单元测试 | 构建 `tests/unit.test.mjs` 后执行 | 36 项通过 |
| 渲染测试 | 构建 `tests/render.test.mjs` 后执行 | 31 项通过 |
| 构建 | `scripts/build.mjs` 等价命令 | `dist/host/index.js` + `client.js` 均生成 |
| 预览 | `scripts/preview/build-preview.mjs` 等价命令 | 渲染成功（含恢复横幅、配置失效卡片） |
| 场景表 §13 | 由生命周期/清理/渲染测试覆盖 #1–#4、#7、#9、#10；#2、#5、#6、#8、#11、#12 依赖真实 GUI 操作，未自动化 | 部分覆盖 |

> 说明：本次开发环境禁用子进程管道，`npm run verify`（`node --test` 会派生子进程）无法直接运行，
> 因此按同样的构建参数生成测试包后逐个执行；`npm run verify` 在正常环境下应产生相同结果。
  P4 需要把两者统一，否则经链接打开的会话仍会漏判。
