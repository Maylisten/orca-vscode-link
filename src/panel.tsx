import {
  atom,
  Badge,
  Button,
  derived,
  EmptyState,
  Heading,
  Input,
  List,
  ListItem,
  on,
  plugin,
  read,
  Row,
  Separator,
  set,
  Spinner,
  Stack,
  Switch,
  Text,
  type PanelContext,
} from 'orca';
import type { WorkspaceTarget } from './protocol';

const targetsAtom = atom<WorkspaceTarget[]>('targets', []);
const queryAtom = atom<string>('query', '');
const showBotsAtom = atom<boolean>('showBots', false);
const loadingAtom = atom<boolean>('loading', true);
const copyingIdAtom = atom<string | null>('copyingId', null);
const lastCopiedIdAtom = atom<string | null>('lastCopiedId', null);
const lastCopiedUrlAtom = atom<string>('lastCopiedUrl', '');
const lastCopiedLabelAtom = atom<string>('lastCopiedLabel', '');
const statusTextAtom = atom<string>('statusText', '');
const statusToneAtom = atom<'neutral' | 'success' | 'danger'>('statusTone', 'neutral');

const filteredTargetsAtom = derived(() => {
  const q = read(queryAtom).trim().toLowerCase();
  const showBots = read(showBotsAtom);
  return read(targetsAtom).filter((item) => {
    if (item.isBot && !showBots) return false;
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      (item.project ?? '').toLowerCase().includes(q) ||
      (item.branch ?? '').toLowerCase().includes(q) ||
      item.path.toLowerCase().includes(q) ||
      item.hostLabel.toLowerCase().includes(q)
    );
  });
});

async function refreshTargets() {
  set(loadingAtom, true);
  try {
    const res = await plugin.request('vscodeWeb.listTargets', {});
    set(targetsAtom, res.targets);
    set(statusTextAtom, '');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    set(statusToneAtom, 'danger');
    set(statusTextAtom, `获取项目列表失败：${msg}`);
  } finally {
    set(loadingAtom, false);
  }
}

async function copyProjectLink(target: WorkspaceTarget) {
  if (read(copyingIdAtom)) return;
  set(copyingIdAtom, target.id);
  set(statusToneAtom, 'neutral');
  const isRemote = Boolean(target.hostId && target.hostId !== 'local');
  set(
    statusTextAtom,
    isRemote
      ? `正在准备 ${target.name} 的 SSH 隧道并复制链接…`
      : `正在启动 ${target.name} 的 VS Code Web 并复制链接…`,
  );

  try {
    const res = await plugin.request(
      'vscodeWeb.copyLink',
      {
        workspaceId: target.id,
        path: target.path,
        hostId: target.hostId,
        environmentName: target.environmentName,
        name: target.name,
      },
      { timeoutMs: 45000 },
    );
    if (res.ok && res.url) {
      set(lastCopiedIdAtom, target.id);
      set(lastCopiedUrlAtom, res.url);
      set(lastCopiedLabelAtom, target.name);
      set(statusToneAtom, res.copied ? 'success' : 'neutral');
    } else {
      set(statusToneAtom, 'danger');
    }
    set(statusTextAtom, res.message);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    set(statusToneAtom, 'danger');
    set(statusTextAtom, `复制链接失败：${msg}`);
  } finally {
    set(copyingIdAtom, null);
  }
}

async function copyLastUrlAgain() {
  const url = read(lastCopiedUrlAtom);
  if (!url || read(copyingIdAtom)) return;
  const label = read(lastCopiedLabelAtom);
  try {
    const res = await plugin.request('vscodeWeb.copyUrl', { url, label }, { timeoutMs: 10000 });
    set(statusToneAtom, res.ok ? 'success' : 'danger');
    set(statusTextAtom, res.message);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    set(statusToneAtom, 'danger');
    set(statusTextAtom, `重新复制失败：${msg}`);
  }
}

export function setup(ctx: PanelContext) {
  void refreshTargets();
  ctx.subscriptions.push(
    plugin.on('vscodeWeb.refresh', () => {
      void refreshTargets();
    }),
  );
  ctx.subscriptions.push(
    on('workspace.changed', () => {
      void refreshTargets();
    }),
  );
}

export default function VSCodeWebPickerPanel() {
  const loading = read(loadingAtom);
  const copyingId = read(copyingIdAtom);
  const lastCopiedId = read(lastCopiedIdAtom);
  const lastCopiedUrl = read(lastCopiedUrlAtom);
  const lastCopiedLabel = read(lastCopiedLabelAtom);
  const items = read(filteredTargetsAtom);
  const query = read(queryAtom);
  const showBots = read(showBotsAtom);
  const statusText = read(statusTextAtom);
  const statusTone = read(statusToneAtom);

  return (
    <Stack gap="sm">
      <Row justify="between" align="center">
        <Heading level={3}>vscode link</Heading>
        <Button
          variant="ghost"
          size="xs"
          icon="refresh"
          disabled={loading || copyingId !== null}
          onPress={() => {
            void refreshTargets();
          }}
        >
          刷新
        </Button>
      </Row>

      <Input
        label="搜索项目"
        labelHidden
        type="search"
        placeholder="按项目名、分支、路径或主机过滤…"
        value={query}
        onChange={(v) => set(queryAtom, v)}
      />

      <Row justify="between" align="center">
        <Text size="xs" muted>
          点选项目以启动服务并复制 VS Code Web 链接，在浏览器标签页粘贴即可打开
        </Text>
        <Switch
          label="显示 Bot 目录"
          checked={showBots}
          onChange={(checked) => set(showBotsAtom, checked)}
        />
      </Row>

      {statusText ? (
        <Text size="xs" tone={statusTone}>
          {statusText}
        </Text>
      ) : null}

      {lastCopiedUrl ? (
        <Stack gap="sm">
          <Row justify="between" align="center" gap="sm">
            <Text size="xs" muted>
              {lastCopiedLabel ? `已准备 ${lastCopiedLabel} 链接` : '最近复制的链接'}
            </Text>
            <Button
              variant="ghost"
              size="xs"
              disabled={copyingId !== null}
              onPress={() => {
                void copyLastUrlAgain();
              }}
            >
              再次复制
            </Button>
          </Row>
          <Text size="xs">{lastCopiedUrl}</Text>
        </Stack>
      ) : null}

      <Separator />

      {loading && items.length === 0 ? (
        <Row gap="sm" align="center">
          <Spinner label="加载项目中" />
          <Text size="sm" muted>
            正在读取工作区列表…
          </Text>
        </Row>
      ) : items.length === 0 ? (
        <EmptyState
          icon="folder"
          title="没有匹配的项目"
          description="请尝试清空搜索词，或打开「显示 Bot 目录」开关。"
        />
      ) : (
        <List label="可选项目列表">
          {items.map((item) => {
            const isCopying = copyingId === item.id;
            const isLastCopied = lastCopiedId === item.id;
            const descParts = [item.hostLabel];
            if (item.branch) descParts.push(item.branch);
            descParts.push(item.path);

            return (
              <ListItem
                key={item.id}
                icon={item.isBot ? 'bot' : 'folder'}
                title={item.project && item.project !== item.name ? `${item.project} / ${item.name}` : item.name}
                description={descParts.join(' · ')}
                current={item.isCurrent}
                disabled={copyingId !== null}
                onPress={() => {
                  void copyProjectLink(item);
                }}
              >
                {isCopying ? (
                  <Badge tone="accent">准备并复制…</Badge>
                ) : isLastCopied ? (
                  <Badge tone="success">已复制</Badge>
                ) : item.isCurrent ? (
                  <Row gap="sm" align="center">
                    <Badge tone="success">当前</Badge>
                    <Text size="xs" muted>
                      复制链接
                    </Text>
                  </Row>
                ) : (
                  <Text size="xs" muted>
                    复制链接
                  </Text>
                )}
              </ListItem>
            );
          })}
        </List>
      )}
    </Stack>
  );
}
