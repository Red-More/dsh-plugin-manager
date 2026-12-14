[English](README.en.md) | 中文

# DeepSeek Harness 技能管理器

一个集中的地方，查看 harness 能加载的所有技能、安装新技能，并决定哪个工作区
使用哪个技能。

DeepSeek Harness 会同时从多个位置发现技能 —— 当前所在的项目、你的主目录、
harness 自身，以及任何自带技能的插件。本插件把这一切汇总到一个面板中，并允许
单个工作区与全局配置不一致，而不影响其他人。

![The skills panel](docs/screenshot.png)

> 一个技能管理面板：按来源汇总所有技能、从 GitHub／本地文件夹／ZIP 安装新技能，并支持按工作区独立覆盖启用状态。

## 安装

本插件是一个 DSH bundle，因此会安装进你的 profile，而不是手工复制。把插件管理器
指向本仓库，或从本地检出安装：

```
plugin_manager install_bundle <path-to-this-repo>
```

构建产物（`dist/host/index.js` 与 `client.js`）已提交到仓库，因此从 git URL 安装
不需要构建步骤。安装后重新加载 profile；侧边栏会出现 **技能管理** 一行。

## 功能

**技能管理**行位于侧边栏。选中它会在中栏打开一个页面：

- **顶部的标签页**区分拓展、MCP、技能与智能体。目前只实现了技能；其余是占位页，
  会明确说明尚未实现，而不是毫无反应。
- **工作区选择器** 位于右侧，把页面限定为恰好一个工作区。没有“全部工作区”这一项：
  覆盖项只属于单个工作区，而一个没有任何存储内容的范围会悄悄显示另一个工作区的
  状态。
- **标题行右侧的设置**：决定面板没有上次记录时如何选择初始工作区（列表第一个，或
  最近创建的会话所在的工作区），也可以关闭“工作区禁用”提示；该提示会在禁用时说明
  两层禁用的差异。设置里还有工作区配置保留时长与清理入口（失效记录统计、一键清理）。
  改动保存在 DSH 状态目录的 `settings.json`。
- **按来源分组的列表**，在刷新与上传按钮旁实时显示技能的总数、已启用数与已禁用数。

可按搜索文本、来源类别（全部 / 全局 / 工作区 / 拓展 / 内置）和启用状态过滤。各过滤器
可组合；默认类别是当前工作区。面板会记住离开时的视图 —— 来源与状态过滤、工作区、
折叠的分组、打开的标签页以及列表偏移量 —— 因此再次打开它，或从其他页面返回时，
会恢复到原处，而不是跳回“工作区”。搜索文本不会被记住：它是一次临时查询，恢复它会在
没有可见原因的情况下隐藏行。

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

## 安装技能

上传按钮会打开一个包含三种来源的对话框：

- **GitHub** —— 粘贴 `blob`、`tree` 或 `raw` URL。同目录下的同级资源在可用时会一并
  获取。
- **本地文件夹** —— 输入主机路径，或点击“从本地选择文件夹”，在应用内浏览主机目录。
- **ZIP** —— 选择一个压缩包。其中层级最浅的 `SKILL.md` 会成为技能包，其同级资源会
  一并带上。压缩包由应用内的零依赖读取器读取：zip64、加密条目、未知压缩方法、
  绝对路径以及 `..` 逃逸都会被拒绝。

选择安装位置（全局 `~/.dsh/skills`，或某个工作区的 `.dsh/skills`）和名称（kebab-case，
从来源预填）。安装从不覆盖：已存在的名称会被报告为已跳过。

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

## 配置

bundle 行接受常规的可选配置：

```yaml
- id: skill-manager
  name: 'dsh-plugin-manager'
  config:
    dshHome: ~/.dsh          # where the global skill root and overrides live
    agentsHome: ~/.agents    # the agents-style global root
    customSkillDirs: []      # extra roots, ranked 300
    enabled: true            # set false to mount nothing
```

当 `@deepseek-ai/dsh-skill-filesystem` 被挂载时，`customSkillDirs` 也会纳入该插件的行。

## 目录结构

```
src/shared/     types and constants shared by both halves
src/host/       scan → merge → enablement → catalog → lifecycle/cleanup → routes,
                plus the shadow provider
src/client/     the panel: data flow, filters, cards, dialogs (settings, restore,
                notice), styles
tests/          unit tests for the pure logic, render tests for the components
scripts/        esbuild pipelines (host ESM, client CJS envelope, test bundles)
docs/           field reference and the lifecycle/design plan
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
npm run test       # 80 assertions: parsing, merging, enablement, provider contract,
                   # remembered view state, and server-rendered component tests
```

有两个构建期保证值得了解：

- 客户端 bundle 将 `react` 与 `react-dom` 保持为 **external**。打包其中任何一个都会
  带入第二份 React，并在运行时产生 “Invalid hook call”；构建会断言没有这类东西混入。
- 样式表只使用宿主 token `--dsw-alias-*`，没有任何字面颜色值，因此浅色与深色主题
  都无需按主题写规则即可工作。

`scripts/preview/build-preview.mjs` 会把真实组件渲染成静态页面以便目视检查 —— 预览由
实际发布的组件生成，因此不会与用户看到的内容产生偏差。`docs/screenshot.png` 就是用
Playwright 渲染该页面后截取的。

## 设计文档

- [docs/skill-fields.md](docs/skill-fields.md) —— 技能行的每个字段、四种 scope × state
  组合，以及其中哪些会让 `/name` 保持可用。
- [docs/plan-workspace-config-lifecycle.md](docs/plan-workspace-config-lifecycle.md)
  —— 设置界面、工作区配置生命周期（保留、恢复提示、显式清理）的设计与实现记录（中文）。
- [CHANGELOG.md](CHANGELOG.md) —— 版本变更记录。

## 限制

- 只有“技能”标签页可用。拓展、MCP 与智能体是可见的入口占位，尚无行为。
- 由 provider 提供的技能无法从面板删除或编辑；其文件属于某个包。
- 符号链接的技能可以切换启用状态，但不能就地删除或编辑。
- 删除会把技能包移动到它旁边的 `.trash` 目录；不会真正销毁任何内容。
- 所有路由仅限 loopback。远程或经代理的浏览器会话会被拒绝。
- 回收与恢复询问是**懒执行**的：发生在宿主启动或打开面板/设置时，因此“到期”与
  “真正删除”之间最多差一个“下次打开”的间隔。
- 路径按 `realpath` 归一：符号链接 / 目录联接与目标目录共享同一份配置；只有目录已不存在、
  无法解析时才回退到字面归一。
- 右上角的选择器**只列出 GUI 工作区注册表里的项**，与会话目录无关，因此始终与左侧列表
  一致（早期版本会把“仅被会话使用”的目录也列进去，出现左侧 2 个、选择器 3 个的情况）。
- 面板**不做轮询**。每次"读取真相"的入口都会触发一次完整刷新：打开/重新进入技能管理、
  在面板内部切换页面（拓展 / MCP / 技能 / 智能体）、切换来源筛选（全部 / 全局 / 工作区 /
  拓展 / 内置）、切换工作区、点击刷新按钮、以及任何一次改动后的回读。如果当前选中项已
  不存在，那次读取会直接切到一个仍然存在的工作区。滚动位置只在切换工作区时归零，
  页面切换与重新进入都会保留原来的位置记忆。
- **配置何时生效**：面板里的启用/禁用切换会**立即写入**，面板随即显示新状态，**新的对话**
  从一开始就使用它。**已经存在的对话不会中途改变**：要等该 agent 结束，或你打断并重新
  输入指令之后才生效；DSH 重启后同样生效。技能文件在面板之外被改动的，点刷新/切页/重新
  进入即可重新扫描（读取永远不使用过期缓存）。

## 许可证

MIT
