# vscode link

> **English** | [简体中文](./README.zh-CN.md)

An [Orca](https://github.com/stablyai/orca) plugin that prepares **VS Code Web** servers and SSH tunnels for your local or remote workspaces (and Orca Bot directories) and copies a ready-to-paste link to your clipboard — paste it into any Orca browser tab to edit code and review Git diffs without leaving Orca.

## Features

- **Unified Status Bar & Sidebar Picker**: Adds a `vscode link` button to Orca's bottom status bar and a dedicated sidebar panel with a monochrome VS Code icon, listing all your local and paired remote projects, worktrees, and optional Bot directories.
- **Local Workspaces (Copy Link)**: Automatically ensures `code serve-web` is running on `127.0.0.1:8765` and copies the ready `http://127.0.0.1:8765/?folder=<path>` link to your clipboard.
- **Remote SSH & Paired Servers (Copy Link)**: Automatically starts remote `code-server` bound strictly to remote `127.0.0.1:8765` (never exposed to LAN/WAN), maintains a background SSH local port-forward, and copies the ready `http://127.0.0.1:<port>/?folder=<path>` link to your clipboard.
- **Optional Bot Directory Browser**: Toggle **Show Bot directories** to inspect or edit local and remote `~/.orca/bots/*` folders (`SOUL.md`, `MEMORY.md`, `skills/`, etc.).

## Prerequisites

- **Orca Desktop** `>= 1.4.274` with plugins enabled (**Settings → Plugins**).
- **Local projects**: VS Code installed with the `code` CLI available.
- **Remote SSH projects**: Passwordless SSH access to the remote host, with VS Code Server (`~/.vscode-server` or `code` CLI) present on the remote machine.

## Installation

```bash
orca plugin install Maylisten/orca-vscode-link
```

On first install, Orca will review the requested permissions (`trusted-worker`, workspace read, notifications, plugin settings) and print an `orca plugin install ... --approve <fingerprint>` command to confirm.

### Update

```bash
orca plugin update --all
```

Or click **Update** in **Settings → Plugins**. Updates from the same repository that do not request new permissions keep your existing approval.

### Uninstall

```bash
orca plugin uninstall maylisten.vscode-web
```

## Settings

Configure under **Settings → Plugins → vscode link**:

| Setting | Default | Description |
| --- | --- | --- |
| `localBasePort` | `8765` | Localhost port for local VS Code Web. Remote SSH tunnels deterministically allocate ports above this value. |
| `remotePort` | `8765` | Port on remote hosts (`127.0.0.1`) where `code-server` listens. |
| `sshTargetMap` | `{}` | Optional JSON map to override SSH targets per host/environment name, e.g. `{"dev-box": "user@10.0.0.12"}`. |

## Notes

- **Copy Link workflow**: Clicking any local or remote project starts the local VS Code Web server or remote SSH tunnel and copies the ready `http://127.0.0.1:<port>/?folder=...` URL to your clipboard without switching your current workspace. Paste the link into a new Orca browser tab (or any browser tab) to open it. The panel also keeps the most recently copied URL with a one-click **Copy again** button.
- **Clipboard pasting**: Use `Cmd+V` / `Ctrl+V` inside the embedded browser tab (native paste event) rather than the right-click **Paste** menu item.

## Releasing (Maintainers)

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
