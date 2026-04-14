import assert from "node:assert/strict";
import test from "node:test";

import { TypedEventBus } from "@coderelay/bridge-core";
import type { BridgeEvent } from "@coderelay/bridge-core";

import { CodexAppServerAdapter } from "./index.js";

class FakeAppServerClient {
  private notificationHandler: (notification: { method: string; params?: unknown }) => Promise<void> =
    async () => {};
  private requestHandler: (request: {
    id: number;
    method: string;
    params?: unknown;
  }) => Promise<unknown> = async () => ({ ok: true });
  readonly requests: Array<{ method: string; params: unknown }> = [];
  private readonly responses = new Map<string, unknown[]>();

  queueResponse(method: string, response: unknown): void {
    const existing = this.responses.get(method) ?? [];
    existing.push(response);
    this.responses.set(method, existing);
  }

  async emitNotification(method: string, params: unknown): Promise<void> {
    await this.notificationHandler({ method, params });
  }

  async emitServerRequest(method: string, params: unknown): Promise<unknown> {
    return this.requestHandler({ id: 1, method, params });
  }

  async request<TResult>(method: string, params: unknown): Promise<TResult> {
    this.requests.push({ method, params });
    const queued = this.responses.get(method) ?? [];
    if (queued.length === 0) {
      throw new Error(`No queued response for ${method}`);
    }

    const next = queued.shift();
    this.responses.set(method, queued);
    if (next instanceof Error) {
      throw next;
    }

    return next as TResult;
  }

  setNotificationHandler(handler: (notification: { method: string; params?: unknown }) => Promise<void>): void {
    this.notificationHandler = handler;
  }

  setServerRequestHandler(
    handler: (request: { id: number; method: string; params?: unknown }) => Promise<unknown>
  ): void {
    this.requestHandler = handler;
  }

  async start(): Promise<void> {
    return;
  }
}

class MemorySessionBindingStore {
  bindings: Array<{
    binding?: {
      updatedAt?: string;
      updatedBy?: "started" | "resumed";
    };
    channel: "discord" | "feishu" | "telegram" | "web";
    sessionId: string;
    thread: {
      id: string;
      status: "idle" | "running" | "awaiting_approval" | "completed" | "failed";
      title: string;
      workspace: string;
    };
  }> = [];

  describeSource() {
    return ".coderelay/session-bindings.json";
  }

  load() {
    return this.bindings;
  }

  save(bindings: typeof this.bindings): void {
    this.bindings = bindings.map((binding) => ({
      ...binding,
      binding: binding.binding ? { ...binding.binding } : undefined,
      thread: {
        ...binding.thread
      }
    }));
  }
}

class MemoryThreadPreferenceStore {
  preferences: {
    projects: Array<{
      pinned?: boolean;
      workspace: string;
    }>;
    threads: Array<{
      hidden?: boolean;
      pinned?: boolean;
      threadId: string;
      workspace: string;
    }>;
  } = {
    projects: [],
    threads: []
  };

  load() {
    return this.preferences;
  }

  save(preferences: typeof this.preferences): void {
    this.preferences = {
      projects: preferences.projects.map((project) => ({ ...project })),
      threads: preferences.threads.map((thread) => ({ ...thread }))
    };
  }
}

class MemoryAttachmentMaterializer {
  async materialize(_workspace: string, _sessionId: string, attachment: {
    contentType?: string;
    kind: "file" | "image";
    name: string;
    url: string;
  }) {
    return {
      ...attachment,
      localPath: `/workspace/.coderelay/inbox/${attachment.name}`
    };
  }
}

test("codex app-server adapter maps notifications to bridge events", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const events: BridgeEvent[] = [];
  const store = new MemorySessionBindingStore();
  bus.subscribe((event) => {
    events.push(event);
  });

  const client = new FakeAppServerClient();
  client.queueResponse("thread/start", {
    thread: {
      cwd: "/workspace",
      id: "thread-1",
      name: "Test Thread",
      preview: "",
      status: { type: "idle" }
    }
  });
  client.queueResponse("turn/start", {
    turn: {
      error: null,
      id: "turn-1",
      status: "inProgress"
    }
  });

  const adapter = new CodexAppServerAdapter({
    approvalPolicy: "untrusted",
    client,
    clientName: "CodeRelay",
    eventBus: bus,
    sessionBindingStore: store,
    workspaceRoot: "/workspace"
  });

  await adapter.sendPrompt({
    channel: "telegram",
    sessionId: "chat-1",
    text: "Hello from Telegram"
  });

  assert.deepEqual(
    client.requests.map((request) => request.method),
    ["thread/start", "turn/start"]
  );

  await client.emitNotification("turn/started", {
    threadId: "thread-1",
    turn: { id: "turn-1" }
  });
  await client.emitNotification("item/agentMessage/delta", {
    delta: "Hi",
    threadId: "thread-1",
    turnId: "turn-1"
  });
  await client.emitNotification("item/completed", {
    item: {
      text: "Hi there",
      type: "agentMessage"
    },
    threadId: "thread-1",
    turnId: "turn-1"
  });
  await client.emitNotification("turn/completed", {
    threadId: "thread-1",
    turn: {
      error: null,
      id: "turn-1",
      status: "completed"
    }
  });

  assert.deepEqual(events, [
    { type: "turn.started", sessionId: "chat-1" },
    {
      type: "message.agent.delta",
      channel: "telegram",
      sessionId: "chat-1",
      textDelta: "Hi"
    },
    {
      type: "message.agent.done",
      channel: "telegram",
      sessionId: "chat-1",
      finalText: "Hi there"
    },
    { type: "turn.completed", sessionId: "chat-1" }
  ]);
});

test("codex app-server adapter forwards Discord attachments into app-server input", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const client = new FakeAppServerClient();
  const store = new MemorySessionBindingStore();
  client.queueResponse("thread/start", {
    thread: {
      cwd: "/workspace",
      id: "thread-attachments",
      name: "Attachment Thread",
      preview: "",
      status: { type: "idle" }
    }
  });
  client.queueResponse("turn/start", {
    turn: {
      error: null,
      id: "turn-attachments",
      status: "inProgress"
    }
  });

  const adapter = new CodexAppServerAdapter({
    attachmentMaterializer: new MemoryAttachmentMaterializer(),
    approvalPolicy: "on-request",
    client,
    clientName: "CodeRelay",
    eventBus: bus,
    sessionBindingStore: store,
    workspaceRoot: "/workspace"
  });

  await adapter.sendPrompt({
    attachments: [
      {
        contentType: "image/png",
        kind: "image",
        name: "screen.png",
        url: "https://cdn.example/screen.png"
      },
      {
        contentType: "text/plain",
        kind: "file",
        name: "error.log",
        url: "https://cdn.example/error.log"
      }
    ],
    channel: "discord",
    sessionId: "chat-attachments",
    text: "Please inspect these files."
  });

  assert.deepEqual(client.requests.at(-1), {
    method: "turn/start",
    params: {
      approvalPolicy: "on-request",
      input: [
        {
          text: "Please inspect these files.\n\nAttached local files:\n- error.log (text/plain): /workspace/.coderelay/inbox/error.log",
          text_elements: [],
          type: "text"
        },
        {
          path: "/workspace/.coderelay/inbox/screen.png",
          type: "localImage"
        }
      ],
      threadId: "thread-attachments"
    }
  });
});

test("codex app-server adapter converts approvals into bridge approval flow", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const client = new FakeAppServerClient();
  const store = new MemorySessionBindingStore();
  client.queueResponse("thread/start", {
    thread: {
      cwd: "/workspace",
      id: "thread-2",
      name: null,
      preview: "",
      status: { type: "idle" }
    }
  });
  client.queueResponse("turn/start", {
    turn: {
      error: null,
      id: "turn-2",
      status: "inProgress"
    }
  });

  const approvals: Array<{ channel: string; sessionId: string; summary: string }> = [];
  const adapter = new CodexAppServerAdapter({
    approvalPolicy: "untrusted",
    client,
    clientName: "CodeRelay",
    eventBus: bus,
    requestApproval: async (channel, sessionId, summary) => {
      approvals.push({ channel, sessionId, summary });
      return "allow";
    },
    sessionBindingStore: store,
    workspaceRoot: "/workspace"
  });

  await adapter.sendPrompt({
    channel: "telegram",
    sessionId: "chat-2",
    text: "Run tests"
  });

  const response = await client.emitServerRequest("item/commandExecution/requestApproval", {
    command: "npm test",
    cwd: "/workspace",
    reason: "needs shell access",
    threadId: "thread-2"
  });

  assert.deepEqual(approvals, [
    {
      channel: "telegram",
      sessionId: "chat-2",
      summary: "Codex requested command approval.\nCommand: npm test\nCwd: /workspace\nReason: needs shell access"
    }
  ]);
  assert.deepEqual(response, { decision: "accept" });
});

test("codex app-server adapter auto-approves safe read-only commands in on-request mode", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const client = new FakeAppServerClient();
  const store = new MemorySessionBindingStore();
  client.queueResponse("thread/start", {
    thread: {
      cwd: "/workspace",
      id: "thread-safe-command",
      name: null,
      preview: "",
      status: { type: "idle" }
    }
  });
  client.queueResponse("turn/start", {
    turn: {
      error: null,
      id: "turn-safe-command",
      status: "inProgress"
    }
  });

  const approvals: Array<{ channel: string; sessionId: string; summary: string }> = [];
  const adapter = new CodexAppServerAdapter({
    approvalPolicy: "on-request",
    client,
    clientName: "CodeRelay",
    eventBus: bus,
    requestApproval: async (channel, sessionId, summary) => {
      approvals.push({ channel, sessionId, summary });
      return "deny";
    },
    sessionBindingStore: store,
    workspaceRoot: "/workspace"
  });

  await adapter.sendPrompt({
    channel: "discord",
    sessionId: "chat-safe-command",
    text: "Search for TODOs"
  });

  const response = await client.emitServerRequest("item/commandExecution/requestApproval", {
    command: "rg -n TODO packages",
    cwd: "/workspace",
    reason: "needs shell access",
    threadId: "thread-safe-command"
  });

  assert.deepEqual(response, { decision: "accept" });
  assert.deepEqual(approvals, []);
});

test("codex app-server adapter auto-approves local read permissions in on-request mode", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const client = new FakeAppServerClient();
  const store = new MemorySessionBindingStore();
  client.queueResponse("thread/start", {
    thread: {
      cwd: "/workspace",
      id: "thread-safe-perms",
      name: null,
      preview: "",
      status: { type: "idle" }
    }
  });
  client.queueResponse("turn/start", {
    turn: {
      error: null,
      id: "turn-safe-perms",
      status: "inProgress"
    }
  });

  const approvals: Array<{ channel: string; sessionId: string; summary: string }> = [];
  const adapter = new CodexAppServerAdapter({
    approvalPolicy: "on-request",
    client,
    clientName: "CodeRelay",
    eventBus: bus,
    requestApproval: async (channel, sessionId, summary) => {
      approvals.push({ channel, sessionId, summary });
      return "deny";
    },
    sessionBindingStore: store,
    workspaceRoot: "/workspace"
  });

  await adapter.sendPrompt({
    channel: "discord",
    sessionId: "chat-safe-perms",
    text: "Inspect logs"
  });

  const response = await client.emitServerRequest("item/permissions/requestApproval", {
    permissions: {
      fileSystem: {
        read: ["/workspace/logs", "/workspace/src"],
        write: []
      },
      network: {
        enabled: false
      }
    },
    reason: "needs local reads",
    threadId: "thread-safe-perms"
  });

  assert.deepEqual(response, {
    permissions: {
      fileSystem: {
        read: ["/workspace/logs", "/workspace/src"],
        write: []
      },
      network: {
        enabled: false
      }
    },
    scope: "turn"
  });
  assert.deepEqual(approvals, []);
});

test("codex app-server adapter binds resumed threads to the session", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const client = new FakeAppServerClient();
  const store = new MemorySessionBindingStore();
  client.queueResponse("thread/resume", {
    thread: {
      cwd: "/workspace",
      id: "thread-3",
      name: "Resumed Thread",
      preview: "",
      status: { type: "idle" }
    }
  });

  const adapter = new CodexAppServerAdapter({
    approvalPolicy: "untrusted",
    client,
    clientName: "CodeRelay",
    eventBus: bus,
    sessionBindingStore: store,
    workspaceRoot: "/workspace"
  });

  const thread = await adapter.resumeThread({
    channel: "telegram",
    sessionId: "chat-3",
    threadId: "thread-3",
    workspace: "/workspace"
  });

  assert.equal(thread.title, "Resumed Thread");
  assert.deepEqual(await adapter.getSessionThread("chat-3"), thread);
  assert.deepEqual(await adapter.getSessionBindingInfo("chat-3"), {
    currentSource: "resumed",
    lastBoundAt: store.bindings[0]?.binding?.updatedAt,
    lastBoundBy: "resumed"
  });
});

test("codex app-server adapter renames the bound thread", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const client = new FakeAppServerClient();
  const store = new MemorySessionBindingStore();
  client.queueResponse("thread/resume", {
    thread: {
      cwd: "/workspace",
      id: "thread-rename",
      name: "Original Thread",
      preview: "",
      status: { type: "idle" }
    }
  });
  client.queueResponse("thread/name/set", { ok: true });

  const adapter = new CodexAppServerAdapter({
    approvalPolicy: "untrusted",
    client,
    clientName: "CodeRelay",
    eventBus: bus,
    sessionBindingStore: store,
    workspaceRoot: "/workspace"
  });

  await adapter.resumeThread({
    channel: "discord",
    sessionId: "chat-rename",
    threadId: "thread-rename",
    workspace: "/workspace"
  });

  const renamed = await adapter.renameThread("chat-rename", "Renamed Thread");
  assert.equal(renamed?.title, "Renamed Thread");
  assert.deepEqual(client.requests.at(-1), {
    method: "thread/name/set",
    params: {
      name: "Renamed Thread",
      threadId: "thread-rename"
    }
  });
  assert.equal(store.bindings[0]?.thread.title, "Renamed Thread");
});

test("codex app-server adapter persists local thread and project preferences", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const client = new FakeAppServerClient();
  const sessionStore = new MemorySessionBindingStore();
  const preferenceStore = new MemoryThreadPreferenceStore();
  const listResponse = {
    data: [
      {
        cwd: "/workspace",
        id: "thread-a",
        name: "Alpha",
        preview: "",
        status: { type: "idle" }
      },
      {
        cwd: "/workspace",
        id: "thread-b",
        name: "Beta",
        preview: "",
        status: { type: "idle" }
      }
    ],
    nextCursor: null
  };

  for (let index = 0; index < 6; index += 1) {
    client.queueResponse("thread/list", listResponse);
  }

  const adapter = new CodexAppServerAdapter({
    approvalPolicy: "untrusted",
    client,
    clientName: "CodeRelay",
    eventBus: bus,
    sessionBindingStore: sessionStore,
    threadPreferenceStore: preferenceStore,
    workspaceRoot: "/workspace"
  });

  const pinnedThread = await adapter.setThreadPinned("/workspace", "thread-b", true);
  assert.equal(pinnedThread?.pinned, true);
  assert.deepEqual((await adapter.listThreads("/workspace")).map((thread) => thread.id), [
    "thread-b",
    "thread-a"
  ]);

  const hiddenThread = await adapter.setThreadHidden("/workspace", "thread-b", true);
  assert.equal(hiddenThread?.hidden, true);
  assert.deepEqual((await adapter.listThreads("/workspace")).map((thread) => thread.id), ["thread-a"]);
  assert.deepEqual((await adapter.listHiddenThreads("/workspace")).map((thread) => thread.id), [
    "thread-b"
  ]);

  await adapter.setProjectPinned("/workspace", true);
  assert.deepEqual(preferenceStore.preferences, {
    projects: [
      {
        pinned: true,
        workspace: "/workspace"
      }
    ],
    threads: [
      {
        hidden: true,
        pinned: false,
        threadId: "thread-b",
        workspace: "/workspace"
      }
    ]
  });

  const projects = await adapter.listProjects(5);
  assert.equal(projects[0]?.workspace, "/workspace");
  assert.equal(projects[0]?.pinned, true);
});

test("codex app-server adapter reads recent thread history", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const client = new FakeAppServerClient();
  const store = new MemorySessionBindingStore();
  client.queueResponse("thread/resume", {
    thread: {
      cwd: "/workspace",
      id: "thread-4",
      name: "History Thread",
      preview: "",
      status: { type: "idle" }
    }
  });
  client.queueResponse("thread/read", {
    thread: {
      turns: [
        {
          id: "turn-1",
          items: [
            {
              content: [
                {
                  text: "Summarize the repo",
                  type: "text"
                }
              ],
              id: "user-1",
              type: "userMessage"
            },
            {
              id: "agent-commentary",
              phase: "commentary",
              text: "Let me inspect the files first.",
              type: "agentMessage"
            },
            {
              id: "agent-final",
              phase: "final_answer",
              text: "CodeRelay connects Codex to IM channels.",
              type: "agentMessage"
            }
          ],
          status: "completed"
        }
      ]
    }
  });

  const adapter = new CodexAppServerAdapter({
    approvalPolicy: "untrusted",
    client,
    clientName: "CodeRelay",
    eventBus: bus,
    sessionBindingStore: store,
    workspaceRoot: "/workspace"
  });

  await adapter.resumeThread({
    channel: "discord",
    sessionId: "chat-4",
    threadId: "thread-4",
    workspace: "/workspace"
  });

  const history = await adapter.readThreadHistory("chat-4", 10);
  assert.deepEqual(history, [
    {
      itemId: "user-1",
      role: "user",
      text: "Summarize the repo"
    },
    {
      itemId: "agent-final",
      role: "assistant",
      text: "CodeRelay connects Codex to IM channels."
    }
  ]);
});

test("codex app-server adapter restores persisted session bindings on startup", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const store = new MemorySessionBindingStore();
  const firstClient = new FakeAppServerClient();
  firstClient.queueResponse("thread/resume", {
    thread: {
      cwd: "/workspace",
      id: "thread-5",
      name: "Persisted Thread",
      preview: "",
      status: { type: "idle" }
    }
  });

  const firstAdapter = new CodexAppServerAdapter({
    approvalPolicy: "untrusted",
    client: firstClient,
    clientName: "CodeRelay",
    eventBus: bus,
    sessionBindingStore: store,
    workspaceRoot: "/workspace"
  });

  await firstAdapter.resumeThread({
    channel: "discord",
    sessionId: "chat-5",
    threadId: "thread-5",
    workspace: "/workspace"
  });

  const secondAdapter = new CodexAppServerAdapter({
    approvalPolicy: "untrusted",
    client: new FakeAppServerClient(),
    clientName: "CodeRelay",
    eventBus: bus,
    sessionBindingStore: store,
    workspaceRoot: "/workspace"
  });

  assert.deepEqual(await secondAdapter.getSessionThread("chat-5"), {
    id: "thread-5",
    status: "idle",
    title: "Persisted Thread",
    workspace: "/workspace"
  });
  assert.equal(secondAdapter.getRestoredSessionBindingSummary().count, 1);
  assert.equal(
    secondAdapter.getRestoredSessionBindingSummary().restoredFrom,
    ".coderelay/session-bindings.json"
  );
  const bindingInfo = await secondAdapter.getSessionBindingInfo("chat-5");
  assert.equal(bindingInfo?.currentSource, "restored");
  assert.equal(bindingInfo?.lastBoundBy, "resumed");
  assert.equal(bindingInfo?.lastRestoredFrom, ".coderelay/session-bindings.json");
  assert.equal(typeof bindingInfo?.lastRestoredAt, "string");
});

test("codex app-server adapter reports thread reachability for restored bindings", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const store = new MemorySessionBindingStore();
  const client = new FakeAppServerClient();
  store.bindings = [
    {
      binding: {
        updatedAt: "2026-04-14T12:00:00.000Z",
        updatedBy: "resumed"
      },
      channel: "discord",
      sessionId: "chat-reachability",
      thread: {
        id: "thread-reachability",
        status: "idle",
        title: "Reachability Thread",
        workspace: "/workspace"
      }
    }
  ];

  client.queueResponse("thread/read", new Error("thread not found: thread-reachability"));

  const adapter = new CodexAppServerAdapter({
    approvalPolicy: "untrusted",
    client,
    clientName: "CodeRelay",
    eventBus: bus,
    sessionBindingStore: store,
    workspaceRoot: "/workspace"
  });

  const reachability = await adapter.getSessionThreadReachability("chat-reachability");
  assert.equal(reachability.status, "missing");
  assert.equal(
    reachability.message,
    "restored binding points to a thread that is not available on this machine"
  );
  assert.equal(typeof reachability.checkedAt, "string");
});

test("codex app-server adapter normalizes persisted active thread status on startup", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const store = new MemorySessionBindingStore();
  store.bindings = [
    {
      channel: "discord",
      sessionId: "chat-restore-running",
      thread: {
        id: "thread-running",
        status: "running",
        title: "Running Thread",
        workspace: "/workspace"
      }
    }
  ];

  const adapter = new CodexAppServerAdapter({
    approvalPolicy: "untrusted",
    client: new FakeAppServerClient(),
    clientName: "CodeRelay",
    eventBus: bus,
    sessionBindingStore: store,
    workspaceRoot: "/workspace"
  });

  assert.deepEqual(await adapter.getSessionThread("chat-restore-running"), {
    id: "thread-running",
    status: "idle",
    title: "Running Thread",
    workspace: "/workspace"
  });
  assert.equal(store.bindings[0]?.thread.status, "idle");
});

test("codex app-server adapter surfaces a clear error for missing restored threads", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const client = new FakeAppServerClient();
  const store = new MemorySessionBindingStore();
  store.bindings = [
    {
      binding: {
        updatedAt: "2026-04-14T12:00:00.000Z",
        updatedBy: "resumed"
      },
      channel: "discord",
      sessionId: "chat-missing-thread",
      thread: {
        id: "thread-missing",
        status: "idle",
        title: "Recovered Thread",
        workspace: "/workspace"
      }
    }
  ];

  client.queueResponse("turn/start", new Error("thread not found: thread-missing"));

  const adapter = new CodexAppServerAdapter({
    approvalPolicy: "on-request",
    client,
    clientName: "CodeRelay",
    eventBus: bus,
    sessionBindingStore: store,
    workspaceRoot: "/workspace"
  });

  await assert.rejects(
    adapter.sendPrompt({
      channel: "discord",
      sessionId: "chat-missing-thread",
      text: "Hello after restart"
    }),
    /restored session binding points to a Codex thread that is not available on this machine: thread-missing/i
  );

  assert.deepEqual(client.requests.map((request) => request.method), ["turn/start"]);
  assert.deepEqual(await adapter.getSessionThread("chat-missing-thread"), {
    id: "thread-missing",
    status: "idle",
    title: "Recovered Thread",
    workspace: "/workspace"
  });
  const bindingInfo = await adapter.getSessionBindingInfo("chat-missing-thread");
  assert.deepEqual(bindingInfo, {
    currentSource: "restored",
    lastBoundAt: store.bindings[0]?.binding?.updatedAt,
    lastBoundBy: "resumed",
    lastRestoredAt: bindingInfo?.lastRestoredAt,
    lastRestoredFrom: ".coderelay/session-bindings.json"
  });
});

test("codex app-server adapter uses the updated approval policy for future turns", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const client = new FakeAppServerClient();
  const store = new MemorySessionBindingStore();
  client.queueResponse("thread/start", {
    thread: {
      cwd: "/workspace",
      id: "thread-6",
      name: "Policy Thread",
      preview: "",
      status: { type: "idle" }
    }
  });
  client.queueResponse("turn/start", {
    turn: {
      error: null,
      id: "turn-6",
      status: "inProgress"
    }
  });

  const adapter = new CodexAppServerAdapter({
    approvalPolicy: "untrusted",
    client,
    clientName: "CodeRelay",
    eventBus: bus,
    sessionBindingStore: store,
    workspaceRoot: "/workspace"
  });

  assert.equal(adapter.getApprovalPolicy(), "untrusted");
  await adapter.setApprovalPolicy("on-request");
  assert.equal(adapter.getApprovalPolicy(), "on-request");

  await adapter.sendPrompt({
    channel: "discord",
    sessionId: "chat-6",
    text: "hello"
  });

  assert.deepEqual(client.requests[0], {
    method: "thread/start",
    params: {
      approvalPolicy: "on-request",
      cwd: "/workspace",
      experimentalRawEvents: false,
      persistExtendedHistory: false
    }
  });
  assert.deepEqual(client.requests[1], {
    method: "turn/start",
    params: {
      approvalPolicy: "on-request",
      input: [
        {
          text: "hello",
          text_elements: [],
          type: "text"
        }
      ],
      threadId: "thread-6"
    }
  });
});
