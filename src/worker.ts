import type { OrcaWorkerApi } from 'orca/worker';
import type {
  ListTargetsOutput,
  OpenTargetInput,
  OpenTargetOutput,
  WorkspaceTarget,
} from './protocol';
import {
  ensureCodeWebUrl,
  listLocalBotDirs,
  listPairedBotDirs,
  listWorktreesFromPairedEnvironments,
  openBrowserTabInOrca,
  openPickerPanelInOrca,
  type ServerManagerSettings,
} from './server-manager';

interface WorkspaceListItem {
  id: string;
  kind: 'worktree' | 'folder';
  name: string;
  project?: string | null;
  projectId?: string | null;
  path: string;
  branch: string | null;
  hostId: string | null;
  status?: {
    state: string;
    unread: boolean;
    terminalCount: number;
    lastActivityAt: number | null;
  };
}

interface WorkspaceContextResult {
  workspaceId?: string;
  branch?: string;
  displayName?: string;
}

function isBotPath(folderPath: string): boolean {
  return folderPath.includes('/.orca/bots/') || folderPath.includes('\\.orca\\bots\\');
}

function formatHostLabel(hostId: string | null): string {
  if (!hostId || hostId === 'local') return '本机';
  return hostId.replace(/^(ssh|runtime):/, '');
}

async function readSettings(orca: OrcaWorkerApi): Promise<ServerManagerSettings> {
  const raw = (await orca.settings.get()) as Record<string, unknown>;
  const localBasePort =
    typeof raw.localBasePort === 'number' && Number.isFinite(raw.localBasePort)
      ? Math.trunc(raw.localBasePort)
      : 8765;
  const remotePort =
    typeof raw.remotePort === 'number' && Number.isFinite(raw.remotePort)
      ? Math.trunc(raw.remotePort)
      : 8765;

  let sshTargetMap: Record<string, string> = {};
  if (typeof raw.sshTargetMap === 'string' && raw.sshTargetMap.trim()) {
    try {
      const parsed = JSON.parse(raw.sshTargetMap) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (typeof v === 'string' && v.trim()) {
            sshTargetMap[k] = v.trim();
          }
        }
      }
    } catch {
      orca.log('Invalid sshTargetMap JSON in settings; ignoring.');
    }
  }

  return { localBasePort, remotePort, sshTargetMap };
}

async function listWorkspaceTargets(orca: OrcaWorkerApi): Promise<ListTargetsOutput> {
  const [ctx, listRes, pairedWorktrees, settings] = await Promise.all([
    orca.host.call('workspace.readContext') as Promise<WorkspaceContextResult | null>,
    orca.host.call('workspace.list', { includeStatus: true }) as Promise<{
      workspaces: WorkspaceListItem[];
    }>,
    listWorktreesFromPairedEnvironments((m) => orca.log(m)),
    readSettings(orca),
  ]);

  const [localBots, pairedBots] = await Promise.all([
    Promise.resolve(listLocalBotDirs()),
    listPairedBotDirs(pairedWorktrees, settings, (m) => orca.log(m)),
  ]);

  const currentWorkspaceId = ctx?.workspaceId ?? null;
  const workspaces = listRes?.workspaces ?? [];

  const localTargets: WorkspaceTarget[] = workspaces
    .filter((w) => typeof w.path === 'string' && w.path.length > 0)
    .map((w) => ({
      id: w.id,
      name: w.name,
      project: w.project ?? null,
      path: w.path,
      branch: w.branch ?? null,
      hostId: w.hostId ?? null,
      hostLabel: formatHostLabel(w.hostId ?? null),
      environmentName: null,
      isBot: isBotPath(w.path),
      isCurrent: w.id === currentWorkspaceId,
      lastActivityAt: w.status?.lastActivityAt ?? null,
    }));

  const pairedTargets: WorkspaceTarget[] = pairedWorktrees.map((w) => ({
    id: w.id,
    name: w.name,
    project: null,
    path: w.path,
    branch: w.branch,
    hostId: w.hostId,
    hostLabel: w.hostLabel,
    environmentName: w.environmentName,
    isBot: isBotPath(w.path),
    isCurrent: false,
    lastActivityAt: w.lastActivityAt,
  }));

  const botTargets: WorkspaceTarget[] = [...localBots, ...pairedBots].map((b) => ({
    id: b.id,
    name: b.name,
    project: 'Bot',
    path: b.path,
    branch: null,
    hostId: b.hostId,
    hostLabel: b.hostLabel,
    environmentName: b.environmentName,
    isBot: true,
    isCurrent: false,
    lastActivityAt: null,
  }));

  // Deduplicate by (hostLabel + path)
  const seen = new Set<string>();
  const merged: WorkspaceTarget[] = [];
  for (const item of [...localTargets, ...pairedTargets, ...botTargets]) {
    const key = `${item.hostLabel}::${item.path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }

  const targets = merged.sort((a, b) => {
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
    if (a.isBot !== b.isBot) return a.isBot ? 1 : -1;
    const ta = a.lastActivityAt ?? 0;
    const tb = b.lastActivityAt ?? 0;
    if (tb !== ta) return tb - ta;
    return a.name.localeCompare(b.name);
  });

  const currentTarget = targets.find((t) => t.isCurrent);
  const currentIsBot = currentTarget ? currentTarget.isBot : false;

  return {
    currentWorkspaceId,
    currentIsBot,
    targets,
  };
}

async function setStatusBar(
  orca: OrcaWorkerApi,
  text: string,
  tone: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' = 'neutral',
): Promise<void> {
  try {
    await orca.host.call('statusBar.update', {
      id: 'open-vscode-web',
      text,
      tone,
    });
  } catch {
    // statusBar.update may not be available in unit test mocks
  }
}

async function openTargetInTab(
  orca: OrcaWorkerApi,
  input: OpenTargetInput,
): Promise<OpenTargetOutput> {
  const label = input.name || input.path.split('/').pop() || input.path;
  await setStatusBar(orca, `启动 ${label}…`, 'accent');

  try {
    const settings = await readSettings(orca);
    const url = await ensureCodeWebUrl(input.path, input.hostId, settings, (m) =>
      orca.log(m),
    );
    const tabRes = await openBrowserTabInOrca(
      url,
      input.environmentName ?? null,
      (m) => orca.log(m),
    );
    await setStatusBar(orca, 'vscode link', 'neutral');

    if (tabRes.openedDirectly) {
      return {
        ok: true,
        url,
        message: `已在当前工作区新开标签页打开 ${label}`,
      };
    }

    if (tabRes.needsDesktopBridgeSetting) {
      return {
        ok: true,
        url,
        message:
          '请在 Orca 桌面端开启该主机的「允许此主机控制其工作区中的 Orca 浏览器标签页」开关以实现一键直开（本次链接已复制，可先 Cmd+V 打开）。',
      };
    }

    return {
      ok: true,
      url,
      message: tabRes.copiedToClipboard
        ? `${label} 隧道已就绪，链接已复制，可在当前顶部新建浏览器标签页 Cmd+V 打开。`
        : `${label} 隧道已就绪，请打开：${url}`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    orca.log(`Failed to open VSCode Web: ${message}`);
    await setStatusBar(orca, 'vscode link', 'warning');
    try {
      await orca.host.call('notifications.show', {
        title: 'vscode link 启动失败',
        body: message,
      });
    } catch {
      // ignore notification failure
    }
    return { ok: false, message };
  }
}

export default function activate(orca: OrcaWorkerApi) {
  orca.log('VSCode Web plugin activated.');

  orca.panels.handle('vscodeWeb.listTargets', async () => {
    return listWorkspaceTargets(orca);
  });

  orca.panels.handle('vscodeWeb.openTarget', async (input: OpenTargetInput) => {
    return openTargetInTab(orca, input);
  });

  orca.commands.register('vscode-web.open', async () => {
    orca.panels.post('vscodeWeb.refresh', { reason: 'statusBarClick' });
    try {
      await openPickerPanelInOrca('vscode-web', (m) => orca.log(m));
    } catch (err) {
      orca.log(`Could not auto-open picker panel via CLI: ${String(err)}`);
      try {
        await orca.host.call('notifications.show', {
          title: 'VSCode Link',
          body: '请在右侧栏点击「VSCode Link」图标选择要打开的项目。',
        });
      } catch {
        // ignore
      }
    }
    return 'Opened VSCode Web project picker';
  });
}
