# vscode link (Orca Plugin)

在 Orca 浏览器标签页中一键打开本机或远端 SSH 开发机的 VSCode Web，统一整合编辑代码与 Git 树 Review 体验。

## 功能特性

- **统一入口**：底部状态栏常驻 `vscode link` 按钮，右侧栏提供项目与 Bot 目录选择面板（带经典 VSCode 单色图标）。
- **本机 + 远端全兼容**：
  - 本机项目：自动确保本机 `code serve-web` 运行在 `127.0.0.1:8765` 并直接新开浏览器标签页。
  - 远端开发机项目：自动通过 SSH 确保远端 `code-server` 仅监听远端 `127.0.0.1:8765`（不对外暴露端口），并在本机建立后台 SSH 隧道映射到 `http://127.0.0.1:<port>`。
- **可选 Bot 目录**：支持一键切换显示本机与远端配对服务器下的所有 Bot 家目录（便于查看/编辑 `MEMORY.md`、`SOUL.md`、`skills/`）。

## 安装方式

确保在 Orca `Settings → Plugins` 中已开启插件功能，然后在终端执行：

```bash
orca plugin install Maylisten/orca-vscode-link
```

> 首次安装会提示审批插件权限（`trusted-worker` 与工作区读写权限），复制终端打印的带 `--approve <fingerprint>` 命令确认一次即可。

## 更新插件

```bash
orca plugin update --all
```

> 也可在 Orca `Settings → Plugins` 界面中点击更新。从同一仓库更新且未新增权限时无需重新审批。

## 插件设置（可选）

在 Orca `Settings → Plugins → vscode link` 中可配置：

- **本地起始端口**（默认 `8765`）
- **远端开发机监听端口**（默认 `8765`）
- **远端 SSH 目标映射**（可选 JSON，仅当自动识别 SSH 目标失败时覆盖，如 `{"n37-121-012": "xuhan.57@10.37.121.12"}`）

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
