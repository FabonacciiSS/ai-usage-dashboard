# AI Usage Dashboard

一个本地桌面仪表盘，把散落在多个网页/控制台里的 AI 用量与额度汇总到一个窗口，避免反复登录查看。界面跟随系统深浅色，也可在右上角手动切换 系统 / 浅色 / 深色。

[![下载 Windows 版](https://img.shields.io/badge/%E4%B8%8B%E8%BD%BD-Windows_x64_%E5%8D%95%E6%96%87%E4%BB%B6-1D1D1F?style=for-the-badge&labelColor=3A3A3C)](https://github.com/FabonacciiSS/ai-usage-dashboard/releases/latest/download/AIUsage.exe)

约 75 MB · 单文件 exe，双击即用，不用装 Node.js、Python，也不用开终端 · 未签名，SmartScreen 提示时选「更多信息 → 仍要运行」

下载后得到 `AIUsage.exe`，放在任意目录都能运行。

![AI Usage Dashboard](assets/dashboard.png)

## 支持的数据源

- **ChatGPT Codex** — 当前套餐的 Codex 用量窗口（5 小时 / 每周 / 每月，取决于套餐）百分比和重置时间。
- **API Gateway** — 任意 OpenAI 兼容的网关 / 共享订阅接口的每日用量：限额、已用金额、剩余与请求数。
- **DeepSeek API** — 实时账户余额。
- **OpenCode Zen** — 按量付费的充值余额（与下面同一账号）。
- **OpenCode Go** — 多个账号（如 Github、Gmail）各自的 5 小时 / 每周 / 每月用量、Token 与额度。
- **其他 API Key（界面粘贴添加）** — DeepSeek、Moonshot/Kimi、OpenRouter 显示余额；Google Gemini、OpenAI、Anthropic 显示 Key 有效性与可用模型数。

所有数据由本机应用直接调用官方接口获取，刷新一次或在后台定时同步。

## 下载即用的 exe

从 [Releases 最新版](https://github.com/FabonacciiSS/ai-usage-dashboard/releases/latest/download/AIUsage.exe) 下载 `AIUsage.exe`，双击运行即可：

- 单文件便携版：首次运行会解压运行环境到临时目录，不会写入系统目录。
- 未做代码签名，SmartScreen 可能提示「已保护你的电脑」，点「更多信息 → 仍要运行」。
- API Key 放在 `%APPDATA%\codex-usage-desktop-dashboard\.env`（或 exe 旁边的 `.env`）：

```dotenv
DEEPSEEK_API_KEY=...
OPENCODE_GO_API_KEY_1=oc_sk_...
OPENCODE_GO_API_KEY_2=oc_sk_...
CAR360_API_KEY=...        # 可选，API Gateway 卡片
```

- Codex 卡片右上角的 **Reconnect** 会打开系统浏览器完成 ChatGPT 登录并自动保存令牌；不点也可以读取本机 opencode 的登录信息（`~/.local/share/opencode/auth.json`）。
- OpenCode Zen 余额共用 Gmail 账号的网页会话；会话过期时在 Zen 或 Gmail 卡片点一次 **Reconnect**，登录后即可恢复。

## 从源码启动

```bash
npm install
npm start
```

## 构建 exe

```powershell
npm install
.\tools\publish.ps1      # 生成 dist\AIUsage.exe
```

`package.json` 的 `build` 字段是 electron-builder 配置；`electronDist` 指向本地 `node_modules\electron\dist`，构建时不必重新下载 Electron。`.\tools\publish.ps1 -Folder` 可生成免打包的单目录版本（`dist\win-unpacked`）便于调试。

## 什么是 API Gateway 额度？

有的订阅是按"团队共享"提供的，会包装成一个 **OpenAI 兼容的 API 网关（gateway）** 供多个工具共用——例如 OpenCode 里配置为 custom provider，或通过 CC Switch 之类的工具接入 Codex/Claude。这类接口通常有**按天 / 按周 / 按月的额度限制**。本仪表盘的 **Gateway** 卡片就是用来实时跟踪这类共享订阅的额度，避免估算剩余。

你可以在 `src/main.js` 顶部把网关地址换成自己使用的任意 OpenAI 兼容网关即可复用该卡片（配合环境变量或 `~/.codex/auth.json` 中的 API key）。

## OpenCode Go 与 Zen

OpenCode Go 用量通过 **API key** 读取，不依赖浏览器登录：

```dotenv
# 两个账号各自的 service account / personal API key
OPENCODE_GO_API_KEY_1=oc_sk_...
OPENCODE_GO_API_KEY_2=oc_sk_...
```

放在项目 `.env`、上级目录 `.env` 或本机环境变量中均可（会按顺序合并读取）。

**OpenCode Zen** 是充值余额制（用的同一个 Gmail 账号），它的余额接口只接受网页会话。Zen 或 Gmail 卡片右上角的 **Reconnect** 用于刷新该会话，登录一次后即可长期自动读取；会话过期时再点一次即可。

> 说明：新版 OpenCode Console 把导航改为 Activity / Go / Models / Providers / Controls / Settings，并新增了 Service accounts（机器身份，用于 CI/自动化）、Go Teams 与 Extra Usage（额度用尽后使用余额）。Go 用量接口已支持 API key 直接调用，因此仪表盘不再需要为 Go 维护登录态。

## ChatGPT Codex 登录 / 重连

Codex 卡片右上角有 **Reconnect** 按钮：

1. 点击后会打开系统默认浏览器进入 ChatGPT 登录页（OpenAI 登录页带 Cloudflare 校验，无法在应用内嵌窗口完成）。
2. 登录完成后浏览器跳回本机 `http://localhost:1455/auth/callback`，应用捕获授权码并通过本机网络栈换取 OAuth 令牌。
3. 令牌用 Windows 凭据（DPAPI）加密保存在 `%APPDATA%\codex-usage-desktop-dashboard\codex-auth.json`，随后自动刷新 Codex 用量。不需要再运行 `opencode auth login`。

也可以继续使用已有的 opencode 登录（`~/.local/share/opencode/auth.json`）作为初始凭据。

> 说明：OpenAI 的访问令牌可能提前失效（API 返回 `token_expired`）。应用现在会在收到 401 时自动刷新一次并重试；只有刷新令牌也失效时才需要点 Reconnect。

## 添加其他 API Key

仪表盘里的 **Other API keys** 区域支持直接粘贴你自己的 API Key，自动识别服务商并显示对应数据：

| 服务商 | Key 特征 | 显示内容 |
| --- | --- | --- |
| DeepSeek | `sk-…`（探测识别） | 账户余额（¥） |
| Moonshot / Kimi | `sk-…`（探测识别） | 账户余额（¥） |
| OpenRouter | `sk-or-v1-…` | 剩余 credits（$） |
| Google Gemini API | `AIza…` 或 `AQ.…` | Key 有效 + 可用模型数（官方未公开用量接口） |
| OpenAI | `sk-…` / `sk-proj-…` | Key 有效 + 模型数（用量需 Admin key） |
| Anthropic | `sk-ant-…` | Key 有效 + 模型数（官方未公开用量接口） |

用法：在 **Other API keys** 输入框粘贴 Key，点 **Add key**。应用会按 Key 格式和探测接口识别服务商，成功后自动加入 **Sync all** 的同步列表。Key 使用 Windows 凭据加密（DPAPI）保存在本机 `%APPDATA%\codex-usage-desktop-dashboard\api-keys.json`，不写入仓库或日志；点卡片上的 **Remove** 可删除。

> Gemini 说明：Gemini API 的官方接口不返回剩余额度或累计用量（只有单次调用响应里的 token 数）。所以 Gemini 卡片只显示 Key 有效性与可用模型数，不伪造用量数字；真实配额请在 Google AI Studio 或 Cloud Monitoring 查看。

## 数据隐私

本项目只在你自己的电脑上运行，不会收集或上传任何数据：

- 所有 API Key 从本机环境变量或本目录下的 `.env` 文件读取（`.env` 已被 gitignore，不会进仓库）；在界面粘贴的其他 API Key 用 Windows 凭据加密保存在本机 `api-keys.json`。
- ChatGPT Codex 通过 Reconnect 登录得到的 OAuth 令牌同样用 Windows 凭据加密保存在本机 `codex-auth.json`。
- 用量数据直接请求官方接口，不经过第三方中转。
- OpenCode Go 登录会话用 Windows 凭据加密后仅保存在本机；明文 Cookie 导入后立即删除。
- 打开源码即可核对：凭据只出现在主进程，不会写入页面存储或任何日志。