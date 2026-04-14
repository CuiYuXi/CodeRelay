import assert from "node:assert/strict";
import test from "node:test";

import {
  ApprovalBroker,
  BridgeRuntime,
  SessionRegistry,
  TypedEventBus,
  type SessionProgressStore
} from "./index.js";
import type { BridgeEvent } from "./index.js";

class MemorySessionProgressStore implements SessionProgressStore {
  entries: Array<{
    progress: {
      lastAgentOutputAt?: string;
      lastEventAt?: string;
      lastEventType?: BridgeEvent["type"];
      lastUserMessage?: string;
      lastUserMessageAt?: string;
      recentAgentOutput: string;
    };
    sessionId: string;
  }> = [];

  load() {
    return this.entries;
  }

  save(progressEntries: typeof this.entries): void {
    this.entries = progressEntries.map((entry) => ({
      progress: {
        ...entry.progress
      },
      sessionId: entry.sessionId
    }));
  }
}

test("approval broker publishes requested and resolved events", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const events: BridgeEvent[] = [];
  bus.subscribe((event) => {
    events.push(event);
  });

  const broker = new ApprovalBroker(bus);
  const decisionPromise = broker.request("telegram", "chat-1", "Run npm install");

  const requestEvent = events.find((event) => event.type === "approval.requested");
  assert.ok(requestEvent);
  assert.equal(requestEvent.request.sessionId, "chat-1");

  await broker.resolve(requestEvent.request.id, "allow");

  assert.equal(await decisionPromise, "allow");
  assert.equal(events.some((event) => event.type === "approval.resolved"), true);
});

test("bridge runtime forwards approval responses to the broker", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const broker = new ApprovalBroker(bus);
  const events: BridgeEvent[] = [];
  bus.subscribe((event) => {
    events.push(event);
  });
  const runtime = new BridgeRuntime({
    approvalBroker: broker,
    codexAdapter: {
      async getSessionThread(): Promise<null> {
        return null;
      },
      async getSessionBindingInfo(): Promise<null> {
        return null;
      },
      async getSessionThreadReachability() {
        return { message: "no active thread bound to this session", status: "none" as const };
      },
      getApprovalPolicy() {
        return "untrusted";
      },
      async interruptTurn(): Promise<void> {
        return;
      },
      async clearSessionThread(): Promise<void> {
        return;
      },
      async listProjects(): Promise<[]> {
        return [];
      },
      async listThreads(): Promise<[]> {
        return [];
      },
      async listHiddenThreads(): Promise<[]> {
        return [];
      },
      async readThreadHistory(): Promise<[]> {
        return [];
      },
      async renameThread(): Promise<null> {
        return null;
      },
      async resumeThread(): Promise<never> {
        throw new Error("not implemented");
      },
      async setProjectPinned(workspace: string, pinned: boolean) {
        return { name: workspace, pinned, threadCount: 0, workspace };
      },
      async setApprovalPolicy(): Promise<void> {
        return;
      },
      async setThreadHidden(): Promise<null> {
        return null;
      },
      async setThreadPinned(): Promise<null> {
        return null;
      },
      async sendPrompt(): Promise<void> {
        return;
      },
      async startThread(): Promise<never> {
        throw new Error("not implemented");
      }
    },
    defaultWorkspace: "/tmp",
    eventBus: bus,
    sessionRegistry: new SessionRegistry()
  });

  const decisionPromise = runtime.requestApproval("telegram", "chat-2", "Approve test action");
  const requestEvent = events.find((event): event is Extract<BridgeEvent, { type: "approval.requested" }> => {
    return event.type === "approval.requested";
  });

  assert.ok(requestEvent);
  assert.deepEqual(runtime.listApprovals("chat-2"), [requestEvent.request]);
  await runtime.respondApproval(requestEvent.request.id, "deny");
  assert.equal(await decisionPromise, "deny");
  assert.deepEqual(runtime.listApprovals("chat-2"), []);
});

test("bridge runtime tracks session progress", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const broker = new ApprovalBroker(bus);
  const events: BridgeEvent[] = [];
  bus.subscribe((event) => {
    events.push(event);
  });

  const runtime = new BridgeRuntime({
    approvalBroker: broker,
    codexAdapter: {
      async getSessionThread() {
        return {
          id: "thread-progress",
          status: "running" as const,
          title: "Progress",
          workspace: "/tmp/workspace"
        };
      },
      async getSessionBindingInfo(): Promise<null> {
        return null;
      },
      async getSessionThreadReachability() {
        return { message: "ok", status: "ok" as const };
      },
      getApprovalPolicy() {
        return "untrusted";
      },
      async interruptTurn(): Promise<void> {
        return;
      },
      async clearSessionThread(): Promise<void> {
        return;
      },
      async listProjects(): Promise<[]> {
        return [];
      },
      async listThreads(): Promise<[]> {
        return [];
      },
      async listHiddenThreads(): Promise<[]> {
        return [];
      },
      async readThreadHistory(): Promise<[]> {
        return [];
      },
      async renameThread(): Promise<null> {
        return null;
      },
      async resumeThread(): Promise<never> {
        throw new Error("not implemented");
      },
      async setProjectPinned(workspace: string, pinned: boolean) {
        return { name: workspace, pinned, threadCount: 0, workspace };
      },
      async setApprovalPolicy(): Promise<void> {
        return;
      },
      async setThreadHidden(): Promise<null> {
        return null;
      },
      async setThreadPinned(): Promise<null> {
        return null;
      },
      async sendPrompt(): Promise<void> {
        return;
      },
      async startThread(): Promise<never> {
        throw new Error("not implemented");
      }
    },
    defaultWorkspace: "/tmp/workspace",
    eventBus: bus,
    sessionRegistry: new SessionRegistry()
  });

  await bus.publish({
    type: "message.agent.delta",
    channel: "discord",
    sessionId: "chat-progress",
    textDelta: "Hello "
  });
  await bus.publish({
    type: "message.agent.delta",
    channel: "discord",
    sessionId: "chat-progress",
    textDelta: "world"
  });

  let progress = await runtime.getProgress("chat-progress");
  assert.equal(progress.recentAgentOutput, "Hello world");
  assert.ok(progress.lastAgentOutputAt);
  assert.equal(progress.lastEventType, "message.agent.delta");
  assert.equal(progress.pendingApprovalCount, 0);
  assert.equal(progress.waitingForApproval, false);

  const decisionPromise = runtime.requestApproval("discord", "chat-progress", "Approve command?");
  const requestEvent = events.find((event): event is Extract<BridgeEvent, { type: "approval.requested" }> => {
    return event.type === "approval.requested";
  });
  assert.ok(requestEvent);

  progress = await runtime.getProgress("chat-progress");
  assert.equal(progress.pendingApprovalCount, 1);
  assert.equal(progress.waitingForApproval, true);
  assert.equal(progress.latestPendingApprovalSummary, "Approve command?");
  assert.ok(progress.latestPendingApprovalAt);

  await runtime.respondApproval(requestEvent.request.id, "allow");
  assert.equal(await decisionPromise, "allow");

  progress = await runtime.getProgress("chat-progress");
  assert.equal(progress.pendingApprovalCount, 0);
  assert.equal(progress.waitingForApproval, false);
  assert.equal(progress.latestPendingApprovalSummary, undefined);

  await bus.publish({
    type: "message.agent.done",
    channel: "discord",
    sessionId: "chat-progress",
    finalText: "Final answer"
  });

  progress = await runtime.getProgress("chat-progress");
  assert.equal(progress.recentAgentOutput, "Final answer");
});

test("bridge runtime includes attachment summaries in tracked user progress", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  let capturedPrompt:
    | {
        attachments?: Array<{ kind: "file" | "image"; name: string; url: string }>;
        text: string;
      }
    | undefined;

  const runtime = new BridgeRuntime({
    approvalBroker: new ApprovalBroker(bus),
    codexAdapter: {
      async getSessionThread() {
        return null;
      },
      async getSessionBindingInfo(): Promise<null> {
        return null;
      },
      async getSessionThreadReachability() {
        return { message: "no active thread bound to this session", status: "none" as const };
      },
      getApprovalPolicy() {
        return "on-request";
      },
      async interruptTurn(): Promise<void> {
        return;
      },
      async clearSessionThread(): Promise<void> {
        return;
      },
      async listProjects(): Promise<[]> {
        return [];
      },
      async listThreads(): Promise<[]> {
        return [];
      },
      async listHiddenThreads(): Promise<[]> {
        return [];
      },
      async readThreadHistory(): Promise<[]> {
        return [];
      },
      async renameThread(): Promise<null> {
        return null;
      },
      async resumeThread(): Promise<never> {
        throw new Error("not implemented");
      },
      async setProjectPinned(workspace: string, pinned: boolean) {
        return { name: workspace, pinned, threadCount: 0, workspace };
      },
      async setApprovalPolicy(): Promise<void> {
        return;
      },
      async setThreadHidden(): Promise<null> {
        return null;
      },
      async setThreadPinned(): Promise<null> {
        return null;
      },
      async sendPrompt(input): Promise<void> {
        capturedPrompt = input;
      },
      async startThread(): Promise<never> {
        throw new Error("not implemented");
      }
    },
    defaultWorkspace: "/tmp/workspace",
    eventBus: bus,
    sessionRegistry: new SessionRegistry()
  });

  await runtime.handleIncomingMessage({
    attachments: [
      {
        kind: "image",
        name: "screen.png",
        url: "https://cdn.example/screen.png"
      },
      {
        kind: "file",
        name: "error.log",
        url: "https://cdn.example/error.log"
      }
    ],
    channel: "discord",
    sessionId: "chat-attachments",
    text: "Please inspect these."
  });

  assert.equal(capturedPrompt?.attachments?.length, 2);
  const progress = await runtime.getProgress("chat-attachments");
  assert.equal(
    progress.lastUserMessage,
    "Please inspect these. [image: screen.png] [file: error.log]"
  );
});

test("bridge runtime persists stable progress across restarts", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const progressStore = new MemorySessionProgressStore();
  const runtime = new BridgeRuntime({
    approvalBroker: new ApprovalBroker(bus),
    codexAdapter: {
      async getSessionThread() {
        return {
          id: "thread-restore",
          status: "idle" as const,
          title: "Restore",
          workspace: "/tmp/workspace"
        };
      },
      async getSessionBindingInfo(): Promise<null> {
        return null;
      },
      async getSessionThreadReachability() {
        return { message: "ok", status: "ok" as const };
      },
      getApprovalPolicy() {
        return "on-request";
      },
      async interruptTurn(): Promise<void> {
        return;
      },
      async clearSessionThread(): Promise<void> {
        return;
      },
      async listProjects(): Promise<[]> {
        return [];
      },
      async listThreads(): Promise<[]> {
        return [];
      },
      async listHiddenThreads(): Promise<[]> {
        return [];
      },
      async readThreadHistory(): Promise<[]> {
        return [];
      },
      async renameThread(): Promise<null> {
        return null;
      },
      async resumeThread(): Promise<never> {
        throw new Error("not implemented");
      },
      async setProjectPinned(workspace: string, pinned: boolean) {
        return { name: workspace, pinned, threadCount: 0, workspace };
      },
      async setApprovalPolicy(): Promise<void> {
        return;
      },
      async setThreadHidden(): Promise<null> {
        return null;
      },
      async setThreadPinned(): Promise<null> {
        return null;
      },
      async sendPrompt(): Promise<void> {
        return;
      },
      async startThread(): Promise<never> {
        throw new Error("not implemented");
      }
    },
    defaultWorkspace: "/tmp/workspace",
    eventBus: bus,
    progressStore,
    sessionRegistry: new SessionRegistry()
  });

  await bus.publish({
    type: "message.user",
    channel: "discord",
    sessionId: "chat-restore",
    text: "Summarize the repo"
  });
  await bus.publish({
    type: "message.agent.done",
    channel: "discord",
    sessionId: "chat-restore",
    finalText: "CodeRelay connects Codex to IM channels."
  });

  const restoredRuntime = new BridgeRuntime({
    approvalBroker: new ApprovalBroker(new TypedEventBus<BridgeEvent>()),
    codexAdapter: {
      async getSessionThread() {
        return {
          id: "thread-restore",
          status: "idle" as const,
          title: "Restore",
          workspace: "/tmp/workspace"
        };
      },
      async getSessionBindingInfo(): Promise<null> {
        return null;
      },
      async getSessionThreadReachability() {
        return { message: "ok", status: "ok" as const };
      },
      getApprovalPolicy() {
        return "on-request";
      },
      async interruptTurn(): Promise<void> {
        return;
      },
      async clearSessionThread(): Promise<void> {
        return;
      },
      async listProjects(): Promise<[]> {
        return [];
      },
      async listThreads(): Promise<[]> {
        return [];
      },
      async listHiddenThreads(): Promise<[]> {
        return [];
      },
      async readThreadHistory(): Promise<[]> {
        return [];
      },
      async renameThread(): Promise<null> {
        return null;
      },
      async resumeThread(): Promise<never> {
        throw new Error("not implemented");
      },
      async setProjectPinned(workspace: string, pinned: boolean) {
        return { name: workspace, pinned, threadCount: 0, workspace };
      },
      async setApprovalPolicy(): Promise<void> {
        return;
      },
      async setThreadHidden(): Promise<null> {
        return null;
      },
      async setThreadPinned(): Promise<null> {
        return null;
      },
      async sendPrompt(): Promise<void> {
        return;
      },
      async startThread(): Promise<never> {
        throw new Error("not implemented");
      }
    },
    defaultWorkspace: "/tmp/workspace",
    eventBus: new TypedEventBus<BridgeEvent>(),
    progressStore,
    sessionRegistry: new SessionRegistry()
  });

  const progress = await restoredRuntime.getProgress("chat-restore");
  assert.equal(progress.lastUserMessage, "Summarize the repo");
  assert.equal(progress.recentAgentOutput, "CodeRelay connects Codex to IM channels.");
  assert.equal(progress.waitingForApproval, false);
});

test("bridge runtime delegates thread management to the codex adapter", async () => {
  const bus = new TypedEventBus<BridgeEvent>();
  const calls: string[] = [];
  const runtime = new BridgeRuntime({
    approvalBroker: new ApprovalBroker(bus),
    codexAdapter: {
      async getSessionThread(sessionId: string) {
        calls.push(`current:${sessionId}`);
        return {
          id: "thread-current",
          status: "idle",
          title: "Current",
          workspace: "/tmp/workspace"
        };
      },
      async getSessionBindingInfo(sessionId: string) {
        calls.push(`binding:${sessionId}`);
        return null;
      },
      async getSessionThreadReachability(sessionId: string) {
        calls.push(`reachability:${sessionId}`);
        return { message: "ok", status: "ok" as const };
      },
      getApprovalPolicy() {
        calls.push("policy:get");
        return "untrusted";
      },
      async interruptTurn(): Promise<void> {
        return;
      },
      async clearSessionThread(sessionId: string) {
        calls.push(`clear:${sessionId}`);
      },
      async listProjects(limit: number) {
        calls.push(`projects:${limit}`);
        return [
          {
            name: "workspace",
            threadCount: 2,
            workspace: "/tmp/workspace"
          }
        ];
      },
      async listThreads(workspace: string) {
        calls.push(`list:${workspace}`);
        return [
          {
            id: "thread-1",
            status: "idle" as const,
            title: "Listed",
            workspace
          }
        ];
      },
      async listHiddenThreads(workspace: string) {
        calls.push(`hidden:${workspace}`);
        return [
          {
            hidden: true,
            id: "thread-hidden",
            status: "idle" as const,
            title: "Hidden",
            workspace
          }
        ];
      },
      async readThreadHistory(sessionId: string, limit: number) {
        calls.push(`history:${sessionId}:${limit}`);
        return [
          {
            itemId: "item-1",
            role: "user" as const,
            text: "hello"
          }
        ];
      },
      async renameThread(sessionId: string, title: string) {
        calls.push(`rename:${sessionId}:${title}`);
        return {
          id: "thread-current",
          status: "idle" as const,
          title,
          workspace: "/tmp/workspace"
        };
      },
      async resumeThread(input) {
        calls.push(`resume:${input.threadId}:${input.sessionId}:${input.workspace}`);
        return {
          id: input.threadId,
          status: "idle",
          title: "Resumed",
          workspace: input.workspace
        };
      },
      async setProjectPinned(workspace: string, pinned: boolean) {
        calls.push(`project-pin:${workspace}:${pinned}`);
        return {
          name: "workspace",
          pinned,
          threadCount: 2,
          workspace
        };
      },
      async setApprovalPolicy(policy) {
        calls.push(`policy:set:${policy}`);
      },
      async setThreadHidden(workspace: string, threadId: string, hidden: boolean) {
        calls.push(`thread-hide:${workspace}:${threadId}:${hidden}`);
        return {
          hidden,
          id: threadId,
          status: "idle" as const,
          title: "Listed",
          workspace
        };
      },
      async setThreadPinned(workspace: string, threadId: string, pinned: boolean) {
        calls.push(`thread-pin:${workspace}:${threadId}:${pinned}`);
        return {
          id: threadId,
          pinned,
          status: "idle" as const,
          title: "Listed",
          workspace
        };
      },
      async sendPrompt(): Promise<void> {
        return;
      },
      async startThread(input) {
        calls.push(`start:${input.sessionId}:${input.workspace}:${input.title ?? ""}`);
        return {
          id: "thread-new",
          status: "idle",
          title: input.title ?? "New",
          workspace: input.workspace
        };
      }
    },
    defaultWorkspace: "/tmp/workspace",
    eventBus: bus,
    sessionRegistry: new SessionRegistry()
  });

  await runtime.listThreads("chat-3");
  await runtime.listHiddenThreads("chat-3");
  await runtime.listProjects("chat-3", 5);
  await runtime.getCurrentThread("chat-3");
  await runtime.getSessionBindingInfo("chat-3");
  await runtime.getSessionThreadReachability("chat-3");
  assert.equal(await runtime.getCurrentWorkspace("chat-3"), "/tmp/workspace");
  assert.equal(runtime.getApprovalPolicy(), "untrusted");
  await runtime.setApprovalPolicy("on-request");
  await runtime.readThreadHistory("chat-3", 3);
  await runtime.renameThread("chat-3", "Renamed");
  await runtime.setThreadHidden("chat-3", "thread-1", true);
  await runtime.setThreadPinned("chat-3", "thread-1", true);
  await runtime.setProjectPinned("chat-3", "/tmp/workspace", true);
  await runtime.startThread("telegram", "chat-3", "Planning");
  await runtime.resumeThread("telegram", "chat-3", "thread-99");
  await runtime.useProject("chat-3", "/tmp/project-b");

  assert.deepEqual(calls, [
    "current:chat-3",
    "list:/tmp/workspace",
    "hidden:/tmp/workspace",
    "projects:5",
    "current:chat-3",
    "binding:chat-3",
    "reachability:chat-3",
    "policy:get",
    "policy:set:on-request",
    "history:chat-3:3",
    "current:chat-3",
    "rename:chat-3:Renamed",
    "thread-hide:/tmp/workspace:thread-1:true",
    "thread-pin:/tmp/workspace:thread-1:true",
    "project-pin:/tmp/workspace:true",
    "start:chat-3:/tmp/workspace:Planning",
    "resume:thread-99:chat-3:/tmp/workspace",
    "clear:chat-3"
  ]);
});
