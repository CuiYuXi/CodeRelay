import assert from "node:assert/strict";
import test from "node:test";

import { ApprovalBroker, BridgeRuntime, SessionRegistry, TypedEventBus } from "./index.js";
import type { BridgeEvent } from "./index.js";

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
      async readThreadHistory(): Promise<[]> {
        return [];
      },
      async resumeThread(): Promise<never> {
        throw new Error("not implemented");
      },
      async setApprovalPolicy(): Promise<void> {
        return;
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
  await runtime.respondApproval(requestEvent.request.id, "deny");
  assert.equal(await decisionPromise, "deny");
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
      async resumeThread(input) {
        calls.push(`resume:${input.threadId}:${input.sessionId}:${input.workspace}`);
        return {
          id: input.threadId,
          status: "idle",
          title: "Resumed",
          workspace: input.workspace
        };
      },
      async setApprovalPolicy(policy) {
        calls.push(`policy:set:${policy}`);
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
  await runtime.listProjects("chat-3", 5);
  await runtime.getCurrentThread("chat-3");
  assert.equal(await runtime.getCurrentWorkspace("chat-3"), "/tmp/workspace");
  assert.equal(runtime.getApprovalPolicy(), "untrusted");
  await runtime.setApprovalPolicy("on-request");
  await runtime.readThreadHistory("chat-3", 3);
  await runtime.startThread("telegram", "chat-3", "Planning");
  await runtime.resumeThread("telegram", "chat-3", "thread-99");
  await runtime.useProject("chat-3", "/tmp/project-b");

  assert.deepEqual(calls, [
    "current:chat-3",
    "list:/tmp/workspace",
    "projects:5",
    "current:chat-3",
    "policy:get",
    "policy:set:on-request",
    "history:chat-3:3",
    "start:chat-3:/tmp/workspace:Planning",
    "resume:thread-99:chat-3:/tmp/workspace",
    "clear:chat-3"
  ]);
});
