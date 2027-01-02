# npm 发布流程

当前状态：`0.9.1` 已于 2027-01-02 通过 Trusted publishing 发布成功（`v0.9.1` 标签触发
`publish.yml`，GitHub Actions 运行 `53256947897`；`dist-tags.latest = 0.9.1`，带 provenance，
`repository` 指回本仓库）。首次发布 `0.9.0` 由账号手动完成，之后的版本走无令牌发布。
`dsh-plugin-manager` 已被另一项目占用，不能使用。

## 一次性准备（由包所有者完成）

1. 在 npm 账号上开启双重验证；确认要发布的机器上已登录：

   ```bash
   npm login --registry=https://registry.npmjs.org
   npm whoami
   ```

   账号必须拥有 `dsh-agent-plugin-manager` 这个包名（未被占用时，首次发布会把它登记到该
   账号下）。

2. 发布前校验：

   ```bash
   npm ci
   npm run verify
   npm pack --dry-run
   ```

3. **首次发布**（唯一必须使用 npm 登录或令牌的一步）：

   ```bash
   npm publish --access public
   ```

   如果返回下面的错误，说明账号要求 2FA 或当前令牌没有开启 2FA bypass；与包内容无关：

   ```text
   403 ... Two-factor authentication or granular access token with bypass 2fa enabled is required to publish packages.
   ```

   两种处理方式（任选其一）：

   **方式 A：使用 6 位验证码（TOTP）**

   在运行发布的机器上执行（验证码来自绑定到 npm 账号的验证器，不要写入仓库或聊天）：

   ```bash
   npm publish --access public --otp=<6-DIGIT-CODE>
   ```

   **方式 B：一次性 Granular Access Token（开启 bypass 2FA）**

   1. 打开 npmjs.com → Access Tokens → Generate New Token → Granular Access Token。
   2. 过期时间选择最短可用值；Packages and scopes 选择 Read and write（新包尚未存在时可先选
      All packages，发布后立即撤销该令牌）。
   3. 勾选 **Bypass two-factor authentication for publish**。
   4. 在 PowerShell 中发布（令牌只写入临时配置文件，发布后删除并撤销）：

      ```powershell
      $token = Read-Host 'npm token'
      $rc = Join-Path $env:TEMP 'npm-publish.npmrc'
      "//registry.npmjs.org/:_authToken=$token" | Set-Content -NoNewline -Encoding ascii $rc
      npm publish --access public --registry=https://registry.npmjs.org --userconfig $rc
      Remove-Item $rc -Force
      Remove-Variable token
      ```

   5. 发布成功后立即在 npm 账号中撤销该令牌。

   其他常见失败：`ENEEDAUTH` 表示未登录；`EOTP` 需要输入 2FA 验证码；没有 2FA 提示的
   `403` 表示包名被占用或账号没有发布权限。

4. 验证发布结果：

   ```bash
   npm view dsh-agent-plugin-manager version repository dist.tarball
   ```

   确认 `repository` 指向 `https://github.com/Red-More/dsh-plugin-manager`，并打开
   `https://www.npmjs.com/package/dsh-agent-plugin-manager` 检查包页面的仓库链接。

5. 配置 Trusted publishing（已完成并验证；之后不再需要令牌，CI/CD 自动发布）：在 npm 包页的
   **Settings → Trusted Publisher** 选择 GitHub Actions，填写：

   - Owner：`Red-More`
   - Repository：`dsh-plugin-manager`
   - Workflow filename：`publish.yml`
   - Environment：留空
   - Allowed actions：勾选 `npm publish`（2026-09-03 之后创建的配置默认只允许 stage
     publish，不勾选 `npm publish` 时工作流里的 `npm publish` 会被拒）

   保存后 **2 天内需要完成一次成功发布**，否则该 trusted publisher 配置会过期，需要
   删除后重新创建（已在 2027-01-02 用 `v0.9.1` 完成首次 OIDC 发布验证）。包级 Publishing access 保持默认的
   `Require two-factor authentication or a granular access token with bypass 2fa enabled`
   即可，OIDC 发布不受该设置限制。

## 后续版本（无令牌，由标签触发）

1. 首次手动发布 `0.9.0` 之后，后续版本按语义化版本升级并创建标签（`npm version patch`
   同时创建 `v*` 标签，且与 `package.json` 版本一致）：

   ```bash
   npm version patch   # 或 minor / major；生成 vX.Y.Z 标签
   git push origin main --follow-tags
   ```

2. 标签 `v*` 会触发 [publish.yml](../.github/workflows/publish.yml)。工作流先检查标签与
   `package.json` 版本一致，再执行 `npm run verify`、检查已提交构建产物，最后执行
   `npm publish --provenance --access public`（通过 GitHub OIDC 认证，不读取长期令牌）。

3. 如果没有推送 tags 的权限或 git HTTPS 被网络阻断，可以用 GitHub API 创建
   `refs/tags/vX.Y.Z` 指向对应提交。

4. 首次 OIDC 发布 `0.9.1` 已完成；npm 提示发布后可能需要几分钟才可查询，可用
   `npm view dsh-agent-plugin-manager dist-tags.latest` 轮询确认。

## 安全约定

- 不把 `.npmrc`、npm 令牌、GitHub 令牌或调试日志提交到仓库，也不写进 PR/issue 正文。
- 首次发布后，凭据只保留在本机 npm 登录状态；CI 使用 OIDC，不需要 `NPM_TOKEN` secret。
- 如曾经使用过 `NPM_TOKEN`，完成 Trusted publishing 配置后应立即撤销。
- 发布前确认 `npm pack --dry-run` 文件列表只包含 `dist/`、`client.js`、`cordis.patch.yml`、
  `locale/`、`icon.svg`、README、CHANGELOG、LICENSE 与 `package.json`。

## 发布状态的检查

- npm：`npm view dsh-agent-plugin-manager dist-tags.latest` 当前应返回 `0.9.1`；
  `npm view dsh-agent-plugin-manager@0.9.1 dist.attestations` 应包含 provenance。
- 插件市场：各目录的条目审核通过后，会用 npm 包生成一键安装命令；没有 npm 包时只显示
  仓库链接（浏览模式）。
