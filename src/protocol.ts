export interface WorkspaceTarget {
  id: string;
  name: string;
  project: string | null;
  path: string;
  branch: string | null;
  hostId: string | null;
  hostLabel: string;
  environmentName: string | null;
  isBot: boolean;
  isCurrent: boolean;
  lastActivityAt: number | null;
}

export interface ListTargetsOutput {
  currentWorkspaceId: string | null;
  currentIsBot: boolean;
  targets: WorkspaceTarget[];
}

export interface CopyLinkInput {
  workspaceId?: string;
  path: string;
  hostId: string | null;
  environmentName?: string | null;
  name?: string;
}

export interface CopyLinkOutput {
  ok: boolean;
  url?: string;
  copied: boolean;
  message: string;
}

export interface CopyUrlInput {
  url: string;
  label?: string;
}

export interface CopyUrlOutput {
  ok: boolean;
  copied: boolean;
  message: string;
}

declare module 'orca' {
  interface PluginRequests {
    'vscodeWeb.listTargets': {
      input: Record<string, never>;
      output: ListTargetsOutput;
    };
    'vscodeWeb.copyLink': {
      input: CopyLinkInput;
      output: CopyLinkOutput;
    };
    'vscodeWeb.copyUrl': {
      input: CopyUrlInput;
      output: CopyUrlOutput;
    };
  }
  interface PluginPanelEvents {
    'vscodeWeb.refresh': {
      reason: string;
    };
  }
}
