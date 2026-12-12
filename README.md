# vscode link — Orca Plugin

Open local or remote SSH workspaces (and Orca Bot directories) in **VS Code Web** directly inside an Orca browser tab — edit code and review Git diffs without leaving Orca.

在 **Orca** 浏览器标签页中一键打开本机或远端 SSH 开发机的 **VS Code Web**（含 Bot 目录），不用切出 Orca 就能完成代码编辑与 Git 树 Review。

---

## Features / 核心特性

- **Status Bar & Sidebar Picker / 状态栏按钮 + 侧边栏项目选择器**  
  Adds a `vscode link` button to Orca's bottom status bar and a dedicated sidebar panel listing all your local and paired remote projects, worktrees, and optional Bot directories.
- **Local & Remote SSH Support / 本机与远端开发机全兼容**  
  - **Local workspaces**: Automatically starts `code serve-web` on `127.0.0.1:8765` and opens a new Orca browser tab pointing to the selected folder.
  - **Remote SSH / paired servers**: Automatically ensures remote `code-server` listens only on remote `127.0.0.1:8765` (never exposed to LAN/WAN) and creates a background SSH local port-forward (`http://127.0.0.1:<port>/?folder=<path>`).
- **Bot Directory Toggle / 支持查看 Bot 目录**  
  Optionally toggle **显示 Bot 目录** to browse and edit local & remote `~/.orca/bots/*` workspaces (`SOUL.md`, `MEMORY.md`, `skills/`, etc.).

---

## Installation / 安装

Make sure plugins are enabled in Orca (**Settings → Plugins**), then run:

```bash
orca plugin install Maylisten/orca-vscode-link
```

> On first install, Orca will display the plugin's permissions (`trusted-worker`, workspace read/write) and print an `orca plugin install ... --approve <fingerprint>` command to confirm.

### Update / 更新

```bash
orca plugin update --all
```

Or click **Update** in Orca **Settings → Plugins**. Updates from the same repository without new permissions keep your existing approval.

---

## Settings / 插件设置（可选）

Configure under **Settings → Plugins → vscode link**:

| Setting | Default | Description |
| --- | --- | --- |
| `localBasePort` | `8765` | Local port for local VS Code Web; remote SSH tunnels auto-allocate deterministic ports above this. |
| `remotePort` | `8765` | Port on remote hosts (`127.0.0.1`) where `code-server` listens. |
| `sshTargetMap` | `{}` | Optional JSON map overriding SSH target per host/env name, e.g. `{"n37-121-012": "user@10.37.121.12"}`. |

---

## Release / 维护与发版

```bash
# 1. Bump version in orca-plugin.json
# 2. Validate manifest & files
orca plugin validate .
# 3. Commit, tag, and push
git add -A && git commit -m "release: v0.1.1"
git tag v0.1.1
git push origin main --tags
```

## License

[MIT](./LICENSE)
