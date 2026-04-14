import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname } from "node:path";

import type {
  ApprovalDecision,
  ApprovalRequest,
  BridgeEvent,
  ChannelKind,
  PromptAttachment,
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
  PromptAttachment,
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
  attachments?: PromptAttachment[];
  channel: ChannelKind;
  sessionId: string;
  text: string;
};

export type CodexApprovalPolicy = "untrusted" | "on-request" | "never";

export type SessionBindingInfo = {
  currentSource: "started" | "resumed" | "restored";
  lastBoundAt?: string;
  lastBoundBy?: "started" | "resumed";
  lastRestoredAt?: string;
  lastRestoredFrom?: string;
};

export type SessionThreadReachability = {
  checkedAt?: string;
  message: string;
  status: "missing" | "none" | "ok" | "unavailable";
};

export interface CodexAdapter {
  clearSessionThread(sessionId: string): Promise<void>;
  getApprovalPolicy(): CodexApprovalPolicy;
  getSessionBindingInfo(sessionId: string): Promise<SessionBindingInfo | null>;
  getSessionThreadReachability(sessionId: string): Promise<SessionThreadReachability>;
  getSessionThread(sessionId: string): Promise<ThreadSummary | null>;
  listHiddenThreads(workspace: string): Promise<ThreadSummary[]>;
  listProjects(limit: number): Promise<ProjectSummary[]>;
  listThreads(workspace: string): Promise<ThreadSummary[]>;
  readThreadHistory(sessionId: string, limit: number): Promise<ThreadHistoryEntry[]>;
  renameThread(sessionId: string, title: string): Promise<ThreadSummary | null>;
  resumeThread(input: ResumeThreadInput): Promise<ThreadSummary>;
  setProjectPinned(workspace: string, pinned: boolean): Promise<ProjectSummary>;
  setApprovalPolicy(policy: CodexApprovalPolicy): Promise<void>;
  setThreadHidden(workspace: string, threadId: string, hidden: boolean): Promise<ThreadSummary | null>;
  setThreadPinned(workspace: string, threadId: string, pinned: boolean): Promise<ThreadSummary | null>;
  startThread(input: StartThreadInput): Promise<ThreadSummary>;
  sendPrompt(input: SendPromptInput): Promise<void>;
  interruptTurn(sessionId: string): Promise<void>;
}

export interface ChannelAdapter {
  readonly kind: ChannelKind;
  start(): Promise<void>;
}

type PersistedSessionProgress = {
  progress: {
    lastAgentOutputAt?: string;
    lastEventAt?: string;
    lastEventType?: BridgeEvent["type"];
    lastUserMessage?: string;
    lastUserMessageAt?: string;
    recentAgentOutput: string;
  };
  sessionId: string;
};

export type SessionProgressStore = {
  load(): PersistedSessionProgress[];
  save(progressEntries: PersistedSessionProgress[]): void;
};

type Listener<TEvent> = (event: TEvent) => void | Promise<void>;

type PendingApproval = {
  request: ApprovalRequest;
  resolve: (decision: ApprovalDecision) => void;
};

type SessionProgressState = {
  lastEventAt?: string;
  lastEventType?: BridgeEvent["type"];
  lastAgentOutputAt?: string;
  lastUserMessage?: string;
  lastUserMessageAt?: string;
  pendingApprovals: Map<string, Pick<ApprovalRequest, "createdAt" | "summary">>;
  recentAgentOutput: string;
  turnStartedAt?: string;
};

const MAX_PROGRESS_OUTPUT_CHARS = 280;

function truncateProgressText(text: string): string {
  if (!text.trim()) {
    return "";
  }

  if (text.length <= MAX_PROGRESS_OUTPUT_CHARS) {
    return text;
  }

  return `...${text.slice(-(MAX_PROGRESS_OUTPUT_CHARS - 3))}`;
}

function summarizeProgressText(text: string): string {
  return truncateProgressText(text.replace(/\s+/g, " ").trim());
}

function formatPromptForProgress(input: SendPromptInput): string {
  const attachmentSummary = (input.attachments ?? [])
    .map((attachment) =>
      attachment.kind === "image" ? `[image: ${attachment.name}]` : `[file: ${attachment.name}]`
    )
    .join(" ");
  const prompt = input.text.trim();

  if (prompt && attachmentSummary) {
    return `${prompt}\n${attachmentSummary}`;
  }

  return prompt || attachmentSummary;
}

function latestPendingApproval(
  state: SessionProgressState | undefined
): Pick<ApprovalRequest, "createdAt" | "summary"> | undefined {
  if (!state || state.pendingApprovals.size === 0) {
    return undefined;
  }

  let latest: Pick<ApprovalRequest, "createdAt" | "summary"> | undefined;
  for (const approval of state.pendingApprovals.values()) {
    latest = approval;
  }

  return latest;
}

function normalizePersistedEventType(
  value: BridgeEvent["type"] | undefined
): BridgeEvent["type"] | undefined {
  if (value === "approval.requested" || value === "turn.started") {
    return undefined;
  }

  return value;
}

function toPersistedSessionProgress(
  sessionId: string,
  state: SessionProgressState
): PersistedSessionProgress {
  return {
    progress: {
      lastAgentOutputAt: state.lastAgentOutputAt,
      lastEventAt: state.lastEventAt,
      lastEventType:
        state.pendingApprovals.size > 0 ? undefined : normalizePersistedEventType(state.lastEventType),
      lastUserMessage: state.lastUserMessage,
      lastUserMessageAt: state.lastUserMessageAt,
      recentAgentOutput: state.recentAgentOutput
    },
    sessionId
  };
}

export class FileSessionProgressStore implements SessionProgressStore {
  constructor(private readonly filePath: string) {}

  load(): PersistedSessionProgress[] {
    if (!existsSync(this.filePath)) {
      return [];
    }

    try {
      const raw = readFileSync(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as
        | {
            sessions?: PersistedSessionProgress[];
          }
        | PersistedSessionProgress[];
      const sessions = Array.isArray(parsed) ? parsed : parsed.sessions;
      if (!Array.isArray(sessions)) {
        return [];
      }

      return sessions.filter((entry) => {
        return (
          typeof entry?.sessionId === "string" &&
          typeof entry?.progress === "object" &&
          entry.progress !== null &&
          typeof entry.progress.recentAgentOutput === "string"
        );
      });
    } catch {
      return [];
    }
  }

  save(progressEntries: PersistedSessionProgress[]): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(
      this.filePath,
      `${JSON.stringify({ sessions: progressEntries, version: 1 }, null, 2)}\n`,
      "utf8"
    );
  }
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
  private readonly pending = new Map<string, PendingApproval>();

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
      this.pending.set(requestId, {
        request,
        resolve
      });
    });

    await this.eventBus.publish({
      type: "approval.requested",
      request
    });

    return decisionPromise;
  }

  async resolve(requestId: string, decision: ApprovalDecision): Promise<void> {
    const pending = this.pending.get(requestId);
    if (!pending) {
      return;
    }

    this.pending.delete(requestId);
    pending.resolve(decision);

    await this.eventBus.publish({
      type: "approval.resolved",
      requestId,
      decision
    });
  }

  listPending(sessionId?: string): ApprovalRequest[] {
    return Array.from(this.pending.values())
      .map((pending) => pending.request)
      .filter((request) => !sessionId || request.sessionId === sessionId);
  }
}

export class BridgeRuntime {
  private readonly progressBySession = new Map<string, SessionProgressState>();
  private readonly progressHydrationBySession = new Map<string, Promise<void>>();
  private readonly sessionIdByApprovalRequestId = new Map<string, string>();

  constructor(
    private readonly deps: {
      approvalBroker: ApprovalBroker;
      codexAdapter: CodexAdapter;
      defaultWorkspace: string;
      eventBus: TypedEventBus<BridgeEvent>;
      progressStore?: SessionProgressStore;
      sessionRegistry: SessionRegistry;
    }
  ) {
    this.restorePersistedProgress();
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
      pendingApprovals: new Map<string, Pick<ApprovalRequest, "createdAt" | "summary">>(),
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

    for (const requestId of state.pendingApprovals.keys()) {
      this.sessionIdByApprovalRequestId.delete(requestId);
    }

    state.pendingApprovals.clear();
  }

  private persistProgress(): void {
    if (!this.deps.progressStore) {
      return;
    }

    const progressEntries = Array.from(this.progressBySession.entries())
      .map(([sessionId, state]) => toPersistedSessionProgress(sessionId, state))
      .sort((left, right) => left.sessionId.localeCompare(right.sessionId));
    this.deps.progressStore.save(progressEntries);
  }

  private restorePersistedProgress(): void {
    if (!this.deps.progressStore) {
      return;
    }

    for (const entry of this.deps.progressStore.load()) {
      this.progressBySession.set(entry.sessionId, {
        lastAgentOutputAt: entry.progress.lastAgentOutputAt,
        lastEventAt: entry.progress.lastEventAt,
        lastEventType: normalizePersistedEventType(entry.progress.lastEventType),
        lastUserMessage: entry.progress.lastUserMessage,
        lastUserMessageAt: entry.progress.lastUserMessageAt,
        pendingApprovals: new Map<string, Pick<ApprovalRequest, "createdAt" | "summary">>(),
        recentAgentOutput: entry.progress.recentAgentOutput,
        turnStartedAt: undefined
      });
    }
  }

  private async hydrateProgressFromHistory(sessionId: string): Promise<void> {
    if (this.progressBySession.has(sessionId)) {
      return;
    }

    const existing = this.progressHydrationBySession.get(sessionId);
    if (existing) {
      await existing;
      return;
    }

    const hydration = (async () => {
      const thread = await this.deps.codexAdapter.getSessionThread(sessionId);
      if (!thread) {
        return;
      }

      const history = await this.deps.codexAdapter.readThreadHistory(sessionId, 12);
      if (history.length === 0) {
        return;
      }

      const latestUserMessage = [...history].reverse().find((entry) => entry.role === "user");
      const latestAssistantMessage = [...history]
        .reverse()
        .find((entry) => entry.role === "assistant");

      if (!latestUserMessage && !latestAssistantMessage) {
        return;
      }

      const state = this.getProgressState(sessionId);
      if (latestUserMessage) {
        state.lastUserMessage = summarizeProgressText(latestUserMessage.text);
      }
      if (latestAssistantMessage) {
        state.recentAgentOutput = truncateProgressText(latestAssistantMessage.text);
      }
      if (!state.lastEventType) {
        state.lastEventType = latestAssistantMessage ? "message.agent.done" : "message.user";
      }
      this.persistProgress();
    })().finally(() => {
      this.progressHydrationBySession.delete(sessionId);
    });

    this.progressHydrationBySession.set(sessionId, hydration);
    await hydration;
  }

  private updateProgress(event: BridgeEvent): void {
    const now = new Date().toISOString();
    let changed = false;

    switch (event.type) {
      case "message.user": {
        const state = this.getProgressState(event.sessionId);
        state.lastEventAt = now;
        state.lastEventType = event.type;
        state.lastUserMessage = summarizeProgressText(event.text);
        state.lastUserMessageAt = now;
        changed = true;
        break;
      }
      case "turn.started": {
        const state = this.getProgressState(event.sessionId);
        state.lastEventAt = now;
        state.lastEventType = event.type;
        state.turnStartedAt = now;
        state.recentAgentOutput = "";
        this.clearPendingApprovals(event.sessionId);
        changed = true;
        break;
      }
      case "turn.completed":
      case "turn.interrupted": {
        const state = this.getProgressState(event.sessionId);
        state.lastEventAt = now;
        state.lastEventType = event.type;
        state.turnStartedAt = undefined;
        this.clearPendingApprovals(event.sessionId);
        changed = true;
        break;
      }
      case "message.agent.delta": {
        const state = this.getProgressState(event.sessionId);
        state.lastAgentOutputAt = now;
        state.lastEventAt = now;
        state.lastEventType = event.type;
        state.recentAgentOutput = truncateProgressText(`${state.recentAgentOutput}${event.textDelta}`);
        changed = true;
        break;
      }
      case "message.agent.done": {
        const state = this.getProgressState(event.sessionId);
        state.lastAgentOutputAt = now;
        state.lastEventAt = now;
        state.lastEventType = event.type;
        state.recentAgentOutput = truncateProgressText(event.finalText);
        changed = true;
        break;
      }
      case "approval.requested": {
        const state = this.getProgressState(event.request.sessionId);
        state.lastEventAt = now;
        state.lastEventType = event.type;
        state.pendingApprovals.set(event.request.id, {
          createdAt: event.request.createdAt,
          summary: summarizeProgressText(event.request.summary)
        });
        this.sessionIdByApprovalRequestId.set(event.request.id, event.request.sessionId);
        changed = true;
        break;
      }
      case "approval.resolved": {
        const sessionId = this.sessionIdByApprovalRequestId.get(event.requestId);
        if (!sessionId) {
          break;
        }

        this.sessionIdByApprovalRequestId.delete(event.requestId);
        const state = this.getProgressState(sessionId);
        state.lastEventAt = now;
        state.lastEventType = event.type;
        state.pendingApprovals.delete(event.requestId);
        changed = true;
        break;
      }
      default:
        break;
    }

    if (changed) {
      this.persistProgress();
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
      text: formatPromptForProgress(input)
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

  async listHiddenThreads(sessionId: string): Promise<ThreadSummary[]> {
    const workspace = await this.ensureSession(sessionId);
    return this.deps.codexAdapter.listHiddenThreads(workspace);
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
        pinned: false,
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

  async getSessionBindingInfo(sessionId: string): Promise<SessionBindingInfo | null> {
    await this.ensureSession(sessionId);
    return this.deps.codexAdapter.getSessionBindingInfo(sessionId);
  }

  async getSessionThreadReachability(sessionId: string): Promise<SessionThreadReachability> {
    await this.ensureSession(sessionId);
    return this.deps.codexAdapter.getSessionThreadReachability(sessionId);
  }

  async getProgress(sessionId: string): Promise<SessionProgress> {
    await this.ensureSession(sessionId);
    await this.hydrateProgressFromHistory(sessionId);
    const state = this.progressBySession.get(sessionId);
    const latestApproval = latestPendingApproval(state);
    return {
      lastEventAt: state?.lastEventAt,
      lastEventType: state?.lastEventType,
      lastAgentOutputAt: state?.lastAgentOutputAt,
      latestPendingApprovalAt: latestApproval?.createdAt,
      latestPendingApprovalSummary: latestApproval?.summary,
      lastUserMessage: state?.lastUserMessage,
      lastUserMessageAt: state?.lastUserMessageAt,
      pendingApprovalCount: state?.pendingApprovals.size ?? 0,
      recentAgentOutput: state?.recentAgentOutput ?? "",
      turnStartedAt: state?.turnStartedAt,
      waitingForApproval: Boolean(state && state.pendingApprovals.size > 0)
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

  async continueThread(channel: ChannelKind, sessionId: string, prompt: string): Promise<void> {
    const currentThread = await this.getCurrentThread(sessionId);
    if (!currentThread) {
      return;
    }

    await this.handleIncomingMessage({
      channel,
      sessionId,
      text: prompt
    });
  }

  async renameThread(sessionId: string, title: string): Promise<ThreadSummary | null> {
    await this.ensureSession(sessionId);
    const currentThread = await this.deps.codexAdapter.getSessionThread(sessionId);
    if (!currentThread) {
      return null;
    }

    return this.deps.codexAdapter.renameThread(sessionId, title);
  }

  async setThreadHidden(
    sessionId: string,
    threadId: string,
    hidden: boolean
  ): Promise<ThreadSummary | null> {
    const workspace = await this.ensureSession(sessionId);
    return this.deps.codexAdapter.setThreadHidden(workspace, threadId, hidden);
  }

  async setThreadPinned(
    sessionId: string,
    threadId: string,
    pinned: boolean
  ): Promise<ThreadSummary | null> {
    const workspace = await this.ensureSession(sessionId);
    return this.deps.codexAdapter.setThreadPinned(workspace, threadId, pinned);
  }

  async setProjectPinned(_sessionId: string, workspace: string, pinned: boolean): Promise<ProjectSummary> {
    return this.deps.codexAdapter.setProjectPinned(workspace, pinned);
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

  listApprovals(sessionId: string): ApprovalRequest[] {
    return this.deps.approvalBroker.listPending(sessionId);
  }
}
