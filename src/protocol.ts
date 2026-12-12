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

export interface OpenTargetInput {
  workspaceId?: string;
  path: string;
  hostId: string | null;
  environmentName?: string | null;
  name?: string;
}

export interface OpenTargetOutput {
  ok: boolean;
  url?: string;
  message: string;
}

declare module 'orca' {
  interface PluginRequests {
    'vscodeWeb.listTargets': {
      input: Record<string, never>;
      output: ListTargetsOutput;
    };
    'vscodeWeb.openTarget': {
      input: OpenTargetInput;
      output: OpenTargetOutput;
    };
  }
  interface PluginPanelEvents {
    'vscodeWeb.refresh': {
      reason: string;
    };
  }
}
