import { randomUUID } from "node:crypto";

import type {
  ApprovalDecision,
  ApprovalRequest,
  BridgeEvent,
  ChannelKind,
  ProjectSummary,
  SessionProgress,
  ThreadHistoryEntry,
  ThreadSummary
} from "@coderelay/shared";

export type {
  ApprovalDecision,
  ApprovalRequest,
  BridgeEvent,
  ChannelKind,
  ProjectSummary,
  SessionProgress,
  ThreadHistoryEntry,
  ThreadSummary,
  ThreadStatus
} from "@coderelay/shared";

export type StartThreadInput = {
  channel?: ChannelKind;
  sessionId?: string;
  workspace: string;
  title?: string;
};

export type ResumeThreadInput = {
  channel: ChannelKind;
  sessionId: string;
  threadId: string;
  workspace: string;
};

export type SendPromptInput = {
  channel: ChannelKind;
  sessionId: string;
  text: string;
};

export type CodexApprovalPolicy = "untrusted" | "on-request" | "never";

export interface CodexAdapter {
  clearSessionThread(sessionId: string): Promise<void>;
  getApprovalPolicy(): CodexApprovalPolicy;
  getSessionThread(sessionId: string): Promise<ThreadSummary | null>;
  listProjects(limit: number): Promise<ProjectSummary[]>;
  listThreads(workspace: string): Promise<ThreadSummary[]>;
  readThreadHistory(sessionId: string, limit: number): Promise<ThreadHistoryEntry[]>;
  resumeThread(input: ResumeThreadInput): Promise<ThreadSummary>;
  setApprovalPolicy(policy: CodexApprovalPolicy): Promise<void>;
  startThread(input: StartThreadInput): Promise<ThreadSummary>;
  sendPrompt(input: SendPromptInput): Promise<void>;
  interruptTurn(sessionId: string): Promise<void>;
}

export interface ChannelAdapter {
  readonly kind: ChannelKind;
  start(): Promise<void>;
}

type Listener<TEvent> = (event: TEvent) => void | Promise<void>;

type SessionProgressState = {
  lastAgentOutputAt?: string;
  pendingApprovalIds: Set<string>;
  recentAgentOutput: string;
};

const MAX_PROGRESS_OUTPUT_CHARS = 280;

function truncateProgressText(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= MAX_PROGRESS_OUTPUT_CHARS) {
    return trimmed;
  }

  return `...${trimmed.slice(-(MAX_PROGRESS_OUTPUT_CHARS - 3))}`;
}

export class TypedEventBus<TEvent> {
  private readonly listeners = new Set<Listener<TEvent>>();

  subscribe(listener: Listener<TEvent>): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async publish(event: TEvent): Promise<void> {
    for (const listener of this.listeners) {
      await listener(event);
    }
  }
}

export class SessionRegistry {
  private readonly workspaceBySession = new Map<string, string>();

  bind(sessionId: string, workspace: string): void {
    this.workspaceBySession.set(sessionId, workspace);
  }

  clear(sessionId: string): void {
    this.workspaceBySession.delete(sessionId);
  }

  getWorkspace(sessionId: string): string | undefined {
    return this.workspaceBySession.get(sessionId);
  }
}

export class ApprovalBroker {
  private readonly pending = new Map<string, (decision: ApprovalDecision) => void>();

  constructor(private readonly eventBus: TypedEventBus<BridgeEvent>) {}

  async request(channel: ChannelKind, sessionId: string, summary: string): Promise<ApprovalDecision> {
    const requestId = randomUUID();
    const request: ApprovalRequest = {
      id: requestId,
      channel,
      sessionId,
      createdAt: new Date().toISOString(),
      summary
    };
    const decisionPromise = new Promise<ApprovalDecision>((resolve) => {
      this.pending.set(requestId, resolve);
    });

    await this.eventBus.publish({
      type: "approval.requested",
      request
    });

    return decisionPromise;
  }

  async resolve(requestId: string, decision: ApprovalDecision): Promise<void> {
    const resolver = this.pending.get(requestId);
    if (!resolver) {
      return;
    }

    this.pending.delete(requestId);
    resolver(decision);

    await this.eventBus.publish({
      type: "approval.resolved",
      requestId,
      decision
    });
  }
}

export class BridgeRuntime {
  private readonly progressBySession = new Map<string, SessionProgressState>();
  private readonly sessionIdByApprovalRequestId = new Map<string, string>();

  constructor(
    private readonly deps: {
      approvalBroker: ApprovalBroker;
      codexAdapter: CodexAdapter;
      defaultWorkspace: string;
      eventBus: TypedEventBus<BridgeEvent>;
      sessionRegistry: SessionRegistry;
    }
  ) {
    this.deps.eventBus.subscribe((event) => {
      this.updateProgress(event);
    });
  }

  private getProgressState(sessionId: string): SessionProgressState {
    const existing = this.progressBySession.get(sessionId);
    if (existing) {
      return existing;
    }

    const created: SessionProgressState = {
      pendingApprovalIds: new Set<string>(),
      recentAgentOutput: ""
    };
    this.progressBySession.set(sessionId, created);
    return created;
  }

  private clearPendingApprovals(sessionId: string): void {
    const state = this.progressBySession.get(sessionId);
    if (!state) {
      return;
    }

    for (const requestId of state.pendingApprovalIds) {
      this.sessionIdByApprovalRequestId.delete(requestId);
    }

    state.pendingApprovalIds.clear();
  }

  private updateProgress(event: BridgeEvent): void {
    switch (event.type) {
      case "turn.started":
        this.clearPendingApprovals(event.sessionId);
        return;
      case "turn.completed":
      case "turn.interrupted":
        this.clearPendingApprovals(event.sessionId);
        return;
      case "message.agent.delta": {
        const state = this.getProgressState(event.sessionId);
        state.lastAgentOutputAt = new Date().toISOString();
        state.recentAgentOutput = truncateProgressText(`${state.recentAgentOutput}${event.textDelta}`);
        return;
      }
      case "message.agent.done": {
        const state = this.getProgressState(event.sessionId);
        state.lastAgentOutputAt = new Date().toISOString();
        state.recentAgentOutput = truncateProgressText(event.finalText);
        return;
      }
      case "approval.requested": {
        const state = this.getProgressState(event.request.sessionId);
        state.pendingApprovalIds.add(event.request.id);
        this.sessionIdByApprovalRequestId.set(event.request.id, event.request.sessionId);
        return;
      }
      case "approval.resolved": {
        const sessionId = this.sessionIdByApprovalRequestId.get(event.requestId);
        if (!sessionId) {
          return;
        }

        this.sessionIdByApprovalRequestId.delete(event.requestId);
        const state = this.progressBySession.get(sessionId);
        state?.pendingApprovalIds.delete(event.requestId);
        return;
      }
      default:
        return;
    }
  }

  async ensureSession(sessionId: string): Promise<string> {
    const existingWorkspace = this.deps.sessionRegistry.getWorkspace(sessionId);
    if (existingWorkspace) {
      return existingWorkspace;
    }

    const existingThread = await this.deps.codexAdapter.getSessionThread(sessionId);
    if (existingThread) {
      this.deps.sessionRegistry.bind(sessionId, existingThread.workspace);
      return existingThread.workspace;
    }

    this.deps.sessionRegistry.bind(sessionId, this.deps.defaultWorkspace);
    return this.deps.defaultWorkspace;
  }

  async handleIncomingMessage(input: SendPromptInput): Promise<void> {
    await this.ensureSession(input.sessionId);
    await this.deps.eventBus.publish({
      type: "message.user",
      channel: input.channel,
      sessionId: input.sessionId,
      text: input.text
    });
    await this.deps.codexAdapter.sendPrompt(input);
  }

  async interrupt(sessionId: string): Promise<void> {
    await this.deps.codexAdapter.interruptTurn(sessionId);
    await this.deps.eventBus.publish({
      type: "turn.interrupted",
      sessionId
    });
  }

  async listThreads(sessionId: string): Promise<ThreadSummary[]> {
    const workspace = await this.ensureSession(sessionId);
    return this.deps.codexAdapter.listThreads(workspace);
  }

  async listProjects(sessionId: string, limit: number): Promise<ProjectSummary[]> {
    const workspace = await this.ensureSession(sessionId);
    const projects = await this.deps.codexAdapter.listProjects(limit);
    if (projects.some((project) => project.workspace === workspace)) {
      return projects;
    }

    return [
      {
        name: workspace.split(/[\\/]/).filter(Boolean).at(-1) ?? workspace,
        threadCount: 0,
        workspace
      },
      ...projects
    ].slice(0, Math.max(limit, 1));
  }

  async getCurrentThread(sessionId: string): Promise<ThreadSummary | null> {
    await this.ensureSession(sessionId);
    return this.deps.codexAdapter.getSessionThread(sessionId);
  }

  async getCurrentWorkspace(sessionId: string): Promise<string> {
    return this.ensureSession(sessionId);
  }

  async getProgress(sessionId: string): Promise<SessionProgress> {
    await this.ensureSession(sessionId);
    const state = this.progressBySession.get(sessionId);
    return {
      lastAgentOutputAt: state?.lastAgentOutputAt,
      recentAgentOutput: state?.recentAgentOutput ?? "",
      waitingForApproval: Boolean(state && state.pendingApprovalIds.size > 0)
    };
  }

  getApprovalPolicy(): CodexApprovalPolicy {
    return this.deps.codexAdapter.getApprovalPolicy();
  }

  async setApprovalPolicy(policy: CodexApprovalPolicy): Promise<void> {
    await this.deps.codexAdapter.setApprovalPolicy(policy);
  }

  async readThreadHistory(sessionId: string, limit: number): Promise<ThreadHistoryEntry[]> {
    await this.ensureSession(sessionId);
    return this.deps.codexAdapter.readThreadHistory(sessionId, limit);
  }

  async startThread(channel: ChannelKind, sessionId: string, title?: string): Promise<ThreadSummary> {
    const workspace = await this.ensureSession(sessionId);
    return this.deps.codexAdapter.startThread({
      channel,
      sessionId,
      title,
      workspace
    });
  }

  async resumeThread(
    channel: ChannelKind,
    sessionId: string,
    threadId: string
  ): Promise<ThreadSummary> {
    const workspace = await this.ensureSession(sessionId);
    return this.deps.codexAdapter.resumeThread({
      channel,
      sessionId,
      threadId,
      workspace
    });
  }

  async useProject(sessionId: string, workspace: string): Promise<void> {
    this.deps.sessionRegistry.bind(sessionId, workspace);
    await this.deps.codexAdapter.clearSessionThread(sessionId);
  }

  async requestApproval(
    channel: ChannelKind,
    sessionId: string,
    summary: string
  ): Promise<ApprovalDecision> {
    return this.deps.approvalBroker.request(channel, sessionId, summary);
  }

  async respondApproval(requestId: string, decision: ApprovalDecision): Promise<void> {
    await this.deps.approvalBroker.resolve(requestId, decision);
  }
}
