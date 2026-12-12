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
const openingIdAtom = atom<string | null>('openingId', null);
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

async function openProject(target: WorkspaceTarget) {
  if (read(openingIdAtom)) return;
  set(openingIdAtom, target.id);
  set(statusToneAtom, 'neutral');
  set(statusTextAtom, `正在启动 ${target.name} 的 vscode link…`);

  try {
    const res = await plugin.request(
      'vscodeWeb.openTarget',
      {
        workspaceId: target.id,
        path: target.path,
        hostId: target.hostId,
        environmentName: target.environmentName,
        name: target.name,
      },
      { timeoutMs: 45000 },
    );
    set(statusToneAtom, res.ok ? 'success' : 'danger');
    set(statusTextAtom, res.message);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    set(statusToneAtom, 'danger');
    set(statusTextAtom, `打开失败：${msg}`);
  } finally {
    set(openingIdAtom, null);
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
  const openingId = read(openingIdAtom);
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
          disabled={loading || openingId !== null}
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
          点选项目后自动在新建标签页中打开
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
            const isOpening = openingId === item.id;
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
                disabled={openingId !== null}
                onPress={() => {
                  void openProject(item);
                }}
              >
                {isOpening ? (
                  <Badge tone="accent">启动中…</Badge>
                ) : item.isCurrent ? (
                  <Badge tone="success">当前</Badge>
                ) : null}
              </ListItem>
            );
          })}
        </List>
      )}
    </Stack>
  );
}
