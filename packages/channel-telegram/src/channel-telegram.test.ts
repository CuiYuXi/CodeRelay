import assert from "node:assert/strict";
import test from "node:test";

import { TypedEventBus } from "@coderelay/bridge-core";
import type { BridgeEvent } from "@coderelay/bridge-core";

import { TelegramChannelAdapter } from "./index.js";

class FakeTelegramApi {
  readonly answers: Array<{ callbackQueryId: string; text?: string }> = [];
  readonly editedReplyMarkups: Array<{ chatId: string; messageId: number; replyMarkup?: unknown }> = [];
  readonly editedTexts: Array<{ chatId: string; messageId: number; text: string }> = [];
  readonly sentMessages: Array<{ chatId: string; options?: unknown; text: string }> = [];

  async answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {
    this.answers.push({ callbackQueryId, text });
  }

  async editMessageReplyMarkup(chatId: string, messageId: number, replyMarkup?: unknown): Promise<void> {
    this.editedReplyMarkups.push({ chatId, messageId, replyMarkup });
  }

  async editMessageText(chatId: string, messageId: number, text: string): Promise<void> {
    this.editedTexts.push({ chatId, messageId, text });
  }

  async getUpdates(): Promise<[]> {
    return [];
  }

  async sendMessage(chatId: string, text: string, options?: unknown): Promise<{ message_id: number }> {
    this.sentMessages.push({ chatId, options, text });
    return { message_id: this.sentMessages.length };
  }
}

test("telegram adapter forwards inbound messages and control actions", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const api = new FakeTelegramApi();
  const handledMessages: Array<{ channel: string; sessionId: string; text: string }> = [];
  const interrupts: string[] = [];
  const approvals: Array<{ decision: string; requestId: string }> = [];

  const adapter = new TelegramChannelAdapter({
    allowedChatIds: ["1001"],
    api,
    enablePolling: false,
    eventBus: bus,
    runtime: {
      async handleIncomingMessage(input): Promise<void> {
        handledMessages.push(input);
      },
      async getCurrentThread(): Promise<null> {
        return null;
      },
      async getProgress() {
        return {
          pendingApprovalCount: 0,
          recentAgentOutput: "",
          waitingForApproval: false
        };
      },
      async interrupt(sessionId: string): Promise<void> {
        interrupts.push(sessionId);
      },
      async listThreads(): Promise<[]> {
        return [];
      },
      async respondApproval(requestId: string, decision): Promise<void> {
        approvals.push({ decision, requestId });
      },
      async resumeThread(): Promise<never> {
        throw new Error("not implemented");
      },
      async startThread(): Promise<never> {
        throw new Error("not implemented");
      }
    }
  });

  await adapter.start();
  await adapter.processUpdate({
    message: {
      chat: { id: 1001 },
      message_id: 10,
      text: "Ship it"
    },
    update_id: 1
  });
  await adapter.processUpdate({
    message: {
      chat: { id: 1001 },
      message_id: 11,
      text: "/interrupt"
    },
    update_id: 2
  });
  await adapter.processUpdate({
    callback_query: {
      data: "approval:allow:req-1",
      id: "cb-1",
      message: {
        chat: { id: 1001 },
        message_id: 12
      }
    },
    update_id: 3
  });

  assert.deepEqual(handledMessages, [
    {
      channel: "telegram",
      sessionId: "1001",
      text: "Ship it"
    }
  ]);
  assert.deepEqual(interrupts, ["1001"]);
  assert.deepEqual(approvals, [{ decision: "allow", requestId: "req-1" }]);
  assert.equal(api.answers[0]?.text, "Approved.");
  assert.deepEqual(api.editedReplyMarkups, [
    {
      chatId: "1001",
      messageId: 12,
      replyMarkup: null
    }
  ]);
});

test("telegram adapter sends approval prompts and final responses", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const api = new FakeTelegramApi();

  const adapter = new TelegramChannelAdapter({
    allowedChatIds: [],
    api,
    enablePolling: false,
    eventBus: bus,
    runtime: {
      async handleIncomingMessage(): Promise<void> {
        return;
      },
      async getCurrentThread(): Promise<null> {
        return null;
      },
      async getProgress() {
        return {
          pendingApprovalCount: 0,
          recentAgentOutput: "",
          waitingForApproval: false
        };
      },
      async interrupt(): Promise<void> {
        return;
      },
      async listThreads(): Promise<[]> {
        return [];
      },
      async respondApproval(): Promise<void> {
        return;
      },
      async resumeThread(): Promise<never> {
        throw new Error("not implemented");
      },
      async startThread(): Promise<never> {
        throw new Error("not implemented");
      }
    }
  });

  await adapter.start();
  await bus.publish({
    type: "approval.requested",
    request: {
      channel: "telegram",
      createdAt: new Date().toISOString(),
      id: "approval-1",
      sessionId: "1002",
      summary: "Approve npm install?"
    }
  });
  await bus.publish({
    type: "turn.started",
    sessionId: "1002"
  });
  await bus.publish({
    type: "message.agent.delta",
    channel: "telegram",
    sessionId: "1002",
    textDelta: "Hello"
  });
  await bus.publish({
    type: "message.agent.done",
    channel: "telegram",
    sessionId: "1002",
    finalText: "Hello from Codex"
  });

  assert.equal(api.sentMessages[0]?.chatId, "1002");
  assert.equal(api.sentMessages[0]?.text, "Approve npm install?");
  assert.equal(api.sentMessages[1]?.text, "Thinking...");
  assert.deepEqual(api.editedTexts, [
    {
      chatId: "1002",
      messageId: 2,
      text: "Hello from Codex"
    }
  ]);
});

test("telegram adapter supports thread management commands", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const api = new FakeTelegramApi();
  const resumedThreads: string[] = [];
  const startedThreads: string[] = [];

  const adapter = new TelegramChannelAdapter({
    allowedChatIds: [],
    api,
    enablePolling: false,
    eventBus: bus,
    runtime: {
      async getCurrentThread(sessionId: string) {
        if (sessionId === "1003") {
          return {
            id: "019d-current-thread",
            status: "idle" as const,
            title: "Current Thread",
            workspace: "/workspace"
          };
        }

        return null;
      },
      async getProgress() {
        return {
          pendingApprovalCount: 1,
          recentAgentOutput: "Working on it",
          waitingForApproval: true
        };
      },
      async handleIncomingMessage(): Promise<void> {
        return;
      },
      async interrupt(): Promise<void> {
        return;
      },
      async listThreads(): Promise<
        Array<{
          id: string;
          status: "idle";
          title: string;
          workspace: string;
        }>
      > {
        return [
          {
            id: "019d-current-thread",
            status: "idle",
            title: "Current Thread",
            workspace: "/workspace"
          },
          {
            id: "019d-old-thread-abcdef",
            status: "idle",
            title: "Older Thread",
            workspace: "/workspace"
          }
        ];
      },
      async respondApproval(): Promise<void> {
        return;
      },
      async resumeThread(_channel, _sessionId, threadId: string) {
        resumedThreads.push(threadId);
        return {
          id: threadId,
          status: "idle" as const,
          title: "Older Thread",
          workspace: "/workspace"
        };
      },
      async startThread(_channel, _sessionId, title?: string) {
        startedThreads.push(title ?? "");
        return {
          id: "019d-new-thread",
          status: "idle" as const,
          title: title ?? "Untitled Thread",
          workspace: "/workspace"
        };
      }
    }
  });

  await adapter.start();
  await adapter.processUpdate({
    message: {
      chat: { id: 1003 },
      message_id: 20,
      text: "/threads 2"
    },
    update_id: 1
  });
  await adapter.processUpdate({
    message: {
      chat: { id: 1003 },
      message_id: 21,
      text: "/new Planning Thread"
    },
    update_id: 2
  });
  await adapter.processUpdate({
    message: {
      chat: { id: 1003 },
      message_id: 22,
      text: "/resume 019d-old"
    },
    update_id: 3
  });

  assert.equal(api.sentMessages[0]?.text.includes("Recent threads (2/2):"), true);
  assert.equal(api.sentMessages[0]?.text.includes("current"), true);
  assert.deepEqual(startedThreads, ["Planning Thread"]);
  assert.equal(api.sentMessages[1]?.text.includes("Started new thread."), true);
  assert.deepEqual(resumedThreads, ["019d-old-thread-abcdef"]);
  assert.equal(api.sentMessages[2]?.text.includes("Resumed thread."), true);
});

test("telegram adapter supports progress command", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const api = new FakeTelegramApi();

  const adapter = new TelegramChannelAdapter({
    allowedChatIds: [],
    api,
    enablePolling: false,
    eventBus: bus,
    runtime: {
      async getCurrentThread() {
        return {
          id: "019d-progress-thread",
          status: "awaiting_approval" as const,
          title: "Progress Thread",
          workspace: "/workspace"
        };
      },
      async getProgress() {
        return {
          lastAgentOutputAt: "2026-04-10T08:00:00.000Z",
          pendingApprovalCount: 1,
          recentAgentOutput: "Waiting for your approval.",
          waitingForApproval: true
        };
      },
      async handleIncomingMessage(): Promise<void> {
        return;
      },
      async interrupt(): Promise<void> {
        return;
      },
      async listThreads(): Promise<[]> {
        return [];
      },
      async respondApproval(): Promise<void> {
        return;
      },
      async resumeThread(): Promise<never> {
        throw new Error("not implemented");
      },
      async startThread(): Promise<never> {
        throw new Error("not implemented");
      }
    }
  });

  await adapter.start();
  await adapter.processUpdate({
    message: {
      chat: { id: 1005 },
      message_id: 40,
      text: "/progress"
    },
    update_id: 1
  });

  assert.equal(api.sentMessages[0]?.text.includes("Progress:"), true);
  assert.equal(api.sentMessages[0]?.text.includes("Thread status: awaiting_approval"), true);
  assert.equal(api.sentMessages[0]?.text.includes("Waiting for approval: yes"), true);
  assert.equal(api.sentMessages[0]?.text.includes("Recent agent output: Waiting for your approval."), true);
});

test("telegram adapter blocks thread switching while current thread is active", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const api = new FakeTelegramApi();

  const adapter = new TelegramChannelAdapter({
    allowedChatIds: [],
    api,
    enablePolling: false,
    eventBus: bus,
    runtime: {
      async getCurrentThread() {
        return {
          id: "019d-running-thread",
          status: "running" as const,
          title: "Busy Thread",
          workspace: "/workspace"
        };
      },
      async getProgress() {
        return {
          pendingApprovalCount: 0,
          recentAgentOutput: "",
          waitingForApproval: false
        };
      },
      async handleIncomingMessage(): Promise<void> {
        return;
      },
      async interrupt(): Promise<void> {
        return;
      },
      async listThreads(): Promise<[]> {
        return [];
      },
      async respondApproval(): Promise<void> {
        return;
      },
      async resumeThread(): Promise<never> {
        throw new Error("should not be called");
      },
      async startThread(): Promise<never> {
        throw new Error("should not be called");
      }
    }
  });

  await adapter.start();
  await adapter.processUpdate({
    message: {
      chat: { id: 1004 },
      message_id: 30,
      text: "/new"
    },
    update_id: 1
  });

  assert.equal(
    api.sentMessages[0]?.text,
    "The current thread is still active. Use /interrupt first before switching threads."
  );
});
