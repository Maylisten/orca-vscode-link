# vscode link

> [English](./README.md) | **简体中文**

一个 **Orca** 插件：在 Orca 浏览器标签页中一键打开本机或远端 SSH 开发机（以及 Bot 目录）的 **VS Code Web**，无需切出 Orca 即可完成代码编辑与 Git 树 Review。

## 核心特性

- **状态栏入口 + 侧边栏选择器**：在 Orca 底部状态栏提供 `vscode link` 按钮，点击后在右侧栏列出当前所有本机与远端配对服务器的项目、worktree 及可选的 Bot 目录，支持关键词实时过滤。
- **本机项目一键直开**：自动确保本机 `code serve-web` 运行在 `127.0.0.1:8765`，并在当前工作区新开浏览器标签页加载对应目录。
- **远端开发机安全隧道**：自动通过 SSH 确保远端 `code-server` 仅监听远端 `127.0.0.1:8765`（不对外暴露内网/公网端口），并在本机自动建立后台 SSH 端口转发（`http://127.0.0.1:<port>/?folder=<path>`）。
- **支持查看 Bot 目录**：开启「显示 Bot 目录」开关，即可浏览并编辑本机与远端 `~/.orca/bots/*` 目录（如 `SOUL.md`、`MEMORY.md`、`skills/`）。

## 前置条件

- **Orca 桌面端** `>= 1.4.274`，并在 **Settings → Plugins** 中开启插件系统。
- **本机项目**：已安装 VS Code 且 `code` 命令可用。
- **远端 SSH 项目**：本机已配置免密 SSH 连接，且远端主机已存在 VS Code Server（`~/.vscode-server` 或 `code` CLI）。

## 安装方式

```bash
orca plugin install Maylisten/orca-vscode-link
```

首次安装会提示审批插件权限（`trusted-worker` 与工作区读写权限），复制终端打印的 `orca plugin install ... --approve <fingerprint>` 命令确认一次即可。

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

- **无头配对服务器工作区（如远端 Bot 对话）**：由于 Orca 当前不支持通过 CLI 直接往无头配对服务器的顶部标签栏插入浏览器标签页，插件不会强制切走你当前的工作区，而是在后台拉起隧道后自动将就绪的 `http://127.0.0.1:<port>/?folder=...` 链接复制到剪贴板，在当前顶部新建浏览器标签页粘贴打开即可。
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
