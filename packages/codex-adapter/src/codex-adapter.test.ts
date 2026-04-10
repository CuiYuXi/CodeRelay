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

    const next = queued.shift() as TResult;
    this.responses.set(method, queued);
    return next;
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
    channel: "discord" | "feishu" | "telegram" | "web";
    sessionId: string;
    thread: {
      id: string;
      status: "idle" | "running" | "awaiting_approval" | "completed" | "failed";
      title: string;
      workspace: string;
    };
  }> = [];

  load() {
    return this.bindings;
  }

  save(bindings: typeof this.bindings): void {
    this.bindings = bindings.map((binding) => ({
      ...binding,
      thread: {
        ...binding.thread
      }
    }));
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
