import type { OrcaWorkerApi } from 'orca/worker';
import type {
  CopyLinkInput,
  CopyLinkOutput,
  CopyUrlInput,
  CopyUrlOutput,
  ListTargetsOutput,
  WorkspaceTarget,
} from './protocol';
import {
  copyToClipboard,
  ensureCodeWebUrl,
  listLocalBotDirs,
  listPairedBotDirs,
  listWorktreesFromPairedEnvironments,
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

async function notify(orca: OrcaWorkerApi, title: string, body: string): Promise<void> {
  try {
    await orca.host.call('notifications.show', { title, body });
  } catch {
    // ignore notification failure
  }
}

async function copyTargetLink(
  orca: OrcaWorkerApi,
  input: CopyLinkInput,
): Promise<CopyLinkOutput> {
  const label = input.name || input.path.split('/').pop() || input.path;
  await setStatusBar(orca, `准备 ${label}…`, 'accent');

  try {
    const settings = await readSettings(orca);
    const url = await ensureCodeWebUrl(input.path, input.hostId, settings, (m) =>
      orca.log(m),
    );
    const copied = await copyToClipboard(url);
    await setStatusBar(orca, 'vscode link', 'neutral');

    if (copied) {
      await notify(
        orca,
        '已复制 VS Code Web 链接',
        `${label} 已就绪，链接已复制到剪贴板，在浏览器标签页粘贴即可打开：${url}`,
      );
      return {
        ok: true,
        url,
        copied: true,
        message: `已复制 ${label} 的 VS Code Web 链接，在浏览器标签页粘贴即可打开。`,
      };
    }

    await notify(
      orca,
      'VS Code Web 链接已就绪',
      `${label} 已就绪，但未能自动写入剪贴板，请手动复制：${url}`,
    );
    return {
      ok: true,
      url,
      copied: false,
      message: `${label} 服务已就绪，但未能自动写入剪贴板，请从下方手动复制链接。`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    orca.log(`Failed to prepare VS Code Web link: ${message}`);
    await setStatusBar(orca, 'vscode link', 'warning');
    await notify(orca, 'vscode link 复制链接失败', message);
    return { ok: false, copied: false, message };
  }
}

async function copyUrlAgain(
  orca: OrcaWorkerApi,
  input: CopyUrlInput,
): Promise<CopyUrlOutput> {
  const copied = await copyToClipboard(input.url);
  if (copied) {
    const labelPrefix = input.label ? `${input.label} 的` : '';
    await notify(
      orca,
      '已复制 VS Code Web 链接',
      `${labelPrefix}链接已复制到剪贴板，在浏览器标签页粘贴即可打开：${input.url}`,
    );
    return {
      ok: true,
      copied: true,
      message: `已再次复制${labelPrefix}链接到剪贴板，在浏览器标签页粘贴即可打开。`,
    };
  }
  return {
    ok: false,
    copied: false,
    message: '未能自动写入剪贴板，请手动复制上方显示的链接。',
  };
}

export default function activate(orca: OrcaWorkerApi) {
  orca.log('vscode link plugin activated.');

  orca.panels.handle('vscodeWeb.listTargets', async () => {
    return listWorkspaceTargets(orca);
  });

  orca.panels.handle('vscodeWeb.copyLink', async (input: CopyLinkInput) => {
    return copyTargetLink(orca, input);
  });

  orca.panels.handle('vscodeWeb.copyUrl', async (input: CopyUrlInput) => {
    return copyUrlAgain(orca, input);
  });

  orca.commands.register('vscode-web.open', async () => {
    orca.panels.post('vscodeWeb.refresh', { reason: 'statusBarClick' });
    try {
      await openPickerPanelInOrca('vscode-web', (m) => orca.log(m));
    } catch (err) {
      orca.log(`Could not auto-open picker panel via CLI: ${String(err)}`);
      await notify(
        orca,
        'vscode link',
        '请在右侧栏点击「vscode link」图标，选择项目以复制 VS Code Web 链接。',
      );
    }
    return 'Opened vscode link picker';
  });
}
