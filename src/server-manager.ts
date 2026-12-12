import { execFile, spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface ServerManagerSettings {
  localBasePort: number;
  remotePort: number;
  sshTargetMap: Record<string, string>;
}

interface OrcaHostEntry {
  id?: string;
  name?: string;
  label?: string;
  host?: string;
  hostname?: string;
  user?: string;
  sshTarget?: string;
  target?: string;
  address?: string;
}

interface OrcaEnvEntry {
  id?: string;
  name?: string;
  endpoints?: Array<{ endpoint?: string }>;
}

const remotePortCache = new Map<string, number>();

export function resolveOrcaBinary(): string {
  const fromEnv = process.env.ORCA_CLI_COMMAND?.trim();
  if (fromEnv) return fromEnv;
  if (process.platform === 'darwin') {
    const macCandidates = [
      '/usr/local/bin/orca',
      '/opt/homebrew/bin/orca',
      '/Applications/Orca.app/Contents/Resources/bin/orca',
    ];
    for (const candidate of macCandidates) {
      if (existsSync(candidate)) return candidate;
    }
    return 'orca';
  }
  return 'orca-ide';
}

function resolveLocalCodeBinary(): string {
  if (process.platform === 'darwin') {
    const macCandidates = [
      '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code',
      '/Applications/Visual Studio Code - Insiders.app/Contents/Resources/app/bin/code-insiders',
      '/usr/local/bin/code',
      '/opt/homebrew/bin/code',
    ];
    for (const candidate of macCandidates) {
      if (existsSync(candidate)) return candidate;
    }
  }
  return 'code';
}

async function execQuiet(
  cmd: string,
  args: string[],
  timeoutMs = 15000,
): Promise<{ stdout: string; stderr: string }> {
  const res = await execFileAsync(cmd, args, {
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
    env: {
      ...process.env,
      NO_PROXY: '127.0.0.1,localhost',
      no_proxy: '127.0.0.1,localhost',
    },
  });
  return {
    stdout: String(res.stdout ?? ''),
    stderr: String(res.stderr ?? ''),
  };
}

export function checkHttpReady(port: number, timeoutMs = 1500): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(
      {
        host: '127.0.0.1',
        port,
        path: '/',
        timeout: timeoutMs,
      },
      (res) => {
        res.resume();
        resolve(typeof res.statusCode === 'number' && res.statusCode >= 200 && res.statusCode < 400);
      },
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForHttpReady(port: number, maxWaitMs = 20000): Promise<boolean> {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    if (await checkHttpReady(port, 1200)) return true;
    await new Promise((r) => setTimeout(r, 600));
  }
  return false;
}

export async function ensureLocalCodeWeb(
  port: number,
  log: (msg: string) => void,
): Promise<void> {
  if (await checkHttpReady(port)) {
    return;
  }

  const codeBin = resolveLocalCodeBinary();
  log(`Starting local VSCode Web via ${codeBin} on 127.0.0.1:${port}`);

  const child = spawn(
    codeBin,
    [
      'serve-web',
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--without-connection-token',
      '--accept-server-license-terms',
    ],
    {
      detached: true,
      stdio: 'ignore',
    },
  );
  child.unref();

  const ready = await waitForHttpReady(port, 25000);
  if (!ready) {
    throw new Error(
      `本机 VSCode Web 启动超时（端口 ${port}）。请确认已安装 VSCode 并在 PATH 中可用（${codeBin}）。`,
    );
  }
}

function allocateRemoteLocalPort(hostKey: string, basePort: number): number {
  const existing = remotePortCache.get(hostKey);
  if (existing) return existing;

  // Deterministic offset in [1..200] so each remote host gets a stable localhost port
  let hash = 0;
  for (let i = 0; i < hostKey.length; i += 1) {
    hash = (hash * 31 + hostKey.charCodeAt(i)) >>> 0;
  }
  let candidate = basePort + 1 + (hash % 200);
  const used = new Set(remotePortCache.values());
  while (used.has(candidate) || candidate === basePort) {
    candidate += 1;
  }
  remotePortCache.set(hostKey, candidate);
  return candidate;
}

function extractHostFromUrl(endpoint?: string): string | null {
  if (!endpoint) return null;
  try {
    const u = new URL(endpoint);
    if (u.hostname && u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') {
      return u.hostname;
    }
  } catch {
    // ignore malformed URL
  }
  return null;
}

export async function resolveSshTarget(
  hostId: string,
  settings: ServerManagerSettings,
  log: (msg: string) => void,
): Promise<string> {
  if (settings.sshTargetMap[hostId]) {
    return settings.sshTargetMap[hostId];
  }

  // Strip prefix like "ssh:" or "runtime:"
  const stripped = hostId.replace(/^(ssh|runtime):/, '');
  if (settings.sshTargetMap[stripped]) {
    return settings.sshTargetMap[stripped];
  }

  if (hostId.startsWith('ssh:')) {
    return stripped;
  }

  const orcaBin = resolveOrcaBinary();

  // Try `orca host list --json`
  try {
    const { stdout } = await execQuiet(orcaBin, ['host', 'list', '--json'], 8000);
    const parsed = JSON.parse(stdout) as {
      result?: { hosts?: OrcaHostEntry[] } | OrcaHostEntry[];
    };
    const hosts = Array.isArray(parsed.result)
      ? parsed.result
      : parsed.result?.hosts ?? [];
    for (const h of hosts) {
      const idMatch = h.id === hostId || h.id === stripped || h.name === stripped;
      if (!idMatch) continue;
      if (h.name && settings.sshTargetMap[h.name]) {
        return settings.sshTargetMap[h.name];
      }
      if (h.sshTarget) return h.sshTarget;
      if (h.target) return h.target;
      if (h.hostname || h.host || h.address) {
        const addr = h.hostname || h.host || h.address;
        return h.user ? `${h.user}@${addr}` : String(addr);
      }
      if (h.name) return h.name;
    }
  } catch (err) {
    log(`orca host list failed: ${String(err)}`);
  }

  // Try `orca environment list --json`
  try {
    const { stdout } = await execQuiet(orcaBin, ['environment', 'list', '--json'], 8000);
    const parsed = JSON.parse(stdout) as {
      result?: { environments?: OrcaEnvEntry[] };
    };
    const envs = parsed.result?.environments ?? [];
    for (const env of envs) {
      const idMatch = env.id === hostId || env.id === stripped || env.name === stripped;
      if (!idMatch) continue;
      if (env.name && settings.sshTargetMap[env.name]) {
        return settings.sshTargetMap[env.name];
      }
      for (const ep of env.endpoints ?? []) {
        const host = extractHostFromUrl(ep.endpoint);
        if (host) return host;
      }
      if (env.name) return env.name;
    }
  } catch (err) {
    log(`orca environment list failed: ${String(err)}`);
  }

  return stripped;
}

function buildRemoteEnsureScript(remotePort: number): string {
  return [
    `PORT=${remotePort}`,
    `if curl -fsS --noproxy '*' "http://127.0.0.1:\${PORT}/" >/dev/null 2>&1; then exit 0; fi`,
    `SERVER_BIN=$(ls -td "$HOME"/.vscode/cli/serve-web/*/bin/code-server 2>/dev/null | head -n 1)`,
    `LOG_FILE="$HOME/.vscode-server/serve-web.log"`,
    `mkdir -p "$HOME/.vscode-server"`,
    `if [ -n "$SERVER_BIN" ] && [ -x "$SERVER_BIN" ]; then`,
    `  nohup setsid "$SERVER_BIN" --host 127.0.0.1 --port "$PORT" --without-connection-token --server-data-dir "$HOME/.vscode-server" --accept-server-license-terms > "$LOG_FILE" 2>&1 < /dev/null &`,
    `else`,
    `  CLI_BIN=$(ls -td "$HOME"/.vscode-server/code-* 2>/dev/null | head -n 1)`,
    `  if [ -z "$CLI_BIN" ]; then CLI_BIN=$(command -v code 2>/dev/null || true); fi`,
    `  if [ -z "$CLI_BIN" ]; then echo "NO_VSCODE_BINARY_ON_REMOTE" >&2; exit 42; fi`,
    `  nohup setsid "$CLI_BIN" serve-web --host 127.0.0.1 --port "$PORT" --without-connection-token --server-data-dir "$HOME/.vscode-server" --accept-server-license-terms > "$LOG_FILE" 2>&1 < /dev/null &`,
    `fi`,
    `for i in 1 2 3 4 5 6 7 8 9 10; do`,
    `  if curl -fsS --noproxy '*' "http://127.0.0.1:\${PORT}/" >/dev/null 2>&1; then exit 0; fi`,
    `  sleep 1`,
    `done`,
    `exit 0`,
  ].join('\n');
}

function inferRemoteUserFromPath(folderPath: string): string | null {
  const m = folderPath.match(/^\/(?:data00\/)?home\/([^/]+)\//);
  return m ? m[1] : null;
}

function attachUserIfIpHost(sshTarget: string, folderPath: string): string {
  if (sshTarget.includes('@')) return sshTarget;
  // Only auto-attach user when sshTarget looks like a raw IPv4 address
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(sshTarget)) return sshTarget;
  const user = inferRemoteUserFromPath(folderPath);
  return user ? `${user}@${sshTarget}` : sshTarget;
}

export async function ensureRemoteCodeWebWithTunnel(
  hostId: string,
  folderPath: string,
  settings: ServerManagerSettings,
  log: (msg: string) => void,
): Promise<number> {
  const localPort = allocateRemoteLocalPort(hostId, settings.localBasePort);

  // Fast path: tunnel + remote server already up and responding on localhost
  if (await checkHttpReady(localPort)) {
    return localPort;
  }

  const rawSshTarget = await resolveSshTarget(hostId, settings, log);
  const sshTarget = attachUserIfIpHost(rawSshTarget, folderPath);
  log(`Ensuring remote VSCode Web on ${sshTarget} (remote 127.0.0.1:${settings.remotePort} -> local 127.0.0.1:${localPort})`);

  // 1. Ensure remote code-server is running on remote 127.0.0.1:<remotePort>
  // Pass script via base64 so remote login shell never eats $HOME / $PORT / quotes
  const remoteScript = buildRemoteEnsureScript(settings.remotePort);
  const b64 = Buffer.from(remoteScript, 'utf8').toString('base64');
  try {
    await execQuiet(
      'ssh',
      [
        '-o',
        'BatchMode=yes',
        '-o',
        'ConnectTimeout=10',
        sshTarget,
        `printf '%s' '${b64}' | base64 -d | bash`,
      ],
      25000,
    );
  } catch (err) {
    const msg = String(err);
    if (msg.includes('NO_VSCODE_BINARY_ON_REMOTE')) {
      throw new Error(
        `远端主机 ${sshTarget} 未检测到 VSCode Server（~/.vscode-server 或 code）。请先用桌面版 VSCode Remote-SSH 连接一次，或安装 code CLI。`,
      );
    }
    throw new Error(
      `SSH 连接远端主机 ${sshTarget} 失败：${msg}。如需指定用户名或别名，请在插件设置「远端 SSH 目标映射」中配置。`,
    );
  }

  // 2. Establish background SSH local port forward to localhost:<localPort>
  if (!(await checkHttpReady(localPort))) {
    const tunnel = spawn(
      'ssh',
      [
        '-N',
        '-o',
        'BatchMode=yes',
        '-o',
        'ExitOnForwardFailure=yes',
        '-o',
        'ServerAliveInterval=30',
        '-o',
        'ServerAliveCountMax=3',
        '-L',
        `127.0.0.1:${localPort}:127.0.0.1:${settings.remotePort}`,
        sshTarget,
      ],
      {
        detached: true,
        stdio: 'ignore',
      },
    );
    tunnel.unref();

    const ready = await waitForHttpReady(localPort, 15000);
    if (!ready) {
      throw new Error(
        `SSH 隧道建立超时（127.0.0.1:${localPort} -> ${sshTarget}:127.0.0.1:${settings.remotePort}）。`,
      );
    }
  }

  return localPort;
}

export async function ensureCodeWebUrl(
  folderPath: string,
  hostId: string | null,
  settings: ServerManagerSettings,
  log: (msg: string) => void,
): Promise<string> {
  const isLocal = !hostId || hostId === 'local';
  const localPort = isLocal
    ? (await ensureLocalCodeWeb(settings.localBasePort, log), settings.localBasePort)
    : await ensureRemoteCodeWebWithTunnel(hostId, folderPath, settings, log);

  return `http://127.0.0.1:${localPort}/?folder=${encodeURIComponent(folderPath)}`;
}

export interface PairedEnvInfo {
  id: string;
  name: string;
  hostAddress: string | null;
}

export interface PairedWorktreeItem {
  id: string;
  rawWorktreeId: string;
  name: string;
  path: string;
  branch: string | null;
  hostId: string;
  hostLabel: string;
  environmentName: string;
  lastActivityAt: number | null;
}

export async function listPairedEnvironments(
  log: (msg: string) => void,
): Promise<PairedEnvInfo[]> {
  const orcaBin = resolveOrcaBinary();
  try {
    const { stdout } = await execQuiet(orcaBin, ['environment', 'list', '--json'], 5000);
    const parsed = JSON.parse(stdout) as {
      result?: { environments?: OrcaEnvEntry[] };
    };
    const envs = parsed.result?.environments ?? [];
    return envs
      .filter((e): e is OrcaEnvEntry & { id: string; name: string } => Boolean(e.id && e.name))
      .map((e) => {
        let hostAddress: string | null = null;
        for (const ep of e.endpoints ?? []) {
          const h = extractHostFromUrl(ep.endpoint);
          if (h) {
            hostAddress = h;
            break;
          }
        }
        return {
          id: e.id,
          name: e.name,
          hostAddress,
        };
      });
  } catch (err) {
    log(`listPairedEnvironments failed: ${String(err)}`);
    return [];
  }
}

export interface BotDirEntry {
  id: string;
  name: string;
  path: string;
  hostId: string | null;
  hostLabel: string;
  environmentName: string | null;
}

export function listLocalBotDirs(): BotDirEntry[] {
  const botsRoot = join(homedir(), '.orca', 'bots');
  if (!existsSync(botsRoot)) return [];
  const results: BotDirEntry[] = [];
  try {
    const entries = readdirSync(botsRoot, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const dirPath = join(botsRoot, entry.name);
      const botJsonPath = join(dirPath, 'bot.json');
      let name = entry.name;
      if (existsSync(botJsonPath)) {
        try {
          const parsed = JSON.parse(readFileSync(botJsonPath, 'utf8')) as { name?: string };
          if (parsed.name) name = parsed.name;
        } catch {
          // fallback to folder name
        }
      }
      results.push({
        id: `local-bot::${dirPath}`,
        name,
        path: dirPath,
        hostId: 'local',
        hostLabel: '本机',
        environmentName: null,
      });
    }
  } catch {
    // ignore
  }
  return results;
}

export async function listPairedBotDirs(
  pairedWorktrees: PairedWorktreeItem[],
  settings: ServerManagerSettings,
  log: (msg: string) => void,
): Promise<BotDirEntry[]> {
  // Group unique paired environments that we already know are online from pairedWorktrees
  const envSamplePath = new Map<string, string>();
  for (const wt of pairedWorktrees) {
    if (!envSamplePath.has(wt.environmentName)) {
      envSamplePath.set(wt.environmentName, wt.path);
    }
  }
  if (envSamplePath.size === 0) return [];

  const scanScript = [
    'for d in "$HOME"/.orca/bots/*/; do',
    '  [ -d "$d" ] || continue',
    '  d="${d%/}"',
    '  name=$(basename "$d")',
    '  if [ -f "$d/bot.json" ]; then',
    '    parsed=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get(\'name\',\'\'))" "$d/bot.json" 2>/dev/null || true)',
    '    if [ -n "$parsed" ]; then name="$parsed"; fi',
    '  fi',
    '  printf "%s\\t%s\\n" "$name" "$d"',
    'done',
  ].join('\n');
  const b64 = Buffer.from(scanScript, 'utf8').toString('base64');

  const all = await Promise.all(
    Array.from(envSamplePath.entries()).map(async ([envName, samplePath]): Promise<BotDirEntry[]> => {
      try {
        const rawTarget = await resolveSshTarget(`runtime:${envName}`, settings, log);
        const sshTarget = attachUserIfIpHost(rawTarget, samplePath);
        const { stdout } = await execQuiet(
          'ssh',
          [
            '-o',
            'BatchMode=yes',
            '-o',
            'ConnectTimeout=4',
            sshTarget,
            `printf '%s' '${b64}' | base64 -d | bash`,
          ],
          5000,
        );
        return stdout
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => {
            const [name, dirPath] = line.split('\t');
            if (!dirPath) return null;
            return {
              id: `${envName}-bot::${dirPath}`,
              name: name || dirPath.split('/').pop() || dirPath,
              path: dirPath,
              hostId: `runtime:${envName}`,
              hostLabel: envName,
              environmentName: envName,
            };
          })
          .filter((x): x is BotDirEntry => x !== null);
      } catch (err) {
        log(`listPairedBotDirs failed on ${envName}: ${String(err)}`);
        return [];
      }
    }),
  );

  return all.flat();
}

export async function listWorktreesFromPairedEnvironments(
  log: (msg: string) => void,
): Promise<PairedWorktreeItem[]> {
  const orcaBin = resolveOrcaBinary();
  const envs = await listPairedEnvironments(log);
  if (envs.length === 0) return [];

  const results = await Promise.all(
    envs.map(async (env): Promise<PairedWorktreeItem[]> => {
      try {
        const { stdout } = await execQuiet(
          orcaBin,
          ['--environment', env.name, 'worktree', 'list', '--json'],
          3500,
        );
        const parsed = JSON.parse(stdout) as {
          ok?: boolean;
          result?: {
            worktrees?: Array<{
              id?: string;
              displayName?: string;
              path?: string;
              branch?: string;
              isArchived?: boolean;
              lastActivityAt?: number | null;
            }>;
          };
        };
        if (!parsed.ok || !Array.isArray(parsed.result?.worktrees)) return [];
        return parsed.result.worktrees
          .filter((w) => !w.isArchived && typeof w.path === 'string' && w.path.length > 0)
          .map((w) => ({
            id: `${env.name}::${w.id ?? w.path}`,
            rawWorktreeId: String(w.id ?? `path:${w.path}`),
            name: w.displayName || String(w.path).split('/').pop() || String(w.path),
            path: String(w.path),
            branch: w.branch || null,
            hostId: `runtime:${env.name}`,
            hostLabel: env.name,
            environmentName: env.name,
            lastActivityAt: w.lastActivityAt ?? null,
          }));
      } catch (err) {
        log(`Skipping paired environment ${env.name}: ${String(err)}`);
        return [];
      }
    }),
  );

  return results.flat();
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (process.platform === 'darwin') {
    return new Promise((resolve) => {
      const child = spawn('pbcopy', [], { stdio: ['pipe', 'ignore', 'ignore'] });
      child.on('error', () => resolve(false));
      child.on('close', (code) => resolve(code === 0));
      child.stdin.end(text);
    });
  }
  return false;
}

async function resolveActivePairedWorktree(
  orcaBin: string,
  envName: string,
  log: (msg: string) => void,
): Promise<string | null> {
  try {
    const { stdout } = await execQuiet(
      orcaBin,
      ['--environment', envName, 'worktree', 'current', '--json'],
      4000,
    );
    const parsed = JSON.parse(stdout) as {
      ok?: boolean;
      result?: {
        worktree?: {
          id?: string;
          address?: { worktree?: string };
        };
      };
    };
    const wt = parsed.result?.worktree;
    if (wt?.address?.worktree) return wt.address.worktree;
    if (wt?.id) return wt.id.startsWith('folder:') ? wt.id : `id:${wt.id}`;
  } catch (err) {
    log(`worktree current failed on ${envName}: ${String(err)}`);
  }
  return null;
}

export async function openBrowserTabInOrca(
  url: string,
  preferredEnvName: string | null,
  log: (msg: string) => void,
): Promise<{
  openedDirectly: boolean;
  copiedToClipboard: boolean;
  needsDesktopBridgeSetting?: boolean;
}> {
  const orcaBin = resolveOrcaBinary();

  // 1. Try creating and focusing a browser tab directly in the active local workspace
  try {
    log(`Opening browser tab in active workspace: ${orcaBin} tab create --url ${url} --focus`);
    await execQuiet(orcaBin, ['tab', 'create', '--url', url, '--focus'], 12000);
    return { openedDirectly: true, copiedToClipboard: false };
  } catch (err) {
    const errMsg = String(err);
    const isPairedServerError =
      errMsg.includes('配对服务器') ||
      errMsg.toLowerCase().includes('paired server') ||
      errMsg.toLowerCase().includes('remote');
    if (!isPairedServerError) {
      throw err;
    }
    log(`Active workspace is on a paired server; creating tab on the active paired workspace via desktop browser bridge.`);
  }

  // 2. Active workspace is on a paired server (e.g. a remote Bot conversation):
  // create the browser tab right inside that paired server's current workspace with --focus.
  const envs = await listPairedEnvironments(log);
  const candidates: string[] = [];
  if (preferredEnvName) candidates.push(preferredEnvName);
  for (const env of envs) {
    if (!candidates.includes(env.name)) candidates.push(env.name);
  }

  let sawBridgeDisabled = false;
  for (const envName of candidates) {
    const selector = await resolveActivePairedWorktree(orcaBin, envName, log);
    if (!selector) continue;
    try {
      log(`Opening tab on paired env ${envName} (--worktree ${selector}) with --focus`);
      await execQuiet(
        orcaBin,
        ['--environment', envName, 'tab', 'create', '--worktree', selector, '--url', url, '--focus'],
        12000,
      );
      return { openedDirectly: true, copiedToClipboard: false };
    } catch (e) {
      const msg = String(e);
      log(`Paired tab create failed on ${envName}: ${msg}`);
      if (
        msg.includes('desktop_browser_bridge_unavailable') ||
        msg.includes('No Orca desktop is sharing its browser') ||
        msg.includes('Browser automation is unavailable')
      ) {
        sawBridgeDisabled = true;
      }
    }
  }

  // 3. Fallback if desktop browser sharing switch is not enabled yet: copy URL so user isn't stuck
  const copied = await copyToClipboard(url);
  return {
    openedDirectly: false,
    copiedToClipboard: copied,
    needsDesktopBridgeSetting: sawBridgeDisabled,
  };
}

async function resolveInstalledPluginKey(
  orcaBin: string,
  pluginId: string,
  fallbackKey: string,
  log: (msg: string) => void,
): Promise<string> {
  try {
    const { stdout } = await execQuiet(orcaBin, ['plugin', 'list', '--json'], 6000);
    const parsed = JSON.parse(stdout) as {
      result?: {
        plugins?: Array<{
          pluginKey?: string;
          key?: string;
          id?: string;
          enabled?: boolean;
        }>;
      };
    };
    const plugins = parsed.result?.plugins ?? [];
    const matched =
      plugins.find((p) => (p.pluginKey ?? p.key ?? '').endsWith(`.${pluginId}`) && p.enabled !== false) ??
      plugins.find((p) => p.id === pluginId && p.enabled !== false) ??
      plugins.find((p) => (p.pluginKey ?? p.key ?? '').endsWith(`.${pluginId}`));
    const found = matched?.pluginKey ?? matched?.key;
    if (found) return found;
  } catch (err) {
    log(`resolveInstalledPluginKey failed: ${String(err)}`);
  }
  return fallbackKey;
}

export async function openPickerPanelInOrca(
  pluginId: string,
  log: (msg: string) => void,
): Promise<void> {
  const orcaBin = resolveOrcaBinary();
  const pluginKey = await resolveInstalledPluginKey(
    orcaBin,
    pluginId,
    `local.${pluginId}`,
    log,
  );
  log(`Opening picker panel via ${orcaBin} plugin open ${pluginKey} --panel picker`);
  await execQuiet(orcaBin, ['plugin', 'open', pluginKey, '--panel', 'picker'], 10000);
}
