# vscode link

> [English](./README.md) | **简体中文**

一个 **Orca** 插件：一键启动本机或远端 SSH 开发机（以及 Bot 目录）的 **VS Code Web** 服务与安全隧道，并将可直接访问的链接复制到剪贴板，在 Orca 浏览器标签页中粘贴即可完成代码编辑与 Git 树 Review。

## 核心特性

- **状态栏入口 + 侧边栏选择器**：在 Orca 底部状态栏提供 `vscode link` 按钮，点击后在右侧栏列出当前所有本机与远端配对服务器的项目、worktree 及可选的 Bot 目录，支持关键词实时过滤。
- **本机项目一键复制链接**：自动确保本机 `code serve-web` 运行在 `127.0.0.1:8765`，并将对应目录的 VS Code Web 链接复制到剪贴板。
- **远端开发机安全隧道**：自动通过 SSH 确保远端 `code-server` 仅监听远端 `127.0.0.1:8765`（不对外暴露内网/公网端口），在本机自动建立后台 SSH 端口转发并复制就绪链接（`http://127.0.0.1:<port>/?folder=<path>`）。
- **支持查看 Bot 目录**：开启「显示 Bot 目录」开关，即可浏览并编辑本机与远端 `~/.orca/bots/*` 目录（如 `SOUL.md`、`MEMORY.md`、`skills/`）。

## 前置条件

- **Orca 桌面端** `>= 1.4.274`，并在 **Settings → Plugins** 中开启插件系统。
- **本机项目**：已安装 VS Code 且 `code` 命令可用。
- **远端 SSH 项目**：本机已配置免密 SSH 连接，且远端主机已存在 VS Code Server（`~/.vscode-server` 或 `code` CLI）。

## 安装方式

```bash
orca plugin install Maylisten/orca-vscode-link
```

首次安装会提示审批插件权限（`trusted-worker`、工作区只读、通知与插件设置权限），复制终端打印的 `orca plugin install ... --approve <fingerprint>` 命令确认一次即可。

### 更新插件

```bash
orca plugin update --all
```

也可在 Orca **Settings → Plugins** 界面中点击更新。同一仓库升级且未新增权限时无需重新审批。

### 卸载插件

```bash
orca plugin uninstall maylisten.vscode-web
```

## 插件设置（可选）

在 Orca **Settings → Plugins → vscode link** 中可调整：

| 设置项 | 默认值 | 说明 |
| --- | --- | --- |
| `localBasePort` | `8765` | 本机 VS Code Web 监听端口；远端 SSH 隧道会自动从该端口之后分配固定本地端口。 |
| `remotePort` | `8765` | 远端主机 `127.0.0.1` 上运行 `code-server` 的端口。 |
| `sshTargetMap` | `{}` | 可选 JSON 映射，当自动识别 SSH 目标失败时按主机/环境名覆盖，例如 `{"dev-box": "user@10.0.0.12"}`。 |

## 使用说明

- **Copy Link 交互流程**：点选任意本机或远端项目后，插件不会强制切换当前工作区，而是在后台拉起服务/安全隧道并自动将就绪的 `http://127.0.0.1:<port>/?folder=...` 链接复制到剪贴板；在 Orca 新建浏览器标签页（或任意浏览器标签页）中粘贴即可打开。面板同时会保留最近一次复制的链接，支持随时点击「再次复制」。
- **剪贴板粘贴**：在 Orca 内置浏览器标签页中请直接使用键盘快捷键 `Cmd+V` / `Ctrl+V` 粘贴，避免使用右键菜单的 Paste。

## 发布新版本（维护者）

```bash
# 1. 更新 orca-plugin.json 中的 version（如 0.1.1）
# 2. 校验插件
orca plugin validate .
# 3. 提交并打 tag 推送
git add -A && git commit -m "release: v0.1.1"
git tag v0.1.1
git push origin main --tags
```

## 开源协议

[MIT](./LICENSE)
