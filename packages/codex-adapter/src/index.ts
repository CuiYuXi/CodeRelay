import { spawn } from "node:child_process";
import { basename, dirname, join } from "node:path";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

import type {
  ApprovalDecision,
  BridgeEvent,
  ChannelKind,
  CodexApprovalPolicy,
  CodexAdapter,
  ProjectSummary,
  ResumeThreadInput,
  SendPromptInput,
  StartThreadInput,
  ThreadHistoryEntry,
  ThreadSummary,
  TypedEventBus
} from "@coderelay/bridge-core";

type JsonRpcId = number | string;

type JsonRpcResponse = {
  id: JsonRpcId;
  error?: {
    code?: number;
    message?: string;
  };
  result?: unknown;
};

type AppServerNotification = {
  method: string;
  params?: unknown;
};

type AppServerServerRequest = {
  id: JsonRpcId;
  method: string;
  params?: unknown;
};

type AppServerClient = {
  request<TResult>(method: string, params: unknown): Promise<TResult>;
  setNotificationHandler(handler: (notification: AppServerNotification) => Promise<void>): void;
  setServerRequestHandler(handler: (request: AppServerServerRequest) => Promise<unknown>): void;
  start(): Promise<void>;
};

type AppServerThread = {
  cwd: string;
  id: string;
  name: string | null;
  preview: string;
  status:
    | { type: "active"; activeFlags: string[] }
    | { type: "idle" }
    | { type: "notLoaded" }
    | { type: "systemError" };
};

type AppServerThreadListResponse = {
  data: AppServerThread[];
  nextCursor?: string | null;
};

type AppServerThreadStartResponse = {
  thread: AppServerThread;
};

type AppServerThreadReadResponse = {
  thread: {
    turns: AppServerTurnHistory[];
  };
};

type AppServerTurn = {
  error: {
    message: string;
  } | null;
  id: string;
  status: "completed" | "failed" | "inProgress";
};

type AppServerTurnStartResponse = {
  turn: AppServerTurn;
};

type AgentMessageDeltaNotification = {
  delta: string;
  threadId: string;
  turnId: string;
};

type ItemCompletedNotification = {
  item: {
    text?: string;
    type: string;
  };
  threadId: string;
  turnId: string;
};

type TurnCompletedNotification = {
  threadId: string;
  turn: AppServerTurn;
};

type TurnStartedNotification = {
  threadId: string;
  turn: {
    id: string;
  };
};

type AppServerUserInput =
  | {
      text?: string;
      type: "text";
    }
  | {
      type: "image";
      url?: string;
    }
  | {
      path?: string;
      type: "localImage";
    }
  | {
      name?: string;
      path?: string;
      type: "skill";
    }
  | {
      name?: string;
      path?: string;
      type: "mention";
    };

type AppServerThreadItem =
  | {
      content: AppServerUserInput[];
      id: string;
      type: "userMessage";
    }
  | {
      id: string;
      phase?: "commentary" | "final_answer" | null;
      text: string;
      type: "agentMessage";
    }
  | {
      id: string;
      type: string;
      text?: string;
      content?: AppServerUserInput[];
      phase?: "commentary" | "final_answer" | null;
    };

type AppServerTurnHistory = {
  id: string;
  items: AppServerThreadItem[];
  status: "completed" | "failed" | "inProgress" | "interrupted";
};

type ThreadStatusChangedNotification = {
  status: AppServerThread["status"];
  threadId: string;
};

type CommandExecutionApprovalRequest = {
  command?: string | null;
  cwd?: string | null;
  reason?: string | null;
  threadId: string;
};

type FileChangeApprovalRequest = {
  grantRoot?: string | null;
  reason?: string | null;
  threadId: string;
};

type PermissionsApprovalRequest = {
  permissions: {
    fileSystem: {
      read: string[] | null;
      write: string[] | null;
    } | null;
    network: {
      enabled: boolean | null;
    } | null;
  };
  reason: string | null;
  threadId: string;
};

type SessionState = {
  activeTurnId?: string;
  channel: ChannelKind;
  sessionId: string;
  thread: ThreadSummary;
};

type CodexAppServerAdapterConfig = {
  approvalPolicy: CodexApprovalPolicy;
  client?: AppServerClient;
  clientName: string;
  clientVersion?: string;
  command?: string;
  eventBus: TypedEventBus<BridgeEvent>;
  requestApproval?: (
    channel: ChannelKind,
    sessionId: string,
    summary: string
  ) => Promise<ApprovalDecision>;
  sessionBindingStore?: SessionBindingStore;
  workspaceRoot: string;
};

type PersistedSessionBinding = {
  channel: ChannelKind;
  sessionId: string;
  thread: ThreadSummary;
};

type SessionBindingStore = {
  load(): PersistedSessionBinding[];
  save(bindings: PersistedSessionBinding[]): void;
};

class FileSessionBindingStore implements SessionBindingStore {
  constructor(private readonly filePath: string) {}

  load(): PersistedSessionBinding[] {
    if (!existsSync(this.filePath)) {
      return [];
    }

    try {
      const raw = readFileSync(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as { sessions?: PersistedSessionBinding[] } | PersistedSessionBinding[];
      const sessions = Array.isArray(parsed) ? parsed : parsed.sessions;
      if (!Array.isArray(sessions)) {
        return [];
      }

      return sessions.filter((binding) => {
        return (
          typeof binding?.sessionId === "string" &&
          typeof binding?.channel === "string" &&
          typeof binding?.thread?.id === "string" &&
          typeof binding.thread.workspace === "string" &&
          typeof binding.thread.title === "string" &&
          typeof binding.thread.status === "string"
        );
      });
    } catch {
      return [];
    }
  }

  save(bindings: PersistedSessionBinding[]): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(
      this.filePath,
      `${JSON.stringify({ version: 1, sessions: bindings }, null, 2)}\n`,
      "utf8"
    );
  }
}

class ProcessAppServerClient implements AppServerClient {
  private child?: ReturnType<typeof spawn>;
  private readonly pending = new Map<
    JsonRpcId,
    {
      reject: (reason?: unknown) => void;
      resolve: (value: unknown) => void;
    }
  >();
  private nextId = 1;
  private notificationHandler: (notification: AppServerNotification) => Promise<void> = async () => {};
  private serverRequestHandler: (request: AppServerServerRequest) => Promise<unknown> = async () => ({
    declined: true
  });
  private startPromise?: Promise<void>;

  constructor(
    private readonly config: {
      clientName: string;
      clientVersion: string;
      command: string;
      workspaceRoot: string;
    }
  ) {}

  setNotificationHandler(handler: (notification: AppServerNotification) => Promise<void>): void {
    this.notificationHandler = handler;
  }

  setServerRequestHandler(handler: (request: AppServerServerRequest) => Promise<unknown>): void {
    this.serverRequestHandler = handler;
  }

  async start(): Promise<void> {
    if (!this.startPromise) {
      this.startPromise = this.startInternal();
    }

    return this.startPromise;
  }

  async request<TResult>(method: string, params: unknown): Promise<TResult> {
    await this.start();
    return this.requestAfterStart<TResult>(method, params);
  }

  private async startInternal(): Promise<void> {
    if (!existsSync(this.config.workspaceRoot)) {
      throw new Error(
        `Configured workspace does not exist: ${this.config.workspaceRoot}. Update CODERELAY_DEFAULT_WORKSPACE in your local env file.`
      );
    }

    const child = spawn(this.config.command, ["app-server"], {
      cwd: this.config.workspaceRoot,
      stdio: ["pipe", "pipe", "pipe"]
    });
    this.child = child;

    const output = createInterface({
      crlfDelay: Infinity,
      input: child.stdout
    });
    output.on("line", (line) => {
      void this.handleStdoutLine(line);
    });

    const errorOutput = createInterface({
      crlfDelay: Infinity,
      input: child.stderr
    });
    let suppressHtmlBlock = false;
    errorOutput.on("line", (line) => {
      if (suppressHtmlBlock) {
        if (line.includes("</html>")) {
          suppressHtmlBlock = false;
        }
        return;
      }

      if (line.includes("failed to warm featured plugin ids cache")) {
        suppressHtmlBlock = true;
        console.warn("[CodexAppServer] suppressed noisy featured-plugin warmup error.");
        return;
      }

      if (
        line.includes("ignoring interface.defaultPrompt") ||
        line.includes("Failed to delete shell snapshot")
      ) {
        return;
      }

      if (line.trim().length > 0) {
        console.warn(`[CodexAppServer] ${line}`);
      }
    });

    child.once("error", (error) => {
      this.rejectPending(error);
    });
    child.once("exit", (code, signal) => {
      this.rejectPending(
        new Error(`codex app-server exited unexpectedly (code=${code ?? "null"}, signal=${signal ?? "null"}).`)
      );
    });

    await this.requestAfterStart("initialize", {
      capabilities: null,
      clientInfo: {
        name: this.config.clientName,
        version: this.config.clientVersion
      }
    });
  }

  private async handleStdoutLine(line: string): Promise<void> {
    const trimmed = line.trim();
    if (!trimmed) {
      return;
    }

    let message: unknown;
    try {
      message = JSON.parse(trimmed);
    } catch {
      console.warn(`[CodexAppServer] Ignored non-JSON stdout line: ${trimmed}`);
      return;
    }

    if (isServerRequest(message)) {
      const response = await this.serverRequestHandler(message);
      this.send({
        id: message.id,
        jsonrpc: "2.0",
        result: response
      });
      return;
    }

    if (isResponse(message)) {
      const pending = this.pending.get(message.id);
      if (!pending) {
        return;
      }

      this.pending.delete(message.id);
      if (message.error) {
        pending.reject(
          new Error(message.error.message ?? `Codex app-server request ${String(message.id)} failed.`)
        );
      } else {
        pending.resolve(message.result);
      }
      return;
    }

    if (isNotification(message)) {
      await this.notificationHandler(message);
    }
  }

  private requestAfterStart<TResult>(method: string, params: unknown): Promise<TResult> {
    if (!this.child?.stdin) {
      throw new Error("codex app-server has not been started.");
    }

    const id = this.nextId++;
    const responsePromise = new Promise<TResult>((resolve, reject) => {
      this.pending.set(id, { reject, resolve: (value) => resolve(value as TResult) });
    });

    this.send({
      id,
      jsonrpc: "2.0",
      method,
      params
    });

    return responsePromise;
  }

  private rejectPending(error: unknown): void {
    for (const pending of this.pending.values()) {
      pending.reject(error);
    }
    this.pending.clear();
  }

  private send(message: Record<string, unknown>): void {
    if (!this.child?.stdin || this.child.stdin.destroyed) {
      throw new Error("codex app-server stdin is not available.");
    }

    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }
}

function isNotification(message: unknown): message is AppServerNotification {
  return typeof message === "object" && message !== null && "method" in message && !("id" in message);
}

function isResponse(message: unknown): message is JsonRpcResponse {
  return typeof message === "object" && message !== null && "id" in message && !("method" in message);
}

function isServerRequest(message: unknown): message is AppServerServerRequest {
  return typeof message === "object" && message !== null && "id" in message && "method" in message;
}

function mapThreadSummary(thread: AppServerThread): ThreadSummary {
  const title = thread.name ?? thread.preview.trim();

  return {
    id: thread.id,
    status: mapThreadStatus(thread.status),
    title: title || "Untitled Thread",
    workspace: thread.cwd
  };
}

function buildProjectName(workspace: string): string {
  return basename(workspace) || workspace;
}

function mapThreadStatus(threadStatus: AppServerThread["status"]): ThreadSummary["status"] {
  switch (threadStatus.type) {
    case "active":
      return threadStatus.activeFlags.includes("waitingOnApproval") ? "awaiting_approval" : "running";
    case "systemError":
      return "failed";
    case "idle":
    case "notLoaded":
    default:
      return "idle";
  }
}

function normalizeRestoredThreadSummary(thread: ThreadSummary): ThreadSummary {
  if (thread.status === "running" || thread.status === "awaiting_approval") {
    return {
      ...thread,
      status: "idle"
    };
  }

  return thread;
}

function summarizeUserInput(input: AppServerUserInput): string {
  switch (input.type) {
    case "text":
      return input.text?.trim() || "";
    case "image":
      return "[image]";
    case "localImage":
      return input.path ? `[local image: ${basename(input.path)}]` : "[local image]";
    case "skill":
      return input.name ? `[skill: ${input.name}]` : "[skill]";
    case "mention":
      return input.name ? `[mention: ${input.name}]` : "[mention]";
    default:
      return "";
  }
}

function flattenThreadHistory(turns: AppServerTurnHistory[]): ThreadHistoryEntry[] {
  const entries: ThreadHistoryEntry[] = [];

  for (const turn of turns) {
    for (const item of turn.items) {
      if (item.type === "userMessage") {
        if (!Array.isArray(item.content)) {
          continue;
        }

        const text = item.content
          .map((contentItem) => summarizeUserInput(contentItem))
          .filter(Boolean)
          .join(" ")
          .trim();
        if (!text) {
          continue;
        }

        entries.push({
          itemId: item.id,
          role: "user",
          text
        });
        continue;
      }

      if (item.type === "agentMessage") {
        if (item.phase === "commentary") {
          continue;
        }

        if (typeof item.text !== "string") {
          continue;
        }

        const text = item.text.trim();
        if (!text) {
          continue;
        }

        entries.push({
          itemId: item.id,
          role: "assistant",
          text
        });
      }
    }
  }

  return entries;
}

function buildCommandApprovalSummary(params: CommandExecutionApprovalRequest): string {
  const parts = ["Codex requested command approval."];

  if (params.command) {
    parts.push(`Command: ${params.command}`);
  }
  if (params.cwd) {
    parts.push(`Cwd: ${params.cwd}`);
  }
  if (params.reason) {
    parts.push(`Reason: ${params.reason}`);
  }

  return parts.join("\n");
}

function buildFileChangeApprovalSummary(params: FileChangeApprovalRequest): string {
  const parts = ["Codex requested file change approval."];

  if (params.reason) {
    parts.push(`Reason: ${params.reason}`);
  }
  if (params.grantRoot) {
    parts.push(`Grant root: ${params.grantRoot}`);
  }

  return parts.join("\n");
}

function buildPermissionsApprovalSummary(params: PermissionsApprovalRequest): string {
  const parts = ["Codex requested extra permissions."];

  if (params.reason) {
    parts.push(`Reason: ${params.reason}`);
  }
  if (params.permissions.network?.enabled) {
    parts.push("Network access: requested");
  }
  if (params.permissions.fileSystem?.read?.length) {
    parts.push(`File read paths: ${params.permissions.fileSystem.read.join(", ")}`);
  }
  if (params.permissions.fileSystem?.write?.length) {
    parts.push(`File write paths: ${params.permissions.fileSystem.write.join(", ")}`);
  }

  return parts.join("\n");
}

function normalizeGrantedPermissions(params: PermissionsApprovalRequest["permissions"]): {
  fileSystem?: PermissionsApprovalRequest["permissions"]["fileSystem"];
  network?: PermissionsApprovalRequest["permissions"]["network"];
} {
  const permissions: {
    fileSystem?: PermissionsApprovalRequest["permissions"]["fileSystem"];
    network?: PermissionsApprovalRequest["permissions"]["network"];
  } = {};

  if (params.network) {
    permissions.network = params.network;
  }
  if (params.fileSystem) {
    permissions.fileSystem = params.fileSystem;
  }

  return permissions;
}

export class MockCodexAdapter implements CodexAdapter {
  private readonly sessionThreads = new Map<string, ThreadSummary>();
  private readonly threadHistoryBySession = new Map<string, ThreadHistoryEntry[]>();
  private approvalPolicy: CodexApprovalPolicy = "untrusted";

  constructor(private readonly eventBus: TypedEventBus<BridgeEvent>) {}

  getApprovalPolicy(): CodexApprovalPolicy {
    return this.approvalPolicy;
  }

  async setApprovalPolicy(policy: CodexApprovalPolicy): Promise<void> {
    this.approvalPolicy = policy;
  }

  async getSessionThread(sessionId: string): Promise<ThreadSummary | null> {
    return this.sessionThreads.get(sessionId) ?? null;
  }

  async clearSessionThread(sessionId: string): Promise<void> {
    this.sessionThreads.delete(sessionId);
    this.threadHistoryBySession.delete(sessionId);
  }

  async listProjects(limit: number): Promise<ProjectSummary[]> {
    const projectMap = new Map<string, ProjectSummary>();
    for (const thread of this.sessionThreads.values()) {
      const existing = projectMap.get(thread.workspace);
      if (existing) {
        existing.threadCount += 1;
        continue;
      }

      projectMap.set(thread.workspace, {
        name: buildProjectName(thread.workspace),
        threadCount: 1,
        workspace: thread.workspace
      });
    }

    return Array.from(projectMap.values()).slice(0, Math.max(limit, 1));
  }

  async listThreads(workspace: string): Promise<ThreadSummary[]> {
    const threads = Array.from(this.sessionThreads.values()).filter((thread) => thread.workspace === workspace);
    if (threads.length > 0) {
      return threads;
    }

    return [
      {
        id: "mock-thread",
        workspace,
        title: "Mock Thread",
        status: "idle"
      }
    ];
  }

  async readThreadHistory(sessionId: string, limit: number): Promise<ThreadHistoryEntry[]> {
    const history = this.threadHistoryBySession.get(sessionId) ?? [];
    return history.slice(-Math.max(limit, 1));
  }

  async startThread(input: StartThreadInput): Promise<ThreadSummary> {
    const thread: ThreadSummary = {
      id: `mock-${Date.now()}`,
      workspace: input.workspace,
      title: input.title ?? "New Thread",
      status: "idle"
    };

    if (input.sessionId) {
      this.sessionThreads.set(input.sessionId, thread);
    }

    return thread;
  }

  async resumeThread(input: ResumeThreadInput): Promise<ThreadSummary> {
    const thread: ThreadSummary = {
      id: input.threadId,
      workspace: input.workspace,
      title: `Resumed ${input.threadId}`,
      status: "idle"
    };

    this.sessionThreads.set(input.sessionId, thread);
    return thread;
  }

  async sendPrompt(input: SendPromptInput): Promise<void> {
    const existingThread = this.sessionThreads.get(input.sessionId);
    if (!existingThread) {
      const thread: ThreadSummary = {
        id: `mock-${Date.now()}`,
        workspace: process.cwd(),
        title: "Mock Thread",
        status: "running"
      };
      this.sessionThreads.set(input.sessionId, thread);
    } else {
      this.sessionThreads.set(input.sessionId, {
        ...existingThread,
        status: "running"
      });
    }

    await this.eventBus.publish({
      type: "turn.started",
      sessionId: input.sessionId
    });
    await this.eventBus.publish({
      type: "message.agent.delta",
      channel: input.channel,
      sessionId: input.sessionId,
      textDelta: `[mock] received: ${input.text}`
    });
    await this.eventBus.publish({
      type: "message.agent.done",
      channel: input.channel,
      sessionId: input.sessionId,
      finalText: `[mock] Codex integration is not wired yet. Message was: ${input.text}`
    });
    await this.eventBus.publish({
      type: "turn.completed",
      sessionId: input.sessionId
    });

    const history = this.threadHistoryBySession.get(input.sessionId) ?? [];
    history.push(
      {
        itemId: `mock-user-${Date.now()}`,
        role: "user",
        text: input.text
      },
      {
        itemId: `mock-assistant-${Date.now()}`,
        role: "assistant",
        text: `[mock] Codex integration is not wired yet. Message was: ${input.text}`
      }
    );
    this.threadHistoryBySession.set(input.sessionId, history);

    const currentThread = this.sessionThreads.get(input.sessionId);
    if (currentThread) {
      this.sessionThreads.set(input.sessionId, {
        ...currentThread,
        status: "idle"
      });
    }
  }

  async interruptTurn(_sessionId: string): Promise<void> {
    return;
  }
}

export class CodexAppServerAdapter implements CodexAdapter {
  private readonly client: AppServerClient;
  private readonly sessions = new Map<string, SessionState>();
  private readonly sessionIdByThreadId = new Map<string, string>();
  private readonly sessionBindingStore: SessionBindingStore;
  private readonly turnsWithFinalMessage = new Set<string>();
  private approvalPolicy: CodexApprovalPolicy;

  constructor(private readonly config: CodexAppServerAdapterConfig) {
    this.client =
      config.client ??
      new ProcessAppServerClient({
        clientName: config.clientName,
        clientVersion: config.clientVersion ?? "0.1.0",
        command: config.command ?? "codex",
        workspaceRoot: config.workspaceRoot
      });
    this.sessionBindingStore =
      config.sessionBindingStore ??
      new FileSessionBindingStore(join(config.workspaceRoot, ".coderelay", "session-bindings.json"));
    this.approvalPolicy = config.approvalPolicy;

    this.client.setNotificationHandler(async (notification) => {
      await this.handleNotification(notification);
    });
    this.client.setServerRequestHandler(async (request) => this.handleServerRequest(request));
    this.restorePersistedSessions();
  }

  getApprovalPolicy(): CodexApprovalPolicy {
    return this.approvalPolicy;
  }

  async setApprovalPolicy(policy: CodexApprovalPolicy): Promise<void> {
    this.approvalPolicy = policy;
  }

  async listThreads(workspace: string): Promise<ThreadSummary[]> {
    const response = await this.client.request<AppServerThreadListResponse>("thread/list", {
      cwd: workspace
    });

    return response.data.map((thread) => mapThreadSummary(thread));
  }

  async listProjects(limit: number): Promise<ProjectSummary[]> {
    const requestedLimit = Math.max(limit, 1);
    const projects = new Map<string, ProjectSummary>();
    let cursor: string | null | undefined;

    do {
      const response = await this.client.request<AppServerThreadListResponse>("thread/list", {
        cursor,
        limit: 100,
        sortKey: "updated_at"
      });

      for (const thread of response.data) {
        const existing = projects.get(thread.cwd);
        if (existing) {
          existing.threadCount += 1;
          continue;
        }

        projects.set(thread.cwd, {
          name: buildProjectName(thread.cwd),
          threadCount: 1,
          workspace: thread.cwd
        });
      }

      cursor = response.nextCursor;
    } while (cursor && projects.size < requestedLimit);

    return Array.from(projects.values()).slice(0, requestedLimit);
  }

  async getSessionThread(sessionId: string): Promise<ThreadSummary | null> {
    return this.sessions.get(sessionId)?.thread ?? null;
  }

  async clearSessionThread(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return;
    }

    this.sessions.delete(sessionId);
    this.sessionIdByThreadId.delete(session.thread.id);
    this.persistSessionBindings();
  }

  async readThreadHistory(sessionId: string, limit: number): Promise<ThreadHistoryEntry[]> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return [];
    }

    const response = await this.client.request<AppServerThreadReadResponse>("thread/read", {
      includeTurns: true,
      threadId: session.thread.id
    });

    return flattenThreadHistory(response.thread.turns).slice(-Math.max(limit, 1));
  }

  async startThread(input: StartThreadInput): Promise<ThreadSummary> {
    const response = await this.client.request<AppServerThreadStartResponse>("thread/start", {
      approvalPolicy: this.approvalPolicy,
      cwd: input.workspace,
      experimentalRawEvents: false,
      persistExtendedHistory: false
    });

    if (input.title) {
      await this.client.request("thread/name/set", {
        name: input.title,
        threadId: response.thread.id
      });
    }

    const summary = mapThreadSummary(response.thread);
    const boundSummary = input.title ? { ...summary, title: input.title } : summary;

    if (input.sessionId && input.channel) {
      this.bindSessionToThread(input.sessionId, input.channel, boundSummary);
    }

    return boundSummary;
  }

  async resumeThread(input: ResumeThreadInput): Promise<ThreadSummary> {
    const response = await this.client.request<{ thread: AppServerThread }>("thread/resume", {
      approvalPolicy: this.approvalPolicy,
      cwd: input.workspace,
      persistExtendedHistory: false,
      threadId: input.threadId
    });

    const summary = mapThreadSummary(response.thread);
    this.bindSessionToThread(input.sessionId, input.channel, summary);
    return summary;
  }

  async sendPrompt(input: SendPromptInput): Promise<void> {
    const session = await this.ensureSession(input);
    const userInput = [
      {
        text: input.text,
        text_elements: [],
        type: "text"
      }
    ];

    if (session.activeTurnId) {
      try {
        await this.client.request("turn/steer", {
          expectedTurnId: session.activeTurnId,
          input: userInput,
          threadId: session.thread.id
        });
        return;
      } catch {
        session.activeTurnId = undefined;
      }
    }

    const response = await this.client.request<AppServerTurnStartResponse>("turn/start", {
      approvalPolicy: this.approvalPolicy,
      input: userInput,
      threadId: session.thread.id
    });
    session.activeTurnId = response.turn.id;
  }

  async interruptTurn(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session?.activeTurnId) {
      return;
    }

    await this.client.request("turn/interrupt", {
      threadId: session.thread.id,
      turnId: session.activeTurnId
    });
    session.activeTurnId = undefined;
    session.thread = {
      ...session.thread,
      status: "idle"
    };
    this.persistSessionBindings();
  }

  private async ensureSession(input: SendPromptInput): Promise<SessionState> {
    const existing = this.sessions.get(input.sessionId);
    if (existing) {
      existing.channel = input.channel;
      return existing;
    }

    const response = await this.client.request<AppServerThreadStartResponse>("thread/start", {
      approvalPolicy: this.approvalPolicy,
      cwd: this.config.workspaceRoot,
      experimentalRawEvents: false,
      persistExtendedHistory: false
    });

    return this.bindSessionToThread(input.sessionId, input.channel, mapThreadSummary(response.thread));
  }

  private findSessionByThreadId(threadId: string): SessionState | undefined {
    const sessionId = this.sessionIdByThreadId.get(threadId);
    return sessionId ? this.sessions.get(sessionId) : undefined;
  }

  private bindSessionToThread(
    sessionId: string,
    channel: ChannelKind,
    thread: ThreadSummary,
    persist = true
  ): SessionState {
    const previous = this.sessions.get(sessionId);
    if (previous) {
      this.sessionIdByThreadId.delete(previous.thread.id);
    }

    const session: SessionState = {
      activeTurnId: undefined,
      channel,
      sessionId,
      thread
    };
    this.sessions.set(sessionId, session);
    this.sessionIdByThreadId.set(thread.id, sessionId);
    if (persist) {
      this.persistSessionBindings();
    }

    return session;
  }

  private persistSessionBindings(): void {
    this.sessionBindingStore.save(
      Array.from(this.sessions.values()).map((session) => ({
        channel: session.channel,
        sessionId: session.sessionId,
        thread: session.thread
      }))
    );
  }

  private restorePersistedSessions(): void {
    let restoredAny = false;
    for (const binding of this.sessionBindingStore.load()) {
      this.bindSessionToThread(
        binding.sessionId,
        binding.channel,
        normalizeRestoredThreadSummary(binding.thread),
        false
      );
      restoredAny = true;
    }

    if (restoredAny) {
      this.persistSessionBindings();
    }
  }

  private async handleNotification(notification: AppServerNotification): Promise<void> {
    switch (notification.method) {
      case "turn/started": {
        const params = notification.params as TurnStartedNotification;
        const session = this.findSessionByThreadId(params.threadId);
        if (!session) {
          return;
        }

        session.activeTurnId = params.turn.id;
        session.thread = {
          ...session.thread,
          status: "running"
        };
        this.persistSessionBindings();
        await this.config.eventBus.publish({
          type: "turn.started",
          sessionId: session.sessionId
        });
        return;
      }
      case "item/agentMessage/delta": {
        const params = notification.params as AgentMessageDeltaNotification;
        const session = this.findSessionByThreadId(params.threadId);
        if (!session) {
          return;
        }

        await this.config.eventBus.publish({
          type: "message.agent.delta",
          channel: session.channel,
          sessionId: session.sessionId,
          textDelta: params.delta
        });
        return;
      }
      case "item/completed": {
        const params = notification.params as ItemCompletedNotification;
        const session = this.findSessionByThreadId(params.threadId);
        if (!session || params.item.type !== "agentMessage" || typeof params.item.text !== "string") {
          return;
        }

        this.turnsWithFinalMessage.add(params.turnId);
        await this.config.eventBus.publish({
          type: "message.agent.done",
          channel: session.channel,
          sessionId: session.sessionId,
          finalText: params.item.text
        });
        return;
      }
      case "thread/status/changed": {
        const params = notification.params as ThreadStatusChangedNotification;
        const session = this.findSessionByThreadId(params.threadId);
        if (!session) {
          return;
        }

        session.thread = {
          ...session.thread,
          status: mapThreadStatus(params.status)
        };
        this.persistSessionBindings();
        return;
      }
      case "turn/completed": {
        const params = notification.params as TurnCompletedNotification;
        const session = this.findSessionByThreadId(params.threadId);
        if (!session) {
          return;
        }

        if (session.activeTurnId === params.turn.id) {
          session.activeTurnId = undefined;
        }

        session.thread = {
          ...session.thread,
          status: params.turn.status === "failed" ? "failed" : "idle"
        };
        this.persistSessionBindings();

        if (params.turn.status === "failed" && params.turn.error && !this.turnsWithFinalMessage.has(params.turn.id)) {
          await this.config.eventBus.publish({
            type: "message.agent.done",
            channel: session.channel,
            sessionId: session.sessionId,
            finalText: `[Codex error] ${params.turn.error.message}`
          });
        }

        this.turnsWithFinalMessage.delete(params.turn.id);
        await this.config.eventBus.publish({
          type: "turn.completed",
          sessionId: session.sessionId
        });
        return;
      }
      default:
        return;
    }
  }

  private async handleServerRequest(request: AppServerServerRequest): Promise<unknown> {
    switch (request.method) {
      case "item/commandExecution/requestApproval": {
        const params = request.params as CommandExecutionApprovalRequest;
        const decision = await this.requestApproval(params.threadId, buildCommandApprovalSummary(params));
        return {
          decision: decision === "allow" ? "accept" : "decline"
        };
      }
      case "item/fileChange/requestApproval": {
        const params = request.params as FileChangeApprovalRequest;
        const decision = await this.requestApproval(params.threadId, buildFileChangeApprovalSummary(params));
        return {
          decision: decision === "allow" ? "accept" : "decline"
        };
      }
      case "item/permissions/requestApproval": {
        const params = request.params as PermissionsApprovalRequest;
        const decision = await this.requestApproval(params.threadId, buildPermissionsApprovalSummary(params));
        return {
          permissions: decision === "allow" ? normalizeGrantedPermissions(params.permissions) : {},
          scope: "turn"
        };
      }
      default:
        throw new Error(`Unsupported app-server request: ${request.method}`);
    }
  }

  private async requestApproval(threadId: string, summary: string): Promise<ApprovalDecision> {
    const session = this.findSessionByThreadId(threadId);
    if (!session || !this.config.requestApproval) {
      return "deny";
    }

    return this.config.requestApproval(session.channel, session.sessionId, summary);
  }
}
