import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { basename, dirname, join, resolve, sep } from "node:path";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

import type {
  ApprovalDecision,
  BridgeEvent,
  ChannelKind,
  CodexApprovalPolicy,
  CodexAdapter,
  PromptAttachment,
  ProjectSummary,
  ResumeThreadInput,
  SendPromptInput,
  SessionBindingInfo,
  SessionThreadReachability,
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
      text_elements?: unknown[];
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
  bindingInfo: SessionBindingInfo;
  channel: ChannelKind;
  sessionId: string;
  thread: ThreadSummary;
};

type CodexAppServerAdapterConfig = {
  attachmentMaterializer?: AttachmentMaterializer;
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
  threadPreferenceStore?: ThreadPreferenceStore;
  workspaceRoot: string;
};

type MaterializedAttachment = PromptAttachment & {
  downloadError?: string;
  localPath?: string;
};

type PersistedSessionBindingMetadata = {
  updatedAt?: string;
  updatedBy?: "started" | "resumed";
};

type AttachmentMaterializer = {
  materialize(
    workspace: string,
    sessionId: string,
    attachment: PromptAttachment
  ): Promise<MaterializedAttachment>;
};

type PersistedSessionBinding = {
  binding?: PersistedSessionBindingMetadata;
  channel: ChannelKind;
  sessionId: string;
  thread: ThreadSummary;
};

type SessionBindingStore = {
  describeSource(): string;
  load(): PersistedSessionBinding[];
  save(bindings: PersistedSessionBinding[]): void;
};

type PersistedThreadPreference = {
  hidden?: boolean;
  pinned?: boolean;
  threadId: string;
  workspace: string;
};

type PersistedProjectPreference = {
  pinned?: boolean;
  workspace: string;
};

type PersistedPreferences = {
  projects: PersistedProjectPreference[];
  threads: PersistedThreadPreference[];
};

type ThreadPreferenceStore = {
  load(): PersistedPreferences;
  save(preferences: PersistedPreferences): void;
};

function isPersistedSessionBindingMetadata(
  value: unknown
): value is PersistedSessionBindingMetadata {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const metadata = value as PersistedSessionBindingMetadata;
  return (
    (metadata.updatedAt === undefined || typeof metadata.updatedAt === "string") &&
    (metadata.updatedBy === undefined ||
      metadata.updatedBy === "started" ||
      metadata.updatedBy === "resumed")
  );
}

function isPersistedSessionBinding(value: unknown): value is PersistedSessionBinding {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const binding = value as PersistedSessionBinding;
  return (
    typeof binding.sessionId === "string" &&
    typeof binding.channel === "string" &&
    typeof binding.thread?.id === "string" &&
    typeof binding.thread.workspace === "string" &&
    typeof binding.thread.title === "string" &&
    typeof binding.thread.status === "string" &&
    (binding.binding === undefined || isPersistedSessionBindingMetadata(binding.binding))
  );
}

function describeSessionBindingStorePath(filePath: string): string {
  const normalized = filePath.split(sep).join("/");
  const marker = "/.coderelay/";
  const markerIndex = normalized.lastIndexOf(marker);
  return markerIndex >= 0 ? normalized.slice(markerIndex + 1) : normalized;
}

class FileSessionBindingStore implements SessionBindingStore {
  constructor(private readonly filePath: string) {}

  describeSource(): string {
    return describeSessionBindingStorePath(this.filePath);
  }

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

      return sessions.filter((binding) => isPersistedSessionBinding(binding));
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

class FileThreadPreferenceStore implements ThreadPreferenceStore {
  constructor(private readonly filePath: string) {}

  load(): PersistedPreferences {
    if (!existsSync(this.filePath)) {
      return { projects: [], threads: [] };
    }

    try {
      const raw = readFileSync(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as
        | {
            projects?: PersistedProjectPreference[];
            threads?: PersistedThreadPreference[];
          }
        | PersistedThreadPreference[];
      const threads = Array.isArray(parsed) ? parsed : parsed.threads;
      const projects = Array.isArray(parsed) ? [] : parsed.projects;

      return {
        projects: Array.isArray(projects) ? projects.filter(isPersistedProjectPreference) : [],
        threads: Array.isArray(threads) ? threads.filter(isPersistedThreadPreference) : []
      };
    } catch {
      return { projects: [], threads: [] };
    }
  }

  save(preferences: PersistedPreferences): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(
      this.filePath,
      `${JSON.stringify({ version: 1, ...preferences }, null, 2)}\n`,
      "utf8"
    );
  }
}

function isPersistedThreadPreference(value: unknown): value is PersistedThreadPreference {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const preference = value as PersistedThreadPreference;
  return (
    typeof preference.threadId === "string" &&
    typeof preference.workspace === "string" &&
    (preference.hidden === undefined || typeof preference.hidden === "boolean") &&
    (preference.pinned === undefined || typeof preference.pinned === "boolean")
  );
}

function isPersistedProjectPreference(value: unknown): value is PersistedProjectPreference {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const preference = value as PersistedProjectPreference;
  return (
    typeof preference.workspace === "string" &&
    (preference.pinned === undefined || typeof preference.pinned === "boolean")
  );
}

function sanitizePathSegment(value: string, fallback = "item"): string {
  const sanitized = value.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return sanitized || fallback;
}

class FileAttachmentMaterializer implements AttachmentMaterializer {
  async materialize(
    workspace: string,
    sessionId: string,
    attachment: PromptAttachment
  ): Promise<MaterializedAttachment> {
    try {
      const response = await fetch(attachment.url);
      if (!response.ok) {
        throw new Error(`download failed with status ${response.status}`);
      }

      const downloadDate = new Date().toISOString().slice(0, 10);
      const targetPath = join(
        workspace,
        ".coderelay",
        "inbox",
        downloadDate,
        sanitizePathSegment(sessionId, "session"),
        `${Date.now()}-${randomUUID().slice(0, 8)}-${sanitizePathSegment(attachment.name, "attachment")}`
      );

      mkdirSync(dirname(targetPath), { recursive: true });
      writeFileSync(targetPath, Buffer.from(await response.arrayBuffer()));

      return {
        ...attachment,
        localPath: targetPath
      };
    } catch (error) {
      return {
        ...attachment,
        downloadError: error instanceof Error ? error.message : String(error)
      };
    }
  }
}

function threadPreferenceKey(workspace: string, threadId: string): string {
  return `${workspace}\0${threadId}`;
}

type ThreadPreferenceMap = Map<string, PersistedThreadPreference>;
type ProjectPreferenceMap = Map<string, PersistedProjectPreference>;

function applyThreadPreference(
  thread: ThreadSummary,
  threadPreferences: ThreadPreferenceMap
): ThreadSummary {
  const preference = threadPreferences.get(threadPreferenceKey(thread.workspace, thread.id));
  return {
    ...thread,
    hidden: preference?.hidden || undefined,
    pinned: preference?.pinned || undefined
  };
}

function sortThreadsWithPreferences(
  threads: ThreadSummary[],
  threadPreferences: ThreadPreferenceMap
): ThreadSummary[] {
  return threads
    .map((thread, index) => ({
      index,
      thread: applyThreadPreference(thread, threadPreferences)
    }))
    .sort((left, right) => {
      const leftPinned = left.thread.pinned ? 1 : 0;
      const rightPinned = right.thread.pinned ? 1 : 0;
      return rightPinned - leftPinned || left.index - right.index;
    })
    .map((entry) => entry.thread);
}

function visibleThreads(
  threads: ThreadSummary[],
  threadPreferences: ThreadPreferenceMap
): ThreadSummary[] {
  return sortThreadsWithPreferences(threads, threadPreferences).filter((thread) => !thread.hidden);
}

function hiddenThreads(
  threads: ThreadSummary[],
  threadPreferences: ThreadPreferenceMap
): ThreadSummary[] {
  return sortThreadsWithPreferences(threads, threadPreferences).filter((thread) => thread.hidden);
}

function applyProjectPreference(
  project: ProjectSummary,
  projectPreferences: ProjectPreferenceMap
): ProjectSummary {
  const preference = projectPreferences.get(project.workspace);
  return {
    ...project,
    pinned: preference?.pinned || undefined
  };
}

function sortProjectsWithPreferences(
  projects: ProjectSummary[],
  projectPreferences: ProjectPreferenceMap
): ProjectSummary[] {
  return projects
    .map((project, index) => ({
      index,
      project: applyProjectPreference(project, projectPreferences)
    }))
    .sort((left, right) => {
      const leftPinned = left.project.pinned ? 1 : 0;
      const rightPinned = right.project.pinned ? 1 : 0;
      return rightPinned - leftPinned || left.index - right.index;
    })
    .map((entry) => entry.project);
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

function buildLiveSessionBindingInfo(
  source: "started" | "resumed",
  timestamp = new Date().toISOString()
): SessionBindingInfo {
  return {
    currentSource: source,
    lastBoundAt: timestamp,
    lastBoundBy: source
  };
}

function buildRestoredSessionBindingInfo(
  binding: PersistedSessionBinding,
  restoredAt: string,
  restoredFrom: string
): SessionBindingInfo {
  return {
    currentSource: "restored",
    lastBoundAt: binding.binding?.updatedAt,
    lastBoundBy: binding.binding?.updatedBy,
    lastRestoredAt: restoredAt,
    lastRestoredFrom: restoredFrom
  };
}

function isMissingThreadError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const message = error.message.toLowerCase();
  return (
    message.includes("thread not found") ||
    message.includes("unknown thread") ||
    message.includes("no thread")
  );
}

function describeMissingSessionThread(session: SessionState): string {
  const threadId = session.thread.id;
  if (session.bindingInfo.currentSource === "restored") {
    return [
      `restored session binding points to a Codex thread that is not available on this machine: ${threadId}`,
      "This usually means the thread was created on another computer, or local Codex thread data changed.",
      "Use /coderelay resume to switch to an existing local thread, or reopen the same thread from Codex on this machine."
    ].join(" ");
  }

  return `current Codex thread is no longer available: ${threadId}`;
}

function summarizeMissingSessionThread(session: SessionState): string {
  return session.bindingInfo.currentSource === "restored"
    ? "restored binding points to a thread that is not available on this machine"
    : "current thread is not available on this machine";
}

function summarizeReachabilityError(error: unknown): string {
  return error instanceof Error && error.message.trim().length > 0
    ? error.message.trim()
    : String(error);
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

function normalizeCommandText(command: string | null | undefined): string {
  return command?.replace(/\s+/g, " ").trim() ?? "";
}

function unwrapShellCommand(command: string): string {
  const singleQuotedMatch = command.match(/^(?:\/bin\/)?(?:bash|zsh|sh)\s+-lc\s+'([\s\S]*)'$/);
  if (singleQuotedMatch) {
    return singleQuotedMatch[1].replace(/'\\''/g, "'");
  }

  const doubleQuotedMatch = command.match(/^(?:\/bin\/)?(?:bash|zsh|sh)\s+-lc\s+"([\s\S]*)"$/);
  if (doubleQuotedMatch) {
    return doubleQuotedMatch[1].replace(/\\"/g, "\"");
  }

  return command;
}

function commandMatchesSafePrefix(command: string, prefix: string): boolean {
  return command === prefix || command.startsWith(`${prefix} `);
}

function isSafeReadOnlyCommand(command: string | null | undefined): boolean {
  const normalized = normalizeCommandText(command);
  if (!normalized) {
    return false;
  }

  const unwrapped = normalizeCommandText(unwrapShellCommand(normalized));
  if (
    ["&&", "||", ";", ">", "<", "$(", "`"].some((token) => unwrapped.includes(token))
  ) {
    return false;
  }

  if (/^(rm|mv|chmod|chown|sudo|curl|wget|scp|ssh)\b/.test(unwrapped)) {
    return false;
  }

  const safePrefixes = [
    "pwd",
    "date",
    "ls",
    "find",
    "rg",
    "cat",
    "head",
    "tail",
    "sed -n",
    "wc",
    "sort",
    "uniq",
    "cut",
    "grep",
    "git status",
    "git diff",
    "git show",
    "git branch --show-current",
    "npm test",
    "npm run test",
    "npm run typecheck",
    "node -v",
    "python --version",
    "python3 --version",
    "uname -a",
    "which codex"
  ];

  return unwrapped.split("|").every((segment) => {
    const normalizedSegment = normalizeCommandText(segment);
    return safePrefixes.some((prefix) => commandMatchesSafePrefix(normalizedSegment, prefix));
  });
}

function isPathWithinWorkspace(
  candidatePath: string | null | undefined,
  workspace: string | undefined
): boolean {
  if (!candidatePath || !workspace) {
    return false;
  }

  const resolvedCandidate = resolve(candidatePath);
  const resolvedWorkspace = resolve(workspace);
  return (
    resolvedCandidate === resolvedWorkspace ||
    resolvedCandidate.startsWith(`${resolvedWorkspace}${sep}`)
  );
}

function shouldAutoApproveCommandRequest(
  policy: CodexApprovalPolicy,
  params: CommandExecutionApprovalRequest
): boolean {
  if (policy === "never") {
    return true;
  }

  return policy === "on-request" && isSafeReadOnlyCommand(params.command);
}

function shouldAutoApproveFileChangeRequest(
  policy: CodexApprovalPolicy,
  _params: FileChangeApprovalRequest,
  _workspace: string | undefined
): boolean {
  return policy === "never";
}

function shouldAutoApprovePermissionsRequest(
  policy: CodexApprovalPolicy,
  params: PermissionsApprovalRequest,
  workspace: string | undefined
): boolean {
  if (policy === "never") {
    return true;
  }

  if (policy !== "on-request") {
    return false;
  }

  if (params.permissions.network?.enabled) {
    return false;
  }

  const readPaths = params.permissions.fileSystem?.read ?? [];
  const writePaths = params.permissions.fileSystem?.write ?? [];
  return (
    writePaths.length === 0 &&
    readPaths.every((path) => isPathWithinWorkspace(path, workspace)) &&
    writePaths.every((path) => isPathWithinWorkspace(path, workspace))
  );
}

function formatAttachmentLabel(kind: "file" | "image"): string {
  return kind === "image" ? "image" : "file";
}

function summarizePromptAttachments(attachments: SendPromptInput["attachments"]): string {
  const normalized = attachments ?? [];
  if (normalized.length === 0) {
    return "";
  }

  return normalized
    .map((attachment) => `[${formatAttachmentLabel(attachment.kind)}: ${attachment.name}]`)
    .join(" ");
}

function formatPromptHistoryText(input: SendPromptInput): string {
  const attachmentSummary = summarizePromptAttachments(input.attachments);
  const prompt = input.text.trim();
  if (prompt && attachmentSummary) {
    return `${prompt}\n${attachmentSummary}`;
  }

  return prompt || attachmentSummary;
}

function buildMockAssistantText(input: SendPromptInput): string {
  const attachmentSummary = summarizePromptAttachments(input.attachments);
  const attachmentSuffix = attachmentSummary ? ` Attachments: ${attachmentSummary}` : "";
  return `[mock] Codex integration is not wired yet. Message was: ${input.text}${attachmentSuffix}`;
}

function buildAppServerUserInput(
  input: SendPromptInput,
  attachments: MaterializedAttachment[]
): AppServerUserInput[] {
  const fileAttachments = attachments.filter((attachment) => attachment.kind === "file");
  const imageAttachments = attachments.filter((attachment) => attachment.kind === "image");
  const textParts: string[] = [];
  const prompt = input.text.trim();

  if (prompt) {
    textParts.push(prompt);
  }

  if (fileAttachments.length > 0) {
    textParts.push(
      [
        "Attached local files:",
        ...fileAttachments.map((attachment) => {
          const details: string[] = [];
          if (attachment.contentType) {
            details.push(attachment.contentType);
          }
          if (attachment.downloadError) {
            details.push(`download failed: ${attachment.downloadError}`);
          }
          const detailsSuffix = details.length > 0 ? ` (${details.join(", ")})` : "";
          return `- ${attachment.name}${detailsSuffix}: ${attachment.localPath ?? attachment.url}`;
        })
      ].join("\n")
    );
  }

  const userInput: AppServerUserInput[] = [];
  if (textParts.length > 0) {
    userInput.push({
      text: textParts.join("\n\n"),
      text_elements: [],
      type: "text"
    });
  }

  for (const attachment of imageAttachments) {
    if (attachment.localPath) {
      userInput.push({
        path: attachment.localPath,
        type: "localImage"
      });
      continue;
    }

    userInput.push({
      type: "image",
      url: attachment.url
    });
  }

  return userInput;
}

export class MockCodexAdapter implements CodexAdapter {
  private readonly projectPreferences: ProjectPreferenceMap = new Map();
  private readonly sessionBindingInfo = new Map<string, SessionBindingInfo>();
  private readonly sessionThreads = new Map<string, ThreadSummary>();
  private readonly threadPreferences: ThreadPreferenceMap = new Map();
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

  async getSessionBindingInfo(sessionId: string): Promise<SessionBindingInfo | null> {
    return this.sessionBindingInfo.get(sessionId) ?? null;
  }

  async getSessionThreadReachability(sessionId: string): Promise<SessionThreadReachability> {
    return this.sessionThreads.has(sessionId)
      ? {
          checkedAt: new Date().toISOString(),
          message: "ok",
          status: "ok"
        }
      : {
          checkedAt: new Date().toISOString(),
          message: "no active thread bound to this session",
          status: "none"
        };
  }

  async clearSessionThread(sessionId: string): Promise<void> {
    this.sessionBindingInfo.delete(sessionId);
    this.sessionThreads.delete(sessionId);
    this.threadHistoryBySession.delete(sessionId);
  }

  private listAllThreads(workspace: string): ThreadSummary[] {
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

    for (const preference of this.projectPreferences.values()) {
      if (preference.pinned && !projectMap.has(preference.workspace)) {
        projectMap.set(preference.workspace, {
          name: buildProjectName(preference.workspace),
          threadCount: 0,
          workspace: preference.workspace
        });
      }
    }

    return sortProjectsWithPreferences(Array.from(projectMap.values()), this.projectPreferences).slice(
      0,
      Math.max(limit, 1)
    );
  }

  async listThreads(workspace: string): Promise<ThreadSummary[]> {
    return visibleThreads(this.listAllThreads(workspace), this.threadPreferences);
  }

  async listHiddenThreads(workspace: string): Promise<ThreadSummary[]> {
    return hiddenThreads(this.listAllThreads(workspace), this.threadPreferences);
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
      this.sessionBindingInfo.set(input.sessionId, buildLiveSessionBindingInfo("started"));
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
    this.sessionBindingInfo.set(input.sessionId, buildLiveSessionBindingInfo("resumed"));
    return thread;
  }

  async renameThread(sessionId: string, title: string): Promise<ThreadSummary | null> {
    const thread = this.sessionThreads.get(sessionId);
    if (!thread) {
      return null;
    }

    const renamed = {
      ...thread,
      title
    };
    this.sessionThreads.set(sessionId, renamed);
    return renamed;
  }

  async setProjectPinned(workspace: string, pinned: boolean): Promise<ProjectSummary> {
    if (pinned) {
      this.projectPreferences.set(workspace, {
        pinned: true,
        workspace
      });
    } else {
      this.projectPreferences.delete(workspace);
    }

    return {
      name: buildProjectName(workspace),
      pinned: pinned || undefined,
      threadCount: this.listAllThreads(workspace).filter((thread) => thread.id !== "mock-thread").length,
      workspace
    };
  }

  async setThreadHidden(workspace: string, threadId: string, hidden: boolean): Promise<ThreadSummary | null> {
    const thread = this.listAllThreads(workspace).find((candidate) => candidate.id === threadId);
    if (!thread) {
      return null;
    }

    const key = threadPreferenceKey(workspace, threadId);
    const existing = this.threadPreferences.get(key) ?? { threadId, workspace };
    const updated = {
      ...existing,
      hidden,
      pinned: hidden ? false : existing.pinned
    };
    if (!updated.hidden && !updated.pinned) {
      this.threadPreferences.delete(key);
    } else {
      this.threadPreferences.set(key, updated);
    }

    return applyThreadPreference(thread, this.threadPreferences);
  }

  async setThreadPinned(workspace: string, threadId: string, pinned: boolean): Promise<ThreadSummary | null> {
    const thread = this.listAllThreads(workspace).find((candidate) => candidate.id === threadId);
    if (!thread) {
      return null;
    }

    const key = threadPreferenceKey(workspace, threadId);
    const existing = this.threadPreferences.get(key) ?? { threadId, workspace };
    const updated = {
      ...existing,
      hidden: pinned ? false : existing.hidden,
      pinned
    };
    if (!updated.hidden && !updated.pinned) {
      this.threadPreferences.delete(key);
    } else {
      this.threadPreferences.set(key, updated);
    }

    return applyThreadPreference(thread, this.threadPreferences);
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
      this.sessionBindingInfo.set(input.sessionId, buildLiveSessionBindingInfo("started"));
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
      finalText: buildMockAssistantText(input)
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
        text: formatPromptHistoryText(input)
      },
      {
        itemId: `mock-assistant-${Date.now()}`,
        role: "assistant",
        text: buildMockAssistantText(input)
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
  private readonly attachmentMaterializer: AttachmentMaterializer;
  private readonly client: AppServerClient;
  private readonly projectPreferences: ProjectPreferenceMap = new Map();
  private restoredSessionBindings:
    | {
        count: number;
        restoredAt?: string;
        restoredFrom: string;
      }
    | undefined;
  private readonly sessions = new Map<string, SessionState>();
  private readonly sessionIdByThreadId = new Map<string, string>();
  private readonly sessionBindingStore: SessionBindingStore;
  private readonly threadPreferences: ThreadPreferenceMap = new Map();
  private readonly threadPreferenceStore: ThreadPreferenceStore;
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
    this.attachmentMaterializer = config.attachmentMaterializer ?? new FileAttachmentMaterializer();
    this.threadPreferenceStore =
      config.threadPreferenceStore ??
      new FileThreadPreferenceStore(join(config.workspaceRoot, ".coderelay", "thread-preferences.json"));
    this.approvalPolicy = config.approvalPolicy;

    this.client.setNotificationHandler(async (notification) => {
      await this.handleNotification(notification);
    });
    this.client.setServerRequestHandler(async (request) => this.handleServerRequest(request));
    this.restoreThreadPreferences();
    this.restorePersistedSessions();
  }

  getApprovalPolicy(): CodexApprovalPolicy {
    return this.approvalPolicy;
  }

  async setApprovalPolicy(policy: CodexApprovalPolicy): Promise<void> {
    this.approvalPolicy = policy;
  }

  async getSessionBindingInfo(sessionId: string): Promise<SessionBindingInfo | null> {
    return this.sessions.get(sessionId)?.bindingInfo ?? null;
  }

  async getSessionThreadReachability(sessionId: string): Promise<SessionThreadReachability> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return {
        checkedAt: new Date().toISOString(),
        message: "no active thread bound to this session",
        status: "none"
      };
    }

    try {
      await this.client.request<AppServerThreadReadResponse>("thread/read", {
        includeTurns: true,
        threadId: session.thread.id
      });
      return {
        checkedAt: new Date().toISOString(),
        message: "ok",
        status: "ok"
      };
    } catch (error) {
      if (isMissingThreadError(error)) {
        return {
          checkedAt: new Date().toISOString(),
          message: summarizeMissingSessionThread(session),
          status: "missing"
        };
      }

      return {
        checkedAt: new Date().toISOString(),
        message: summarizeReachabilityError(error),
        status: "unavailable"
      };
    }
  }

  getRestoredSessionBindingSummary(): {
    count: number;
    restoredAt?: string;
    restoredFrom: string;
  } {
    return (
      this.restoredSessionBindings ?? {
        count: 0,
        restoredFrom: this.sessionBindingStore.describeSource()
      }
    );
  }

  async getHealthSnapshot(): Promise<{
    message: string;
    ok: boolean;
  }> {
    try {
      await this.client.request<AppServerThreadListResponse>("thread/list", {
        limit: 1,
        sortKey: "updated_at"
      });
      return {
        message: "reachable",
        ok: true
      };
    } catch (error) {
      return {
        message: error instanceof Error ? error.message : String(error),
        ok: false
      };
    }
  }

  private async listAllThreads(workspace: string): Promise<ThreadSummary[]> {
    const response = await this.client.request<AppServerThreadListResponse>("thread/list", {
      cwd: workspace
    });

    return response.data.map((thread) => mapThreadSummary(thread));
  }

  async listThreads(workspace: string): Promise<ThreadSummary[]> {
    return visibleThreads(await this.listAllThreads(workspace), this.threadPreferences);
  }

  async listHiddenThreads(workspace: string): Promise<ThreadSummary[]> {
    return hiddenThreads(await this.listAllThreads(workspace), this.threadPreferences);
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

    for (const preference of this.projectPreferences.values()) {
      if (preference.pinned && !projects.has(preference.workspace)) {
        projects.set(preference.workspace, {
          name: buildProjectName(preference.workspace),
          threadCount: 0,
          workspace: preference.workspace
        });
      }
    }

    return sortProjectsWithPreferences(Array.from(projects.values()), this.projectPreferences).slice(
      0,
      requestedLimit
    );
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

    let response: AppServerThreadReadResponse;
    try {
      response = await this.client.request<AppServerThreadReadResponse>("thread/read", {
        includeTurns: true,
        threadId: session.thread.id
      });
    } catch (error) {
      if (isMissingThreadError(error)) {
        throw new Error(describeMissingSessionThread(session));
      }

      throw error;
    }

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
      this.bindSessionToThread(
        input.sessionId,
        input.channel,
        boundSummary,
        buildLiveSessionBindingInfo("started")
      );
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
    this.bindSessionToThread(
      input.sessionId,
      input.channel,
      summary,
      buildLiveSessionBindingInfo("resumed")
    );
    return summary;
  }

  async renameThread(sessionId: string, title: string): Promise<ThreadSummary | null> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return null;
    }

    try {
      await this.client.request("thread/name/set", {
        name: title,
        threadId: session.thread.id
      });
    } catch (error) {
      if (isMissingThreadError(error)) {
        throw new Error(describeMissingSessionThread(session));
      }

      throw error;
    }

    session.thread = {
      ...session.thread,
      title
    };
    this.persistSessionBindings();
    return session.thread;
  }

  async setProjectPinned(workspace: string, pinned: boolean): Promise<ProjectSummary> {
    if (pinned) {
      this.projectPreferences.set(workspace, {
        pinned: true,
        workspace
      });
    } else {
      this.projectPreferences.delete(workspace);
    }

    this.persistThreadPreferences();
    return {
      name: buildProjectName(workspace),
      pinned: pinned || undefined,
      threadCount: 0,
      workspace
    };
  }

  async setThreadHidden(workspace: string, threadId: string, hidden: boolean): Promise<ThreadSummary | null> {
    const thread = (await this.listAllThreads(workspace)).find((candidate) => candidate.id === threadId);
    if (!thread) {
      return null;
    }

    this.updateThreadPreference(workspace, threadId, {
      hidden,
      pinned: hidden ? false : undefined
    });
    return applyThreadPreference(thread, this.threadPreferences);
  }

  async setThreadPinned(workspace: string, threadId: string, pinned: boolean): Promise<ThreadSummary | null> {
    const thread = (await this.listAllThreads(workspace)).find((candidate) => candidate.id === threadId);
    if (!thread) {
      return null;
    }

    this.updateThreadPreference(workspace, threadId, {
      hidden: pinned ? false : undefined,
      pinned
    });
    return applyThreadPreference(thread, this.threadPreferences);
  }

  async sendPrompt(input: SendPromptInput): Promise<void> {
    const session = await this.ensureSession(input);
    const materializedAttachments = await this.materializeAttachments(
      session.thread.workspace || this.config.workspaceRoot,
      input.sessionId,
      input.attachments ?? []
    );
    const userInput = buildAppServerUserInput(input, materializedAttachments);

    if (session.activeTurnId) {
      try {
        await this.client.request("turn/steer", {
          expectedTurnId: session.activeTurnId,
          input: userInput,
          threadId: session.thread.id
        });
        return;
      } catch (error) {
        session.activeTurnId = undefined;
        if (isMissingThreadError(error)) {
          throw new Error(describeMissingSessionThread(session));
        }

        throw error;
      }
    }

    let response: AppServerTurnStartResponse;
    try {
      response = await this.client.request<AppServerTurnStartResponse>("turn/start", {
        approvalPolicy: this.approvalPolicy,
        input: userInput,
        threadId: session.thread.id
      });
    } catch (error) {
      if (isMissingThreadError(error)) {
        throw new Error(describeMissingSessionThread(session));
      }

      throw error;
    }
    session.activeTurnId = response.turn.id;
  }

  async interruptTurn(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session?.activeTurnId) {
      return;
    }

    try {
      await this.client.request("turn/interrupt", {
        threadId: session.thread.id,
        turnId: session.activeTurnId
      });
    } catch (error) {
      if (isMissingThreadError(error)) {
        throw new Error(describeMissingSessionThread(session));
      }

      throw error;
    }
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

    return this.bindSessionToThread(
      input.sessionId,
      input.channel,
      mapThreadSummary(response.thread),
      buildLiveSessionBindingInfo("started")
    );
  }

  private findSessionByThreadId(threadId: string): SessionState | undefined {
    const sessionId = this.sessionIdByThreadId.get(threadId);
    return sessionId ? this.sessions.get(sessionId) : undefined;
  }

  private bindSessionToThread(
    sessionId: string,
    channel: ChannelKind,
    thread: ThreadSummary,
    bindingInfo: SessionBindingInfo,
    persist = true
  ): SessionState {
    const previous = this.sessions.get(sessionId);
    if (previous) {
      this.sessionIdByThreadId.delete(previous.thread.id);
    }

    const session: SessionState = {
      activeTurnId: undefined,
      bindingInfo,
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
        binding:
          session.bindingInfo.lastBoundAt || session.bindingInfo.lastBoundBy
            ? {
                updatedAt: session.bindingInfo.lastBoundAt,
                updatedBy: session.bindingInfo.lastBoundBy
              }
            : undefined,
        channel: session.channel,
        sessionId: session.sessionId,
        thread: session.thread
      }))
    );
  }

  private updateThreadPreference(
    workspace: string,
    threadId: string,
    changes: {
      hidden?: boolean;
      pinned?: boolean;
    }
  ): void {
    const key = threadPreferenceKey(workspace, threadId);
    const existing = this.threadPreferences.get(key) ?? { threadId, workspace };
    const updated = { ...existing };

    if (changes.hidden !== undefined) {
      updated.hidden = changes.hidden;
    }
    if (changes.pinned !== undefined) {
      updated.pinned = changes.pinned;
    }

    if (!updated.hidden && !updated.pinned) {
      this.threadPreferences.delete(key);
    } else {
      this.threadPreferences.set(key, updated);
    }

    this.persistThreadPreferences();
  }

  private persistThreadPreferences(): void {
    const threads = Array.from(this.threadPreferences.values())
      .filter((preference) => preference.hidden || preference.pinned)
      .sort((left, right) => {
        return (
          left.workspace.localeCompare(right.workspace) ||
          left.threadId.localeCompare(right.threadId)
        );
      });
    const projects = Array.from(this.projectPreferences.values())
      .filter((preference) => preference.pinned)
      .sort((left, right) => left.workspace.localeCompare(right.workspace));

    this.threadPreferenceStore.save({ projects, threads });
  }

  private restoreThreadPreferences(): void {
    const preferences = this.threadPreferenceStore.load();

    for (const threadPreference of preferences.threads) {
      if (!threadPreference.hidden && !threadPreference.pinned) {
        continue;
      }

      this.threadPreferences.set(
        threadPreferenceKey(threadPreference.workspace, threadPreference.threadId),
        threadPreference
      );
    }

    for (const projectPreference of preferences.projects) {
      if (!projectPreference.pinned) {
        continue;
      }

      this.projectPreferences.set(projectPreference.workspace, projectPreference);
    }
  }

  private restorePersistedSessions(): void {
    const persistedBindings = this.sessionBindingStore.load();
    if (persistedBindings.length === 0) {
      this.restoredSessionBindings = {
        count: 0,
        restoredFrom: this.sessionBindingStore.describeSource()
      };
      return;
    }

    const restoredAt = new Date().toISOString();
    const restoredFrom = this.sessionBindingStore.describeSource();
    for (const binding of persistedBindings) {
      this.bindSessionToThread(
        binding.sessionId,
        binding.channel,
        normalizeRestoredThreadSummary(binding.thread),
        buildRestoredSessionBindingInfo(binding, restoredAt, restoredFrom),
        false
      );
    }

    this.restoredSessionBindings = {
      count: persistedBindings.length,
      restoredAt,
      restoredFrom
    };
    this.persistSessionBindings();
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
        if (shouldAutoApproveCommandRequest(this.approvalPolicy, params)) {
          return {
            decision: "accept"
          };
        }
        const decision = await this.requestApproval(params.threadId, buildCommandApprovalSummary(params));
        return {
          decision: decision === "allow" ? "accept" : "decline"
        };
      }
      case "item/fileChange/requestApproval": {
        const params = request.params as FileChangeApprovalRequest;
        const workspace = this.findSessionByThreadId(params.threadId)?.thread.workspace;
        if (shouldAutoApproveFileChangeRequest(this.approvalPolicy, params, workspace)) {
          return {
            decision: "accept"
          };
        }
        const decision = await this.requestApproval(params.threadId, buildFileChangeApprovalSummary(params));
        return {
          decision: decision === "allow" ? "accept" : "decline"
        };
      }
      case "item/permissions/requestApproval": {
        const params = request.params as PermissionsApprovalRequest;
        const workspace = this.findSessionByThreadId(params.threadId)?.thread.workspace;
        if (shouldAutoApprovePermissionsRequest(this.approvalPolicy, params, workspace)) {
          return {
            permissions: normalizeGrantedPermissions(params.permissions),
            scope: "turn"
          };
        }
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

  private async materializeAttachments(
    workspace: string,
    sessionId: string,
    attachments: PromptAttachment[]
  ): Promise<MaterializedAttachment[]> {
    if (attachments.length === 0) {
      return [];
    }

    return Promise.all(
      attachments.map((attachment) => this.attachmentMaterializer.materialize(workspace, sessionId, attachment))
    );
  }
}
