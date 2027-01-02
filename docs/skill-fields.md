# Skills 字段与调用能力说明

> 用途：给卡片、属性条和**后续的技能详情页**提供一份准确的字段与语义清单。
>
> 对应代码：`src/shared/types.ts`（类型）、`src/host/enablement/resolve.ts`（两层解析）、
> `src/client/components/split-button.tsx`（状态与动作推导）。
>
> 依据：DSH 0.3.0-rc.1 的 `docs/subsystems/skills.zh.md` 与本插件实现。

---

## 1. 数据流

```
磁盘扫描 (scan-root)  ┐
                     ├─▶ mergeRows ─▶ resolveEnablement ─▶ decorateRow ─▶ ListPayload ─▶ 卡片
provider 快照 (snapshot)┘        （两层合成）        （补齐全局标志）
```

- **扫描行**（`ScanRow`）：磁盘上的事实（路径、来源、frontmatter 的两个开关）。
- **解析**（`resolveEnablement`）：把"全局层"和"工作区覆盖"合成一个有效状态，并给出"哪一层可写"。
- **渲染行**（`SkillRow`）：`ScanRow + 解析结果`，浏览器只消费这个形状。

---

## 2. 字段表

### 2.1 身份

| 字段 | 类型 | 含义 | 界面用途 |
| --- | --- | --- | --- |
| `name` | `string` | kebab-case 技能名，全局唯一（同名按 rank 去重） | 标题、`/名字` 调用 |
| `description` | `string` | frontmatter 的 `description`，已截断到 400 字符 | 卡片正文（最多两行） |
| `whenToUse` | `string \| null` | 适用场景，部分技能没有 | 详情页；搜索命中权重 2 |

### 2.2 位置

| 字段 | 类型 | 含义 | 备注 |
| --- | --- | --- | --- |
| `path` | `string \| null` | `SKILL.md` 的绝对路径 | `null` = provider 提供、无本地文件 |
| `dir` | `string \| null` | 技能包目录（扁平 `.md` 时也指向所在目录） | `null` 同上 |
| `root` | `string \| null` | 扫描时的根目录，如 `<project>/.dsh/skills` | 用于分组标题的 tooltip |
| `workspaceRoot` | `string \| null` | 工作区来源所属的**项目根**（最近 `.git` 祖先） | **不等于**面板下拉框里选中的工作区 |
| `workspaceName` | `string \| null` | 上述项目根的目录名 | 卡片"工作区"标签的 tooltip |

> 容易混淆的两个"工作区"：`SkillRow.workspaceRoot` 是**技能文件所在的目录**；
> `ListPayload.workspace` / 下拉框选中的是**当前管理的工作区**（覆盖键用它）。

### 2.3 来源

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `source` | `SkillSource` | `workspace-dsh` / `workspace-agents` / `custom` / `global-dsh` / `global-agents` / `builtin` / `extension` |
| `category` | `SkillCategory` | 由 `source` 映射：`workspace` / `global` / `builtin` / `extension`（来源筛选芯片用它） |
| `rank` | `number` | 优先级（越小越强）：项目 100/200、拓展 250、自定义 300、全局 400/500、内置 600 |
| `provider` | `string` | 提供正文的 provider 名（`filesystem`、`dsh-*` 插件、`skill-manager-overrides` 等） |
| `hasFile` | `boolean` | 是否有本地可读文件（`path !== null`） |
| `linked` | `boolean` | 路径经过符号链接（可开关，但不可编辑/删除） |

### 2.4 两层状态

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `globalModelInvocable` | `boolean` | 全局层：frontmatter 的 `disable-model-invocation` 取反 |
| `globalUserInvocable` | `boolean` | 全局层：frontmatter 的 `user-invocable`（默认 `true`） |
| `override` | `'default' \| 'enabled' \| 'disabled'` | 本工作区的覆盖；`default` = 无记录 |
| `effectiveEnabled` | `boolean` | 模型实际是否可见（见 §3） |

### 2.5 能力与标记

| 字段 | 类型 | 含义 | 界面用途 |
| --- | --- | --- | --- |
| `userOnly` | `boolean` | 模型关、手动开（"仅手动"），按有效层推导（§5） | 宿主标记；卡片用同一规则自行推导调用胶囊 |
| `fileWritable` | `boolean` | `hasFile && !linked`：可改 frontmatter | 全局动作是否可用 |
| `overrideWritable` | `boolean` | 宿主视角"能否在此工作区强制启用"（`override==='disabled' \|\| hasFile`） | 新控件已改用 `hasFile/override` 推导，字段保留兼容 |
| `reason` | `'providerBacked' \| 'noFile' \| null` | 某个方向不可用的原因（翻译后作为 tooltip 和胶囊） | 卡片提示胶囊 |
| `shadowedBy` | `string \| null` | 同名技能被更强的来源遮蔽 | "被覆盖"标签 |
| `orphaned` | `boolean` | 覆盖记录还在，但它指向的技能文件已不存在 | 状态胶囊显示"配置失效"，主按钮变为"清除配置" |

---

## 3. 四态与调用能力矩阵（核心）

面板把每行归为四种**显示状态**（`rowStateOf`）：

| 显示状态 | 判据 | 模型可见 | 手动 `/名字` | 说明 |
| --- | --- | --- | --- | --- |
| **全局启用** | `override = default` 且 `globalModelInvocable` | ✅ | ✅（除非技能自身 `user-invocable: false`） | 默认状态 |
| **全局禁用** | `override = default` 且 `!globalModelInvocable` | ❌ | ✅（同上） | 卡片应提示"仅手动可用" |
| **工作区启用** | `override = enabled` | ✅ | ✅ | 影子候选把两个开关都强制为真 |
| **工作区禁用** | `override = disabled` | ❌ | ❌ | 影子候选把两个开关都设为假，且没有正文 |

### 3.1 为什么"全局禁用"还能手动调用

全局开关只改写 `disable-model-invocation`，**不碰** `user-invocable`。所以默认情况下：
模型看不到它，但输入 `/技能名` 仍可手动加载正文。这正是"仅手动调用"标签存在的原因。

例外：技能自己写了 `user-invocable: false`（部分内置技能如此），那么全局禁用后两个入口都没有。

### 3.2 为什么"工作区禁用"连手动也关掉

工作区覆盖通过一个 rank=50 的**影子候选**遮蔽同名技能：

- `disabled` 候选：`invocation = { modelInvocable: false, userInvocable: false }`，且 `get()` 返回 `undefined`
  —— 它没有正文可服务。
- 如果声明 `userInvocable: true`，`/技能名` 会去加载正文并失败，留下一个"点了就报错"的入口。
  因此这里是**刻意取舍**：两个入口一起关。

### 3.3 两个已知副作用（需要写进详情页/文档）

1. **工作区启用会强制打开手动调用**：影子候选 `invocationOn()`，即使技能原本 `user-invocable: false`
   也会变成可手动调用。
2. **工作区禁用比全局禁用更严格**：见 §3 表格最后一行。

---

## 4. 状态与动作推导（对照代码）

`rowActions(skill, tt)`（`split-button.tsx`）由状态推出：

| 状态 | 主按钮 | 主按钮写入 | 下拉菜单 |
| --- | --- | --- | --- |
| 全局启用 / 工作区启用 | **禁用** | `{ global: false, override: 'default' }`，无文件时 `{ override: 'disabled' }` | 禁用（工作区） · 禁用 |
| 全局禁用 / 工作区禁用 | **启用** | `{ global: true, override: 'default' }`，无文件时 `{ override: 'default' }` | 启用 · 启用（工作区） |

- `writesOf()` 负责丢弃"没有可写文件却要写全局层"的写入。
- `applyCommand()` 给出乐观状态：界面在同一个提交里刷新按钮、胶囊与菜单。
- "启用工作区"对**插件提供的技能**不是写 `enabled`，而是**清除覆盖**，让原 provider 重新供给技能。

---

## 5. `userOnly` 的推导（已在 P2 修正）

早期实现只看全局层（`!row.modelInvocable && row.userInvocable`），忽略覆盖，于是：
对"仅手动"技能设置工作区启用后模型其实能用了、设置工作区禁用后手动其实不可用了，标签都还是"仅手动"。

现在宿主按**有效调用能力**推导：

```ts
const effectiveModel = override === 'enabled' ? true : override === 'disabled' ? false : row.modelInvocable
const effectiveUser  = override === 'enabled' ? true : override === 'disabled' ? false : row.userInvocable
const userOnly = !effectiveModel && effectiveUser
```

客户端不再直接渲染这个字段做标签，而是用同一规则算出"调用胶囊"（`split-button.tsx#invocationCapability`），
因此"仅手动"只在真正仅手动时出现，与 §3 矩阵严格一致。

---

## 6. 建议的属性条 / 胶囊

### 6.1 卡片

| 胶囊 | 显示条件 | 语气 | 位置 | tooltip |
| --- | --- | --- | --- | --- |
| 全局启用 / 全局禁用 / 当前工作区启用 / 当前工作区禁用 | 始终（现有状态胶囊） | 成功色 / 次要色 | 操作栏最左 | 与文案相同 |
| **仅手动**（已实现） | `!effectiveModel && effectiveUser` | 中性 | 状态胶囊右侧 | "模型不可见，仍可用 /技能名 调用" |
| **不可调用**（已实现） | `!effectiveModel && !effectiveUser` | 警告色 | 状态胶囊右侧 | "本工作区禁用后，模型与 /技能名 都无法使用" |
| 插件 | `!hasFile`（现有"插件"标签） | 中性 | 头部标签区 | provider 名 |
| 工作区 | `category === 'workspace'` | 中性 | 头部标签区 | 项目根路径 |
| 被覆盖 | `shadowedBy !== null` | 警告色 | 头部标签区 | 生效来源 |
| 配置失效（已实现） | `orphaned` | 警告色 | 状态胶囊本身 | "技能文件已不存在，只剩覆盖记录" |

布局注意：

- 操作栏宽度固定的是**右侧控件**（拆分按钮、⋯），左侧"状态胶囊 + 说明胶囊 + 原因提示"按顺序截断；
  新增胶囊要放在**状态胶囊之后、原因提示之前**，并允许被省略号截断。
- 头部标签区已经可能出现 4 个标签，新增"文件缺失"前应先合并"插件/工作区"这类弱信息。
- P2 已把原头部的"仅手动调用"标签合并进这个胶囊（`row.userOnlyTag` 现在就是胶囊文案 `仅手动`），
  头部标签区只剩"被覆盖 / 工作区 / 插件"。
- 失效行（`orphaned`）不显示调用胶囊，也没有下拉箭头：只剩"清除配置"一个动作。

卡片视觉层级（浅色主题）：启用态卡片使用内容层表面色（纯白）并带柔和投影，禁用态
使用更浅的中性灰（约 `#F5F5F5`），使内容卡片比导航侧栏更轻；状态筛选为「全部」时，
每个来源组内默认把启用项排在前面、禁用项排在后面，同状态内保持原有相关性/字母序。
排序只作用于前端展示，不改动 `/list` 返回的数据顺序。

### 6.2 详情页（已实现：侧边预览）

建议分区展示：

1. **身份**：名称、描述、适用场景。
2. **来源与位置**：source / category / rank / provider / path / dir / root / workspaceRoot。
3. **两层状态**：全局层（模型、手动）、工作区覆盖、有效状态。
4. **调用能力**：§3 的矩阵（两个布尔值 + 结论句）。
5. **可写性**：`fileWritable`、`linked`、`reason`、`overrideWritable`。
6. **风险/异常**：`shadowedBy`、`orphaned`、文件缺失、链接文件。
7. **操作**：与卡片一致的动作集合（唯一入口复用 `rowActions`）。

### 6.3 已实现的侧边预览

双击卡片打开的详情页（`src/client/components/skill-detail.tsx`）按上面的建议分区，
但只展示、不改动启用状态：

- **身份**：图标 + 名称 + **两个标签**。第一个是来源类别（`skill.category` → `scope.*`），
  第二个是启用状态，用 `detailStateOf` 按 §3 的优先级算：`override === 'enabled'` →
  `工作区已启用`，`'disabled'` → `工作区已禁用`，否则看 `globalModelInvocable` 的
  `已启用` / `已禁用`。这一处刻意复用卡片的状态优先级，避免两边各算一套。
- **四个同级 Tab**（`DETAIL_TABS` / `rowsOf`）：
  - 描述：描述、适用场景、`/技能名`、调用能力、来源范围、全局状态、工作区覆盖、
    扫描根目录（`root`）、提供方（`provider`）、技能文件（`path`）。
  - 元数据：`SKILL.md` 的 YAML front-matter 全量键值（见下）。
  - 所属模型：模型与拓展包当前都是 `—` 占位（`PLACEHOLDER`）。该版本没有“技能绑定
    模型”的概念，分区保留最终结构，接入后只是数据变化；`hintFor` 给出一行解释。
  - 所属拓展包：拓展包 `—`，提供方照常显示。
- **元数据（front-matter）Tab**：与描述/所属模型/所属拓展包同级的 Tab，不再作为
  属性组与正文之间的独立块。`/read` 每次现读文件，把
  YAML 头部解析成 `ReadPayload.frontmatter`（`{ key, value }[]`，保持文件顺序）：
  嵌套块展平为 `child: value` 多行文本，数组逐项换行，未知键原样透出，缺失键不生成
  占位行。值以等宽字体换行显示；超过 96 字符或超过 3 行的值收起为三行，可展开/收起。
  `withFrontmatterFallbacks` 会在解析结果缺少 `name` / `description` / `whenToUse`
  时用 `/read` 载荷中的同名字段补上，旧宿主未返回 `frontmatter` 时也不会出现“描述 Tab
  有描述、元数据却是空”的矛盾。读取失败或无本地文件时显示“无法读取”而不是“没有字段”。
- **调用能力句**读 `effectiveEnabled` 与 `userOnly` 两个**已解析**字段，而不是重新推导：
  宿主已经按 §5 算好，二者正是 §3 矩阵的结论。这样详情页、卡片胶囊与运行时不会分叉。
- **正文**：`MarkdownView` 渲染 `SKILL.md` 正文。可编辑性由 `detailOf` 判定，四档原因
  按“残留记录 → 无文件 → 软链 → 无写权限”的顺序给出第一条，因此提示是具体的而不是
  笼统的“不可编辑”。
- **正文分隔与吸顶标题**：正文区（编辑区）上方有独立分隔线；详情面板滚动时，视图控制
  栏与技能名称行吸顶（名称行位于控制栏下方 32px），长文滚动后仍能定位当前技能。

### 6.4 视图模式与层级

两件事分开，各自只有一个入口：

| 维度 | 入口 | 取值 | 是否记住 |
| --- | --- | --- | --- |
| **视图模式** `DetailMode` | 预览左上角的「切换视图」气泡菜单 | `side` / `modal` / `full` | 不记住，每次打开回到 `side` |
| **层级** `PreviewLayering` | 设置 →「技能预览」 | `squeeze` / `overlay` | 记住，存在 `settings.json` |

分开的理由：模式是这一次查看的方式（看完就关），层级是用户对列表与预览关系的长期偏好。
把模式也记住会让上一次的全屏在下次双击时把列表藏起来，用户还得先退出才能看见自己刚
来的地方。

布局约束：预览在**任何**组合下都渲染在 `.dsm-body` 之内，`.dsm-body` 在预览打开时成为
定位上下文。这是“不遮挡软件全局头部栏”的实现方式 —— 没有 `position: fixed`，预览就没有
能力定位到页面本身。

| 模式 × 层级 | 布局 |
| --- | --- |
| `side` + `squeeze` | flex 同级，宽度 `clamp(320px,52%,640px)`，列表让位 |
| `side` + `overlay` | 绝对定位贴右，列表保持满宽，带左侧分隔与阴影 |
| `modal` | 绝对定位居中 + 变暗遮罩（遮罩只盖工作区），Esc／点遮罩关闭 |
| `full` | 占满工作区，`.dsm-main` 隐藏 |

Tab 行在窄抽屉中允许横向滚动，四个 Tab 不会挤破面板；正文编辑区与上方 Tab 内容之间
用一条边框分隔，滚动时技能名称行保持吸顶。

侧边抽屉的视觉与交互（`side` 模式的 squeeze/overlay 通用）：

- 顶部左右圆角同半径（12px）；左边缘用“浅灰→透明”的 18px 渐变替代 1px 分割线，
  sticky 顶栏重复同一渐变，滚动时过渡带不会中断。
- 表面比列表提亮一档（`--dsm-drawer-surface`），带柔和投影与高于列表的 z-index，
  呈悬浮卡片；抽屉打开时列表上方覆盖一层 `pointer-events:none` 的轻遮罩。
- 监听 document 捕获阶段的 `pointerdown`：面板外按下即关闭；面板内、另一张技能卡片
  上、对话框/遮罩内的按下不关闭。另一张卡片的 click 仍把预览切到新技能并保持抽屉
  开启（`src/client/drawer-dismiss.ts` 的 `dismissesDrawer` 是纯函数，便于测试）。
  抽屉内部另在 `pointerdown` 上 `stopPropagation`，隔离内部操作。

---

## 7. 一句话总结

同一行技能最多有四种"作用域 × 状态"组合，**只有"工作区禁用"会把模型和手动入口一起关掉**；
其余三种都至少保留手动入口（技能自身 `user-invocable: false` 时除外）。卡片与详情页的所有属性条都应从
`effectiveEnabled`、`override`、`globalModelInvocable`、`globalUserInvocable` 这四个值推导，不要各自另算。
