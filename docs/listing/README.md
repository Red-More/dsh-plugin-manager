# 收录核对与提交记录

核对日期：2027-01-02（北京时间）。

## 1. 收录机制核对结论

| 任务中的说法 | 核对结果 | 依据 |
| --- | --- | --- |
| 仓库需为公开状态 | 属实。`Red-More/dsh-plugin-manager` 为 public、未归档，许可证 MIT | GitHub API `GET /repos/Red-More/dsh-plugin-manager` |
| 添加 `dsh-plugin`、`deepseek-harness`、`dsh` 等 Topic | 属实。`dsh-plugin` 是各目录发现仓库的主要信号，但不是唯一条件 | 1024Store `CONTRIBUTING.md`；dsh.so `/submit` 收录说明；awesome-dsh-plugin `contributing.md` |
| `package.json` 需有合法的 `dsh.bundle.patch`、许可证、仓库地址、关键词 | 属实。awesome-dsh-plugin 与 dsh.so 会检查 `dsh.bundle`；仅 `dsh.client` 不能安装 | awesome-dsh-plugin `contributing.md`；dsh.so 提交页“Acceptance criteria” |
| 根目录需有 LICENSE（MIT / Apache-2.0） | 属实。本项目为 MIT，`LICENSE` 在根目录 | 仓库根目录与 npm registry 元数据 |
| 加 Topic 后各站点都会自动收录 | 不完全属实。**dsh.so** 会按 `dsh-plugin` / `dsh-pack` Topic 自动索引；**1024Store** 有自动抓取流程，也接受目录 PR；**awesome-dsh-plugin** 需要手动提交 PR（每个插件一个 YAML，PR 最多 3 条） | 各站点文档 |
| npm 发布后进入一键安装列表 | 基本属实，但 **npm 发布不是收录前提**：没有 npm 包时目录条目以“浏览模式”展示，只是没有一键安装命令；dsh.so 会自动回退到源码仓库 | 1024Store `CONTRIBUTING.md`；dsh.so 提交页 |
| 可直接使用 `dsh-plugin-manager` 作为 npm 包名发布 | **不属实**。该 npm 名称已被另一个项目占用（`hrhgit/deepseek-harness-plugin-manager`，最新 `0.2.0`） | `https://registry.npmjs.org/dsh-plugin-manager` |

## 2. 项目实际功能边界

- 已实现：技能（浏览、从 GitHub / 本地文件夹 / ZIP 安装、预览与编辑、按工作区启停）、
  预置子智能体、规则、经官方 Connectors 服务读写的 MCP 服务器、模块开关。
- 「拓展」标签页目前只是入口占位（第三方插件包尚未实现）。
- 本管理器**不**安装、启停或卸载 DSH 运行时 npm bundle；那些由 DSH 自带的插件管理器负责。
- 命名沿用 Claude Code 的插件模型：技能、子智能体、规则、MCP 服务器对应
  Claude Code 插件的 `skills/`、`agents/`、规则约定与 `.mcp.json` 组件。
  对应关系见根目录 `README.md` 的「与 Claude Code 插件的对应」。

## 3. 已完成的改动

- 对外名称：**DSH 插件管理器** / **DSH plugin manager**；侧边栏入口：**插件管理** /
  **Plugin manager**。
- npm 包名：`dsh-plugin-manager` 被占用，改用 `dsh-agent-plugin-manager`（`0.9.0`）；
  仓库名、状态目录与 API 前缀保持不变以兼容已有配置。
- 同步更新 `package.json`、`package-lock.json`、`cordis.patch.yml`、`locale/*.json`、
  客户端回退元数据、`i18n.ts`、README 中英文、`CHANGELOG.md`。
- 移除了仓库内的界面截图与 `screenshots.json`：当前界面仍有待修问题，暂不发布截图；
  「拓展」标签页的插件管理界面功能请求见
  [#16](https://github.com/Red-More/dsh-plugin-manager/issues/16)。
- 新增 `.github/workflows/publish.yml`：`v*` 标签触发，OIDC trusted publishing +
  provenance 发布到 npm。
- GitHub 仓库描述与 Topics 已更新（13 个 Topic，包含 `dsh-plugin`、`dsh-bundle`、
  `deepseek-harness`、`dsh`、`plugin-manager`、`skills`、`mcp`、`rules` 等）。
- 验证：`npm run verify` 通过（typecheck + build + 333 项测试）；`npm pack` 产物可安装到
  干净临时 DSH profile，`dsh --dump-config` 能组合出 `dsh-agent-plugin-manager` 行。
  临时 profile 已删除。

## 4. 收录提交

| 平台 | 提交内容 | 状态 |
| --- | --- | --- |
| awesome-dsh-plugin | 条目副本 `docs/listing/Red-More__dsh-plugin-manager.yml`；PR [#29009](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/29009) | 自动检查 `check` 通过，`mergeable: clean`，等待维护者评审 |
| 1024Store（目录仓库 `imsai-sh/awesome-deepseek-harness-plugins`） | 条目副本 `docs/listing/red-more--dsh-plugin-manager.json`；PR [#1374](https://github.com/imsai-sh/awesome-deepseek-harness-plugins/pull/1374) | PR 已提交；审核机器人指出的日期问题已修正；上游工作流当前 `startup_failure`（仓库侧工作流问题，与本条目内容无关） |
| dsh.so | `POST https://www.dsh.so/api/submit`（仓库地址 + 客户端生成的 registry entry，服务端重新抓取检查） | 已受理，提交 ID `eb114029b409555fe4139e9ba1423323`；等待审核/索引；当前索引尚未出现该条目。提交时曾附带 `docs/screenshot.png` 作为预览图，该图片已从仓库移除；若条目因预览图或界面问题需要调整，待界面修复后重新提交 |

## 5. 尚未完成与阻塞

- **npm 首次发布**：本机没有已登录的 npm 凭据（`npm whoami` 返回 `ENEEDAUTH`），无法执行
  `npm publish`。包名 `dsh-agent-plugin-manager` 在核对时未被占用，但只有拥有该名字的 npm
  账号可以首次发布。首次发布后，在 npm 包设置中添加 Trusted publishing（仓库
  `Red-More/dsh-plugin-manager`、工作流 `publish.yml`、环境留空），之后推送 `v*` 标签即可
  无令牌发布。
- 两个目录 PR 处于待评审/合并状态；合并前 1024Store 线上不会出现新条目。
- dsh.so 提交待审核；其自动索引也可能在后续抓取中自行收录。

## 6. 参考

- Claude Code 插件概览：<https://code.claude.com/docs/en/plugins/overview>
- Claude Code 安装与管理插件：<https://code.claude.com/docs/en/plugins/install>
- awesome-dsh-plugin 贡献指南：<https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md>
- 1024Store 贡献指南：<https://github.com/imsai-sh/awesome-deepseek-harness-plugins/blob/main/CONTRIBUTING.md>
- dsh.so 提交页：<https://www.dsh.so/submit/>
