[English](README.en.md) | 中文

# DeepSeek Harness 插件管理器

一个集中的面板，管理 DeepSeek Harness 智能体的插件：**技能**（skills）、
**预置子智能体**（subagents）、**规则**（rules）与 **MCP 服务器**。工作区选择作用于
技能、子智能体、规则与 MCP 服务器。MCP 使用插件完全自有的仓库（`mcp-repo.json`）与
独立配置文件（全局 `mcp.json` / 工作区 `.agent/mcp.json`），不读写官方 Connectors，
也不与官方 MCP 管理器产生任何交互或同步。

Claude Code 的插件（plugin）是一个带 `.claude-plugin/plugin.json` 清单的目录，用
`skills/`、`agents/`、`hooks/`、`.mcp.json` 等组件把一组能力打包成一个安装单元，通过
`/plugin` 与 marketplace 安装，并按 user / project / local 作用域启用。本管理器把 DSH 中
对应的扩展组件——技能、子智能体、规则与 MCP 服务器——集中到一个面板管理，并提供全局层
与工作区覆盖。

> 本管理器不安装、启停或卸载 DSH 运行时的 npm bundle（那是 DSH 自带插件管理器的职责）。
> 本管理器本身以一个 DSH bundle 的形式安装。

DeepSeek Harness 会同时从多个位置发现技能 —— 当前所在的项目、你的主目录、
harness 自身，以及任何自带技能的插件。本插件把这一切汇总到一个面板中，并允许
单个工作区与全局配置不一致，而不影响其他人。

## 与 Claude Code 插件的对应

| Claude Code 插件 | 本管理器 |
| --- | --- |
| `skills/`（`SKILL.md` 指令） | 技能标签页：浏览、从 GitHub／本地文件夹／ZIP 安装、预览与编辑正文、按工作区启停 |
| `agents/`（子智能体定义） | 智能体标签页：子智能体卡片、`delegate_agent` 委派、按工作区启停 |
| `.mcp.json`（MCP 服务器） | MCP 标签页：管理自有 MCP 仓库；全局/工作区配置文件的启用与禁用、测试连接 |
| 项目约定（如 `CLAUDE.md`） | 规则标签页：全局与目录级规则、按需注入、`@rule:<名字>` 与 `rules_load` |
| `/plugin` 的 user / project / local 作用域 | 技能/子智能体/规则：全局层 + 工作区覆盖；MCP：全局文件 + 工作区 `.agent/mcp.json` |
| marketplace 与打包插件 | 「拓展」标签页：目前是入口占位，第三方插件包尚未实现（功能请求见 [#16](https://github.com/Red-More/dsh-plugin-manager/issues/16)） |

## 功能一览

| 模块 | 能做什么 |
| --- | --- |
| **技能** | 按来源汇总全部技能；从 GitHub、本地文件夹或 ZIP 安装；按工作区覆盖启用状态；侧边预览、渲染并编辑 `SKILL.md` 正文。 |
| **子智能体** | 管理预置子智能体卡片；主模型只看到名称、描述、适用场景与推荐模型，正文只在 `delegate_agent` 委派时注入子会话。 |
| **规则** | 管理全局与目录级规则；支持始终生效、智能生效、手动生效三种方式；以 `<system-reminder>` 注入，并提供 `rules_load` 工具与 `@rule:<名字>` 提及。 |
| **MCP** | 管理插件自有的 MCP 仓库（`~/.dsh/dsh-plugin-manager/mcp-repo.json`）；全局启用把仓库全部内容写入 `mcp.json`（删除即全局禁用）；工作区启用把对应配置写入 `<工作区>/.agent/mcp.json`（移除条目或删除文件即禁用）；按并集生效、自建运行时挂载，并对其他工作区隐藏工具、拒绝调用。完全隔离官方连接器与 MCP 管理器。 |
| **模块设置** | 在 系统设置 → 模块管理 中单独关闭技能、子智能体、规则或 MCP 管理入口。 |

## 安装

本管理器本身以一个 DSH bundle 的形式安装到 DSH 的 profile 中，而不是手工复制文件。

从 GitHub 安装（构建产物 `dist/host/index.js` 与 `client.js` 已提交到仓库，无需构建步骤）：

```bash
dsh plugin --profile web add github:Red-More/dsh-plugin-manager
```

从本地检出安装：

```bash
dsh plugin --profile web add /absolute/path/to/dsh-plugin-manager
```

从 npm 安装（`dsh-agent-plugin-manager` 已发布）：

```bash
dsh plugin --profile web add dsh-agent-plugin-manager
```

需要 DeepSeek Harness 0.4.0-rc.1 或更新的兼容 0.4.x 版本（`engines.dsh: ^0.4.0-rc.1`）。
安装后重新加载 profile（或重启 DSH）；侧边栏会出现 **插件管理** 一行，DSH 的
设置 → 插件 页面中本插件以 **DSH 插件管理器** 显示。

> 名称说明：仓库沿用 `dsh-plugin-manager`，npm 包名为 `dsh-agent-plugin-manager`。
> `dsh-plugin-manager` 这个 npm 名称已被另一个项目占用，因此本项目的 npm 包使用新名称；
> 两者指向同一个仓库。插件内部的状态目录（`~/.dsh/dsh-plugin-manager/`）与 API 前缀
> 保持不变，已有配置无需迁移。

## 快速使用

1. 打开侧边栏的 **插件管理**，在顶部的 拓展 / MCP / 技能 / 智能体 / 规则 标签间切换。
2. **安装技能**：在「技能」标签页点「上传」，粘贴 GitHub 链接、选择本地文件夹或 ZIP 压缩包。
   对话框会识别其中的全部技能，逐项勾选后选择位置（全局或当前工作区的 `.dsh/skills` 或
   `.agents/skills`）以及复制或软链方式。已存在的同名技能会被跳过，不会覆盖。
3. **按工作区控制技能**：卡片上的主按钮作用于全局层，下拉箭头提供「仅当前工作区」的覆盖；
   覆盖记录保存在 `~/.dsh/dsh-plugin-manager/overrides.json`，不改写其他工作区与技能文件。
4. **预览与编辑技能**：单击卡片（卡片上的按钮除外）打开侧边预览，查看渲染后的正文；可写的
   `SKILL.md` 可在右上角进入编辑并保存回正文。预览支持侧边、模态、全屏三种视图模式。
5. **管理子智能体**：在「智能体」标签页新建卡片（带 frontmatter 的 Markdown）。主模型只会在
   目录中看到名称、描述、适用场景与推荐模型；需要时调用 `delegate_agent`，插件把正文作为
   子智能体的首条指令注入它的独立会话。
6. **管理规则**：在「规则」标签页新建或编辑全局规则（`~/.dsh/rules/*.md`）与目录级规则
   （`.dsh/rules/**/*.md`、`RULES.md`、`.dshrules`）。在输入框中输入 `@` 选择 `@rule:<名字>`
   可把规则带进上下文；模型也可通过 `rules_load` 按需加载智能规则。
7. **管理 MCP 服务器**：在「MCP」标签页新建、编辑、删除插件自有仓库中的 MCP 服务器，
   并可测试连接。服务器定义只保存在本插件自己的 `mcp-repo.json` 中，不读写官方
   Connectors 配置，也不依赖官方 MCP 管理器。
8. **模块开关**：在 系统设置 → 模块管理 中单独关闭技能、子智能体、规则或 MCP 管理入口；
   关闭只停用本插件对应模块，不删除技能、卡片、规则文件或 MCP 配置。
9. **全局 / 工作区启用与禁用 MCP**：MCP 标签页跟随顶部工作区选择器。
   - **全局启用**：把自有仓库的全部服务器写入 `~/.dsh/dsh-plugin-manager/mcp.json`；**全局禁用**直接删除该文件。
   - **工作区启用**：把服务器配置写入 `<工作区>/.agent/mcp.json`；**工作区禁用**移除对应条目，空文件会被删除，也可以一键清空整个工作区配置。
   - 生效规则是**并集**：全局文件存在时所有仓库服务器对所有工作区生效；否则仅在各自 `.agent/mcp.json` 中列出的服务器对相应工作区生效。

## 功能

**插件管理**行位于侧边栏。选中它会在中栏打开一个页面：

- **顶部的标签页**区分拓展、MCP、技能、智能体与规则。技能、MCP、智能体与规则已实现；拓展是
  占位页，会明确说明尚未实现，而不是毫无反应。本管理器管理智能体插件组件；DSH 运行时
  npm bundle 的安装、启停与卸载由 DSH 自带的插件管理器负责。各标签页共用同一条顶栏，
  因此切换标签页不会改变当前工作区。
- **工作区选择器** 位于右侧，把页面限定为恰好一个工作区。没有“全部工作区”这一项：
  覆盖项只属于单个工作区，而一个没有任何存储内容的范围会悄悄显示另一个工作区的
  状态。四个模块共用这个选择器；MCP 标签页在同一个工作区里读取插件自有仓库与该工作区的
  `.agent/mcp.json`。
- **标题行右侧的设置**：决定面板没有上次记录时如何选择初始工作区（列表第一个，或
  最近创建的会话所在的工作区），也可以关闭“工作区禁用”提示；该提示会在禁用时说明
  两层禁用的差异。设置里还有工作区配置保留时长与清理入口（失效记录统计、一键清理）。
  改动保存在 DSH 状态目录的 `settings.json`。
- **按来源分组的列表**，在刷新与上传按钮旁实时显示技能的总数、已启用数与已禁用数。

### 系统设置 → 模块管理

DSH 的「设置」导航中新增独立的**模块管理**页（`settings.section` slot，`order: 60`），
不必卸载整个插件即可停用某一个功能模块：

| 模块 | 开关字段（`settings.json`） | 关闭后的效果 |
| --- | --- | --- |
| MCP 管理 | `modules.mcp` | 关闭本插件 MCP 标签入口与自有 MCP 运行时（已启用服务器卸载），保留自有仓库与配置文件；不影响官方连接器与官方 MCP 服务器 |
| 子智能体预设管理 | `modules.agents` | agents 路由返回 403，模型目录与 `delegate_agent` 暂停 |
| Skill 管理 | `modules.skills` | 技能相关路由返回 403，覆盖 provider 不再提供候选 |
| 规则管理 | `modules.rules` | 规则路由返回 403，规则不再注入上下文，`rules_load` 工具注销 |

四个开关默认均为开启；关闭只停用本插件对应的模块，子智能体卡片、技能配置与规则文件会保留；
自有 MCP 仓库与全局/工作区配置文件也会保留，重新开启后按文件内容恢复挂载。
每个开关旁有状态胶囊、当前条目的紧凑列表（名称 / 描述 / 启停状态）和「管理」按钮，
点「管理」会切到主面板的对应标签页。原有「设置」对话框里也有同一组开关作为快捷入口，
设置路由在模块关闭时仍保持可达。

可按搜索文本、来源类别（全部 / 全局 / 工作区 / 拓展 / 内置）和启用状态过滤。各过滤器
可组合；默认类别是**全部**（技能通常放在全局目录，工作区桶在没有工作区技能时会是空的）。
面板会记住离开时的视图 —— 来源与状态过滤、工作区、
折叠的分组、打开的标签页以及列表偏移量 —— 因此再次打开它，或从其他页面返回时，
会恢复到原处，而不是跳回“工作区”。搜索文本不会被记住：它是一次临时查询，恢复它会在
没有可见原因的情况下隐藏行。
如果记住的来源筛选是“工作区”而当前目录没有任何工作区级技能（例如旧版本留下的视图），
首次加载后会自动回到“全部”，避免一个空筛选盖住整个全局技能目录；MCP、智能体与规则
三个标签页也遵循同一规则。

## 技能预览

**单击技能卡片**（卡片空白处、名称或描述；卡片上的按钮不算）会在同一块工作区里
打开侧边预览。它只占用工作区，不遮挡软件全局头部栏，因此导航始终可见、可点。

预览顶部左侧有两个控件：**返回**（关闭预览回到列表）与**切换视图**。切换视图会在按钮
下方弹出气泡菜单，三项互斥、当前项带勾选：

| 模式 | 效果 |
| --- | --- |
| **侧边预览** | 预览在列表旁打开（按设置里的层级，见下） |
| **模态框** | 预览浮在工作区上方，背景变暗；按 Esc 或点遮罩关闭 |
| **全屏** | 预览占满整个工作区，列表暂时隐藏 |

**层级由设置决定**，不在面板里临时改：设置 →「技能预览」提供两项 ——
**挤压**（默认，预览与列表并排，列表让出一部分宽度，仍然可用）与**遮盖**（预览浮在
列表上方，列表保持满宽）。这项偏好保存在 `settings.json`，重载插件后依然有效。

侧边预览不会压暗左侧列表：展开前后列表都保持同一页面底色，层级只用细边线、柔和的左向
阴影与抽屉表面的轻微明暗区分；只有模态框会以遮罩压暗工作区。

预览始终位于工作区内部，四种组合（侧边/模态/全屏/遮盖）都不会遮挡软件全局头部栏 ——
它没有能力定位到页面本身，只能占用工作区。

标题右侧是两个标签：来源类别（全局 / 工作区 / 内置 / 拓展）与启用状态。状态标签沿用
两层的优先级 —— 有工作区覆盖时显示 `工作区已启用` / `工作区已禁用`，否则由技能自身的
`disable-model-invocation` 决定 `已启用` / `已禁用` —— 因此它和卡片上的状态胶囊永远一致。

三个分区：

- **描述** —— 描述、适用场景、`/技能名`、调用能力（模型是否可见、`/技能名` 是否可用）、
  来源范围、全局状态、工作区覆盖、扫描根目录、提供方、技能文件。
- **所属模型** —— 当前版本还没有"技能绑定模型"的概念，统一显示 `—` 占位，并用一行说明
  解释原因；调用能力行仍然照常列出。
- **所属拓展包** —— 同样以 `—` 占位，直到第三方插件包能够自带技能；提供方行照常显示。

属性区下方是**正文**：技能文件的 Markdown 会被渲染出来（标题、列表、任务清单、表格、
引用、围栏代码、行内代码、链接）。渲染只用宿主主题 token，浅色与深色都直接适用。
正文没有单独的「正文」小标签：内容开头的 H1（例如 `# Generate Taro MiniApp`）直接作为
该区块的标题承担层级；没有 H1 时正文直接开始，编辑入口位于右上角。「编辑」是与标题同行的
铅笔图标按钮（带悬浮底色与 tooltip），按正文自身的可写性开放：由 provider 提供的技能、
软链、以及文件已不存在的残留记录会显示对应的只读原因，而不是给出一个点了会报错的按钮。
保存写回 `SKILL.md` 的正文，描述与适用场景保持文件里已有的值；保存成功后预览直接显示新
正文，不需要再读一次。进入编辑态后，描述与元信息字段仍照常随页面滚动，编辑框随可视高度
展开（约 `62vh`），切换编辑/取消/保存时保留当前滚动位置，只有顶部控制栏与标题行保持吸顶。

Markdown 正文里的原始 HTML 永远以文本出现（不会被解析成元素），链接只放行
`http:` / `https:` / `mailto:` 与页内 `#锚点`，其余目标渲染为不可点的文字。

## 两层启用状态

这正是本面板与手工修改文件的区别。每个技能都有一个**全局**开关和一个可选的
**工作区覆盖**：

| 全局 | 工作区覆盖 | 模型得到的状态 |
| --- | --- | --- |
| 启用 | — | 启用 |
| 启用 | 禁用 | 禁用 |
| 禁用 | — | 禁用 |
| 禁用 | 启用 | 启用 |

- **全局**开关会改写技能自身 `SKILL.md` 中的 `disable-model-invocation`，因此在所有
  地方生效。
- **工作区覆盖**由本插件按工作区存储在 `~/.dsh/dsh-plugin-manager/overrides.json`。
  它通过一个优先级高于文件系统 provider 的技能 provider 生效，因此模型的技能清单
  和 `skill` 工具都会遵循它。它从不改写技能文件，也从不影响其他工作区。
- 控件**每行只显示一个动作，且它始终与当前行的状态相反**：技能在任一地方启用时
  显示 `禁用`，在任一地方禁用时显示 `启用`。它旁边的下拉箭头恰好提供该状态下的
  两个方向 —— `禁用（工作区）` 与 `禁用`，或 `启用` 与 `启用（工作区）` —— 并且每次
  渲染都从行状态重建，因此状态变化绝不会留下过期选项。动作栏开头的胶囊标签指明
  决定该行的是哪一层，例如 `全局启用` 或 `当前工作区禁用`。
- 全局动作还会清除工作区覆盖。否则覆盖项会继续决定该行，按钮看起来就像没有生效。
- **工作区移除不等于配置丢失**：工作区从 GUI 移除后，它的技能配置会保留一段时间
  （默认 7 天，可在设置里改为 30/60 天或 1–365 天，也可以关闭保留）。重新注册同一
  目录时，面板会先询问是否恢复旧配置——确认前旧配置**暂停生效**；放弃则删除旧配置。
  保留期到且没有会话使用该目录时自动删除；有会话仍在使用该目录时会推迟删除。

当技能拥有可写文件时，主按钮作用于全局层：从 `全局启用` 或 `启用工作区` 出发会
全局禁用，从 `全局禁用` 或 `禁用工作区` 出发会全局启用。随插件或 harness 一起分发
的技能没有可改写的文件，因此它的控件停留在工作区层：禁用会记录一个 `disabled`
覆盖，而启用会**清除**该覆盖，从而把该行交还给持有技能主体的 provider。（`enabled`
覆盖需要有一个可提供的文件，因此面板从不为这些行写入它。）原因说明（`插件提供的技能
只能在本工作区切换`）与状态、控件及 ⋯ 菜单位于同一条动作栏 —— 并且
因自身覆盖而被隐藏的技能仍会留在列表中，所以切换始终可逆。

`enabled` 覆盖会提供创建该覆盖时所依据的那个文件，找不到时回退到扫描器读取的
同一批根目录（自定义目录、`dshHome`、`agentsHome`）。如果只看环境，那么当 home 配置
在 bundle 行上而不是来自环境时，覆盖就会悄悄变成空操作。

如果技能文件被删除、而它的覆盖记录还在，面板会显示一张“配置失效”的卡片，唯一动作是
“清除配置”——残留记录因此始终可清除。

**MCP 使用独立的配置文件体系，不再与官方 MCP 配置同步**：

- **自有仓库**：`~/.dsh/dsh-plugin-manager/mcp-repo.json` 保存全部 MCP 服务器定义，不保存启用标记。
- **全局启用/禁用**：全局启用把仓库的全部服务器统一写入 `~/.dsh/dsh-plugin-manager/mcp.json`（`mcpServers` 映射）；全局禁用直接删除该文件。文件存在即全量全局启用。
- **工作区启用/禁用**：工作区启用把对应服务器配置写入 `<工作区>/.agent/mcp.json`；禁用时移除对应条目，条目清空后文件自动删除，也可一键删除整个工作区配置文件。
- **并集语义**：全局文件存在时，仓库中全部服务器对所有工作区生效；全局文件不存在时，各工作区仅生效其 `.agent/mcp.json` 中列出的服务器。不存在“全局禁用时隐藏全部工作区、单独维护不隐藏列表”的逻辑。

运行时由插件通过 DSH 低层 `mcpClientHost` 独立挂载（不经过官方 `mcpManager`、`connectors`，
也不写 profile 配置）。属于工作区 W 的会话中，未在 W 生效的服务器工具通过逐 Agent
`agent.ctx.tools` 的 `restrict({ deny })` 掩码从模型工具清单移除，并由单调 `tools.guard`
拒绝直接调用以及共享资源工具（`list_mcp_resources` / `list_mcp_resource_templates` /
`read_mcp_resource`）对该服务器的请求。运行环境缺少工具或工作目录服务时，面板会如实提示
不可挂载或不可执行，而不是放一个不生效的开关。

## 安装技能

上传按钮会打开一个包含三种来源的对话框：

- **GitHub** —— 粘贴 `blob`、`tree` 或 `raw` URL。同目录下的同级资源在可用时会一并
  获取。
- **本地文件夹** —— 输入主机路径，或点击“从本地选择文件夹”，在应用内浏览主机目录。
- **ZIP** —— 选择一个压缩包。压缩包由应用内的零依赖读取器读取：zip64、加密条目、
  未知压缩方法、绝对路径以及 `..` 逃逸都会被拒绝。

**文件夹与压缩包会自动识别里面的所有技能。** 选好来源后，对话框会扫描它（最多 4 层，
跳过 `.git`、`node_modules`、`dist` 等目录），把每个含 `SKILL.md` 的目录当作一个技能，
连同其同级资源一起识别出来；嵌套的技能不会被并入上层技能的文件。识别结果逐个列在
“识别到的技能”里，名称按目录名自动填写（目录名不合法时用 `SKILL.md` 里声明的 `name:`），
可以直接改。

每一行带勾选框，默认全选；点整行即可切换，点名称输入框只改名不动勾选。列表上方有
“全选 / 反选”和“已选 n / m”计数，所以一个技能集合里只装其中几个也只需两下。名称不合格
的行不会被勾选，也不会被提交。

GitHub 也走同一套识别：粘贴链接后 host 会抓取 `SKILL.md`，按同样的规则给出名称
（优先 `SKILL.md` 声明的 `name:`，否则取仓库路径末段），因此三种来源的名称输入与样式
完全一致。列表只在真的识别到技能后才出现；名称格式提示也只在出错时才显示。

安装位置由三段共同决定：

| 选择 | 可选值 |
| --- | --- |
| 位置 | 全局 `~/.dsh/skills` / `~/.agents/skills`，或工作区的 `.dsh/skills` / `.agents/skills` |
| 目录 | `.dsh` 或 `.agents` |
| 方式 | 复制（把文件写进目标目录）或软链（目标目录里只放一个指向来源文件夹的链接） |

三段都会按设置里的默认值预填（默认：全局用 `.dsh` + 复制，工作区用 `.agents` + 软链），
在对话框里改动只影响这一次。压缩包和 GitHub 来源没有可保留的文件夹，选了软链会自动
改为复制并给出提示。安装从不覆盖：已存在的名称会被报告为已跳过。

用软链装的技能在卡片上标“软链”，可以直接删除——删除只移除链接，来源文件夹不受影响。

## 技能来源

| 来源 | 位置 | 优先级 |
| --- | --- | --- |
| 工作区 | `<workspace>/.dsh/skills` | 100 |
| 工作区 | `<workspace>/.agents/skills` | 200 |
| 拓展 | 插件自带的 provider | 250 |
| 自定义 | 配置的 `customSkillDirs` | 300 |
| 全局 | `~/.dsh/skills` | 400 |
| 全局 | `~/.agents/skills` | 500 |
| 内置 | 随 harness 分发 | 600 |

重名时优先级数字较小者胜出。面板会把被遮蔽的行置灰，并标注胜出的来源，因此项目内
副本覆盖全局技能这件事是可见的，而不是个谜。

## MCP 服务器

**MCP 标签页完全由本插件自有体系驱动**，不读写官方 Connectors 配置、不调用官方
`mcpManager` / `connectors` 服务，也不影响官方连接器与 MCP 管理面板。

### 文件布局与启停

| 文件 | 作用 |
| --- | --- |
| `~/.dsh/dsh-plugin-manager/mcp-repo.json` | 插件自有 MCP 仓库：保存全部服务器定义（`name`、`description`、`definition`），不保存启用状态 |
| `~/.dsh/dsh-plugin-manager/mcp.json` | 全局启用文件：存在时包含仓库全部服务器；全局禁用 = 直接删除该文件 |
| `<工作区>/.agent/mcp.json` | 工作区启用文件：按 `mcpServers` 映射保存该工作区启用的服务器；禁用 = 移除条目（空文件自动删除）或删除整个文件 |

- **格式**：两个配置文件都是 `{ "mcpServers": { "<名称>": { "transport": "stdio"|"streamable-http", ... } } }`。
- **全局启用**：把自有仓库的全部定义统一写入 `mcp.json`，实现全量全局启用；此后仓库增删改会同步刷新该文件。**全局禁用**直接删除 `mcp.json`。
- **工作区启用**：把服务器对应的配置写入当前工作区 `.agent/mcp.json`；可以只移除某个条目，也可以清空整个工作区配置。手动放在 `.agent/mcp.json` 中的合法条目也会被读取、解析并作为“仅当前工作区”的服务器展示和挂载。
- **并集生效**：属于工作区 W 的服务器集合 = 全局启用文件中的服务器 ∪ W 的 `.agent/mcp.json` 中的服务器。全局禁用后，各工作区已启用的条目继续独立生效。
- **健壮性**：仓库或配置文件损坏/超限时降级为空视图并给出警告；写入工作区配置前若发现现有文件无法解析会报错，不会覆盖损坏内容。

### 服务器管理

- 新建/编辑采用表单（名称、描述、transport、命令/URL、参数、环境变量/请求头、认证与工具加载方式等），保存只写入自有仓库。
- 支持测试连接（不保存即探测）与重启已启用服务器；删除仓库服务器时会同时从全局文件同步移除，并清理各工作区配置中的同名条目。
- 本地 `stdio` 命令首次保存/启用时提示风险确认。
- 密钥仍以 `${credential:REF}` 引用写入配置；运行时通过 `mcpClientHost` 的模板展开解析，不在配置文件中保存明文。
- 每行状态显示全局文件状态、当前工作区是否启用以及合并后的生效状态；行按钮只切换当前工作区的启用条目，全局开关位于标签页顶部。

### 运行期隔离

- 插件通过 DSH 低层 `mcpClientHost` 自行挂载当前启用的服务器（全局文件 ∪ 各已知工作区的 `.agent/mcp.json`），不经过官方 `mcpManager`。
- 每个 Agent 通过 `agent.ctx.tools` 的 `restrict({ deny })` 隐藏不在其工作区生效的 `mcp__<名字>__*` 工具（含按需加载器），`tools.guard` 拒绝直接调用与共享资源工具对该服务器的请求；工作区归属优先取注册表成员关系，其次为工作目录/会话目录/最近祖先工作区。
- 面板状态与运行期一致来自同一套自有配置读取与并集规则；`modules.mcp` 关闭时卸载自有服务器并保留配置文件。

## 规则

规则是写给模型看的行为约束：全局规则来自 `~/.dsh/rules/*.md`（目录可用配置的
`rulesHome` 或环境变量 `DSH_RULES_HOME` 覆盖），文件夹规则来自各级目录的
`.dsh/rules/**/*.md`（递归最多 3 层）以及兼容单文件 `RULES.md`、`.dshrules`。

**规则只通过 `system-reminder` 进入上下文，永远不写进 system prompt。** 每一步注入的
是追加在用户批次后面的一条 user 角色消息，内容是一个
`<system-reminder>` 帧：一句说明（更具体的规则优先，且不覆盖 system / developer /
用户的直接指令），随后每条规则一个 `Rules from: <路径>` 小节。正文里的
`</system-reminder>` 会被转义，一个规则文件无法伪造帧的边界。

### 三种生效方式

| 规则 | 条件 | 模型看到 |
| --- | --- | --- |
| 全局规则 | 无条件 | 整段正文 |
| 文件夹规则 · 始终生效 | `alwaysApply: true`，或没有 frontmatter | 整段正文 |
| 文件夹规则 · 智能生效 | `alwaysApply: false` + `description` | 只有名字与描述；相关时用 `rules_load` 工具加载正文 |
| 文件夹规则 · 手动生效 | `alwaysApply: false` 且无 `description` | 什么都不注入；提到 `@rule:<名字>` 或工具加载后才出现 |

`alwaysApply` 写了但读不成 `true`/`false` 时，**这条规则被丢弃**（不注入、不列清单、不可
`@rule:`），并在面板顶部提示具体文件与原因；导入的无效文件仍会留在列表里并标出「无效」，
打开编辑改对后恢复。新建或编辑时则相反：面板的模式按钮会自动同步 `alwaysApply` 与
`description`，手动编辑 frontmatter 若写了无效的 `alwaysApply`，保存会被宿主以 400 警告
拒绝并停留在编辑状态，不会写入半成品。

### 同名与优先级

同名规则按**目录层**裁定：全局目录一层、每个 `.dsh/rules` 所在目录一层（单文件
`RULES.md` / `.dshrules` 属于其所在目录那层）。**同一层不允许新建同名规则**，面板表单
会提前拦下、宿主也会以 409 拒绝；若同一层已有同名文件（例如导入造成），文件全部保留、
列出并在面板警告，先加载的那一个生效。跨层同名是正常的优先级：更具体的目录层覆盖更宽泛
的层，项目层覆盖全局层；被覆盖的那条仍列在列表里并标「被覆盖」，`@rule:<名字>` 和注入
只使用胜出的那一条。`rules_load` 按名字加载时同样只解析到胜出者。

### 生效范围

- **会话目录到 git 根的链**上每一级的规则，一开始就在范围内。
- **其它子目录**的规则，只有该目录下的文件在提示里被提到，或被 `read` / `write` /
  `edit` 读写之后，才进入范围——大型仓库里某个模块的规则不该出现在另一个模块的会话里。

加载顺序是「全局 → 仓库根 → 各级子目录（越靠近会话目录越靠后）」，所以「更具体的规则
优先」是文本本身的先后，而不是一句要模型自己解释的话。一次注入默认上限 32K 字节
（`rulesBudgetBytes` 可调）：超限时先丢最宽泛的规则，再截断最具体的那条，并在帧里写明
省略与截断了什么。

### 增量与手动触发

同一条规则只在第一次进入会话；之后只有内容变了（帧里注明「此文件已变更」）或文件被
删除（帧里注明「规则已移除」）才会再发。输入框里输入 `@` 会出现规则候选，选中后插入
`@rule:<名字>`，那一步就会把该规则整段带进上下文。面板的**规则**标签页与 MCP、子智能体、
技能三个标签页同构：同样的标题栏、搜索、来源/状态筛选、可折叠分组（组头带「+」在该层新建）、
可折叠卡片、状态胶囊与四格启停分割按钮、恢复询问与视图记忆；另有生效方式筛选。注入预算、
注入方式与作用范围等说明收进标题旁的信息图标，悬停或聚焦时展开；预算接近上限或超出时
图标本身会变为警告色，不在主视图常驻数字或进度条。
启停分两层：全局层写规则文件的 `disabled: true`（去掉即恢复），工作区层用共享 `overrides.json`
的 `rule:<名字>` 键，与其余三个模块一致；被禁用的规则不注入、不列清单、不可 `@rule:`，已进入
会话的会在下一步以「规则已移除」退休。

## 配置

bundle 行接受常规的可选配置：

```yaml
- id: skill-manager
  name: 'dsh-plugin-manager'
  config:
    dshHome: ~/.dsh          # where the global skill root and overrides live
    agentsHome: ~/.agents    # the agents-style global root
    customSkillDirs: []      # extra roots, ranked 300
    rulesHome: ~/.dsh/rules  # the global rules directory
    rulesBudgetBytes: 32768  # ceiling on one injected rule frame
    enabled: true            # set false to mount nothing
```

当 `@deepseek-ai/dsh-skill-filesystem` 被挂载时，`customSkillDirs` 也会纳入该插件的行。

## 目录结构

```
src/shared/     types and constants shared by both halves
src/host/       scan → merge → enablement → catalog → lifecycle/cleanup → routes,
                plus the shadow provider, agents, rules, the workspace lifecycle
                and mcp/ (own repository, config-file read/write/delete, runtime,
                routes and per-Agent tool enforcement)
src/shared/     shared contracts; mcp-types/mcp-constants hold the own MCP
                repository/config-file contracts, names, tool attribution and
                the shared resource tool helpers
src/client/     the panel: data flow, filters, cards, dialogs (settings, restore,
                notice), styles; mcp-api/mcp-panel/mcp-view and the restored
                mcp-form-dialog/mcp-card/mcp-group/mcp-risk are the self-owned
                MCP tab (form editing, global/workspace file switches)
tests/          unit tests for the pure logic, render tests for the components,
                MCP repository/config CRUD tests, MCP workspace union/runtime/
                enforcement tests, and the Markdown suites
scripts/        esbuild pipelines (host ESM, client CJS envelope, test bundles)
docs/           field reference and the design plans
```

Host 侧与浏览器侧从不互相导入对方的内部实现；它们只在 `src/shared` 处相遇。每个模块
只负责一件事并保持小巧，这正是面板可以安全修改的原因：改一次卡片样式不会破坏技能
发现，修一个解析问题也不会挪动按钮位置。

## 开发

```bash
npm install
npm run verify     # typecheck → build → tests
```

单独执行各步骤：

```bash
npm run typecheck  # tsc --noEmit, strict, noUncheckedIndexedAccess
npm run build      # dist/host/index.js (ESM) + client.js (ModuleLoader envelope)
npm run test       # parsing, merging, enablement, provider contract, the request fence,
                   # remembered view state, the Markdown reader/preview, self-owned MCP
                   # repository/config CRUD, union enablement, runtime mounting and
                   # Agent masks/guard, and rendered component tests for every module
```

有两个构建期保证值得了解：

- 客户端 bundle 将 `react` 与 `react-dom` 保持为 **external**。打包其中任何一个都会
  带入第二份 React，并在运行时产生 “Invalid hook call”；构建会断言没有这类东西混入。
- 样式表只使用宿主 token `--dsw-alias-*`，没有任何字面颜色值，因此浅色与深色主题
  都无需按主题写规则即可工作。

`scripts/preview/build-preview.mjs` 会把真实组件渲染成静态页面以便目视检查 —— 预览由
实际发布的组件生成。`scripts/preview/build-mcp-preview.mjs` 以同样的方式渲染 MCP 标签页
（用一个 ready 快照的桩控制器喂给真实组件）；两个预览共用同一份样式表，因此两边视觉
出现偏差会立刻可见。预览产物与截图只写入被忽略的 `.preview/`，**不提交到仓库**：当前
界面仍有待修问题，待稳定后再补充功能截图。

`scripts/preview/build-harness.mjs` 对交互那一半做同样的事：把真实页面连同打桩的
`fetch` 打成 `.preview/harness.html`，浏览器可以据此走完整条真实路径（加载、单击卡片、
读正文、切分区、编辑并保存）。服务端渲染只能证明结构、不能证明副作用，交互因此在这里
验证。

## 发布

发布到 npm 需要先满足两个前提：

1. 由拥有 `dsh-agent-plugin-manager` 包名的 npm 账号完成首次发布（首次发布需要具备发布
   权限的令牌，或先在 npm 网站创建该包）。
2. 在 npm 包的 Settings → Trusted publishing 中添加 GitHub 仓库
   `Red-More/dsh-plugin-manager` 与工作流 `publish.yml`（环境留空），之后即可由标签推送
   触发无令牌的 OIDC 发布。

发布步骤：

```bash
npm run verify
npm pack --dry-run          # 检查 tarball：dist、client.js、cordis.patch.yml、locale、icon、README、LICENSE
npm version minor           # 更新版本并创建 v* 标签
git push --follow-tags
```

`publish.yml` 会在 `v*` 标签推送时重新执行类型检查、构建与测试，并以
`npm publish --provenance --access public` 发布。`package.json` 的 `repository`、
`homepage` 与 `bugs` 均指向本仓库，npm 包页面因此回链到 GitHub 仓库。
完整的首次发布与 Trusted publishing 配置步骤见 [docs/publishing.md](docs/publishing.md)。

## 设计文档

- [docs/skill-fields.md](docs/skill-fields.md) —— 技能行的每个字段、四种 scope × state
  组合，以及其中哪些会让 `/name` 保持可用。
- [docs/plan-workspace-config-lifecycle.md](docs/plan-workspace-config-lifecycle.md)
  —— 设置界面、工作区配置生命周期（保留、恢复提示、显式清理）的设计与实现记录（中文）。
- [docs/plan-mcp-module.md](docs/plan-mcp-module.md) —— 自有 MCP 仓库、全局/工作区
  配置文件体系、并集语义、独立运行时挂载与工作区可见性/调用拦截的设计记录（中文）。
- [docs/upstream-mcp-visibility.md](docs/upstream-mcp-visibility.md) —— 向上游提出的
  MCP 工具来源元数据、PTC 根工具枚举与按前缀限制等能力请求（中文）。
- [scripts/smoke-mcp-workspace.mjs](scripts/smoke-mcp-workspace.mjs) —— 在隔离的临时
  `DSH_HOME` 中安装当前插件并检查组合配置的烟测脚本；`--live` 可额外运行一次需要
  模型凭据的 headless 会话。
- [CHANGELOG.md](CHANGELOG.md) —— 版本变更记录。

## 智能体

**智能体**标签页管理预置子智能体。一张卡片是一个带 frontmatter 的 markdown 文件，
放在 `.dsh/agents`、`.agents/agents` 或 `.claude/agents` 下（工作区与全局都算），
也支持 `<name>/AGENT.md` 的目录形态：

```markdown
---
name: reviewer
description: 审查代码改动，指出风险、遗漏与可复现的问题。
whenToUse: 合并前自检
model: workbuddy/deepseek-v4-pro
---

你是一名严格的代码审查者。
```

它的工作方式与「生成 preset」的方案有意不同：

- **主模型只看见描述**。描述、推荐场景与推荐模型会作为一小段目录注入会话，由宿主包在
  `<system-reminder>` 里；**本插件不修改官方系统提示词**，正文永远不进主会话上下文。
- **正文只在该角色被委派时注入**。主模型调用 `delegate_agent` 时，插件从磁盘读取正文，
  把它作为子智能体**首条指令**送进它的独立会话。工具返回值只有一个名字。
- **不新建 preset、不写 profile**。子智能体加入父级当前的组织代际，因此拥有与父级
  相同的工具面。
- **推荐模型要成对写** `provider/model`；只写模型名会被忽略并给出提示，而不是猜一个
  provider。
- **与技能和 MCP 相同的双层启停**：卡片自身的 `disabled` 是全局层（写入 frontmatter），
  每个工作区另有一层覆盖（保存在共享的 `overrides.json`，键为 `agent:<name>`），
  二者共同决定该角色在当前工作区是否可被委派。只有启用的卡片会进入模型目录、
  `delegate_agent` 的可用列表与路由判断。
- **与另两个标签页一致的页面结构**：相同的标题行（刷新 / 设置 / 新建）、统计行、
  搜索、范围与状态筛选、可折叠分组、卡片分割按钮与更多菜单（预览 / 编辑或复制 / 删除）。
- **说明性文案按需披露**：运行方式与下面三条限制不再常驻主视图，而是收进统计行旁的
  信息图标（悬浮、键盘聚焦或点击展开），并完整列在设置对话框的「子智能体」分区。

三条已知限制收进设置与总览信息图标：`tools` / `disallowedTools` 仅作记录**不被强制执行**；
正文是子智能体的首条指令而**不是系统提示词**；`mcpServers` 仅作记录，子智能体使用当前
全部 MCP Server。团队卡片（`team: true` + `members:`）只把成员**名字**给编排者。

**上下文注入可在设置中定制**：设置 → 子智能体分区提供两段可编辑提示词与各自的「恢复默认」：
「上下文注入提示词」包裹注入主会话的可用子智能体目录（必须保留 `{{agents}}` 占位符，由已启用
角色列表替换）；「委派提示词」是角色被委派时注入子智能体会话的首条指令，支持 `{{name}}`、
`{{description}}`、`{{whenToUse}}`、`{{body}}`、`{{team}}`、`{{members}}` 占位符。
**本次会话没有启用任何预设子智能体时不会执行目录上下文注入**（不产生空提醒）；自定义提示词
也不会在此之前泄露。写入设置后下一次模型组装即生效。

本地路由的 `workspace` 参数按任意绝对路径解析（与技能模块一致），仅由 loopback /
同源栅栏保护，不限于已注册工作区。编辑走原子写，会替换卡片文件上的软链；需要保留
链接时用「复制到我的目录」。

> 改动本插件后需要**停用再启用**该插件行：HMR 只监视 profile 与 patch 文件，不监视
> 插件的构建产物，否则运行中的仍是旧模块。

## 限制

- “技能”、“MCP”、“智能体”与“规则”标签页可用；“拓展”是第三方打包插件的入口占位，
  尚无行为（功能请求见 [#16](https://github.com/Red-More/dsh-plugin-manager/issues/16)）。
  本管理器不安装、启停或卸载 DSH 运行时的 npm bundle——那由 DSH 自带的插件管理器负责。
- 预览的**所属模型**与**所属拓展包**分区显示 `—` 占位：技能目前不绑定模型，第三方
  插件包也还不能自带技能。分区保留最终结构，将来接入时只是数据变化。
- 预览的正文编辑器只负责正文：保存时会带上文件里已有的描述与适用场景，改这两个字段
  仍在编辑对话框里完成，一个字段只有一个入口。
- Markdown 正文由内置读取器渲染，不是完整的 CommonMark 实现：缩进代码块按段落处理、
  段落下的 `---` 视为分隔线而非 setext 标题、硬换行折叠为空格。三者都极少出现在
  `SKILL.md` 中，省掉它们也就省掉了读取器会让人意外的地方。
- 由 provider 提供的技能无法从面板删除或编辑；其文件属于某个包。
- **MCP 运行时依赖低层 `mcpClientHost` 服务**：如果当前组合没有该服务，服务器定义与配置
  文件仍可正常管理，但服务器不会启动，面板显示不可用提示。插件不读写官方 Connectors
  配置、不调用官方 `mcpManager`，也不修改 profile 配置。
- **MCP 工具可见性**：服务器为任意工作区启用时会在全局挂载一次，随后用逐 Agent 的
  `restrict({ deny })` 与 `tools.guard` 把不可见工作区隔离；只挂载 PTC 根而无法枚举工具名
  时只能拦调用，不能从清单隐藏（面板显示可见性降级提示）。
- **MCP 配置格式**：配置文件只认 `mcpServers` 映射；仓库保留服务器的 `transport` 相关字段
  与 `toolLoading`，不解析 `!!js` 表达式。手动编辑 `.agent/mcp.json` 时，不合法条目会被跳过
  并给出警告；无法解析的现有文件不会被写操作覆盖。
- 符号链接的技能可以切换启用状态，但不能就地删除或编辑。
- 删除会把技能包移动到它旁边的 `.trash` 目录；不会真正销毁任何内容。
- 所有路由仅限 loopback。远程或经代理的浏览器会话会被拒绝。
- 回收与恢复询问是**懒执行**的：发生在宿主启动或打开面板/设置时，因此“到期”与
  “真正删除”之间最多差一个“下次打开”的间隔。
- 路径按 `realpath` 归一：符号链接 / 目录联接与目标目录共享同一份配置；只有目录已不存在、
  无法解析时才回退到字面归一。
- 右上角的选择器**只列出 GUI 工作区注册表里的项**，与会话目录无关，因此始终与左侧列表
  一致（早期版本会把“仅被会话使用”的目录也列进去，出现左侧 2 个、选择器 3 个的情况）。
- 面板**不做轮询**。每次"读取真相"的入口都会触发一次完整刷新：打开/重新进入插件管理、
  在面板内部切换页面（拓展 / MCP / 技能 / 智能体 / 规则）、切换来源筛选（全部 / 全局 / 工作区 /
  拓展 / 内置）、切换工作区、点击刷新按钮、以及任何一次改动后的回读。如果当前选中项已
  不存在，那次读取会直接切到一个仍然存在的工作区。滚动位置只在切换工作区时归零，
  页面切换与重新进入都会保留原来的位置记忆。
- **配置何时生效**：面板里的启用/禁用切换会**立即写入**，面板随即显示新状态，**新的对话**
  从一开始就使用它。**已经存在的对话不会中途改变**：要等该 agent 结束，或你打断并重新
  输入指令之后才生效；DSH 重启后同样生效。技能文件在面板之外被改动的，点刷新/切页/重新
  进入即可重新扫描（读取永远不使用过期缓存）。

## 许可证

MIT
