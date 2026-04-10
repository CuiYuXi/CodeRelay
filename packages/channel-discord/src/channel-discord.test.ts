import assert from "node:assert/strict";
import test from "node:test";

import {
  buildDiscordHandoffText,
  buildDiscordHelpText,
  buildDiscordPolicyText,
  buildDiscordSessionId,
  formatDiscordProjectList,
  formatDiscordRecentHistory,
  formatDiscordThreadList,
  formatDiscordThreadSummary,
  isIgnorableDiscordInteractionError,
  isRetriableDiscordStartupError,
  resolveDiscordThreadSelection,
  truncateDiscordText
} from "./index.js";

test("discord helper functions format thread data for slash command replies", () => {
  const sessionId = buildDiscordSessionId("channel-1", "user-1");
  assert.equal(sessionId, "channel-1:user-1");

  const summary = formatDiscordThreadSummary({
    id: "thread-1",
    status: "idle",
    title: "Planning",
    workspace: "/workspace"
  });
  assert.equal(summary.includes("ID: thread-1"), true);
  assert.equal(summary.includes("Title: Planning"), true);

  const zhSummary = formatDiscordThreadSummary(
    {
      id: "thread-1",
      status: "idle",
      title: "Planning",
      workspace: "/workspace"
    },
    "zh-CN"
  );
  assert.equal(zhSummary.includes("线程 ID: thread-1"), true);
  assert.equal(zhSummary.includes("标题: Planning"), true);

  const list = formatDiscordThreadList(
    [
      {
        id: "thread-1",
        status: "idle",
        title: "Planning",
        workspace: "/workspace"
      },
      {
        id: "thread-2",
        status: "running",
        title: "Implement",
        workspace: "/workspace"
      }
    ],
    "thread-2",
    2
  );
  assert.equal(list.includes("Recent threads (2/2):"), true);
  assert.equal(list.includes("current"), true);
});

test("discord helper functions provide bounded output", () => {
  const long = "x".repeat(2100);
  const truncated = truncateDiscordText(long);
  assert.equal(truncated.length, 2000);
  assert.equal(buildDiscordHelpText().includes("/coderelay ask"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay handoff"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay policy"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay set-policy"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay projects"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay recent"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay use-project"), true);
  assert.equal(buildDiscordHelpText("zh-CN").includes("CodeRelay Discord 命令"), true);
  assert.equal(buildDiscordHelpText("zh-CN").includes("查看当前线程 ID 和桌面接力命令"), true);
  assert.equal(buildDiscordHelpText("zh-CN").includes("查看当前审批策略"), true);
  assert.equal(buildDiscordHelpText("zh-CN").includes("列出最近线程里出现过的项目"), true);
  assert.equal(buildDiscordHelpText("zh-CN").includes("查看当前线程最近的消息"), true);
});

test("discord helper functions format desktop handoff instructions", () => {
  const handoff = buildDiscordHandoffText(
    {
      id: "019d720c-e39b-7e70-b418-307882e37e1b",
      status: "idle",
      title: "hello",
      workspace: "/workspace"
    },
    "/Applications/Codex.app/Contents/Resources/codex"
  );

  assert.equal(handoff.includes("Desktop handoff:"), true);
  assert.equal(
    handoff.includes(
      "/Applications/Codex.app/Contents/Resources/codex resume 019d720c-e39b-7e70-b418-307882e37e1b"
    ),
    true
  );
  assert.equal(handoff.includes("codex resume 019d720c-e39b-7e70-b418-307882e37e1b"), true);

  const zhHandoff = buildDiscordHandoffText(
    {
      id: "019d720c-e39b-7e70-b418-307882e37e1b",
      status: "idle",
      title: "hello",
      workspace: "/workspace"
    },
    "/Applications/Codex.app/Contents/Resources/codex",
    "zh-CN"
  );
  assert.equal(zhHandoff.includes("桌面接力："), true);
  assert.equal(zhHandoff.includes("线程 ID: 019d720c-e39b-7e70-b418-307882e37e1b"), true);
});

test("discord helper functions format recent thread history", () => {
  const recent = formatDiscordRecentHistory(
    [
      {
        itemId: "item-1",
        role: "user",
        text: "请总结一下这个仓库的用途。"
      },
      {
        itemId: "item-2",
        role: "assistant",
        text: "这是一个把 Codex 接到 IM 和移动端控制台上的桥接层。"
      }
    ],
    6,
    "zh-CN"
  );

  assert.equal(recent.includes("最近消息（2/2）："), true);
  assert.equal(recent.includes("1. 你:"), true);
  assert.equal(recent.includes("2. Codex:"), true);
  assert.equal(formatDiscordRecentHistory([], 6).includes("No recent messages"), true);
});

test("discord helper functions format project lists", () => {
  const projects = formatDiscordProjectList(
    [
      {
        name: "CodeRelay",
        threadCount: 6,
        workspace: "/Users/milo/Shinetech/Project/CodeRelay"
      },
      {
        name: "AnotherRepo",
        threadCount: 2,
        workspace: "/Users/milo/Shinetech/Project/AnotherRepo"
      }
    ],
    "/Users/milo/Shinetech/Project/CodeRelay",
    5,
    "zh-CN"
  );

  assert.equal(projects.includes("项目列表（2/2）："), true);
  assert.equal(projects.includes("1. CodeRelay 当前"), true);
  assert.equal(projects.includes("线程数: 6"), true);
  assert.equal(formatDiscordProjectList([], undefined, 5).includes("No projects"), true);
});

test("discord helper functions resolve thread selection by index or id", () => {
  const threads = [
    {
      id: "019d720c-e39b-7e70-b418-307882e37e1b",
      status: "idle" as const,
      title: "Planning",
      workspace: "/workspace"
    },
    {
      id: "abc123-thread",
      status: "running" as const,
      title: "Implement",
      workspace: "/workspace"
    }
  ];

  assert.deepEqual(resolveDiscordThreadSelection(threads, "1"), [threads[0]]);
  assert.deepEqual(resolveDiscordThreadSelection(threads, "abc"), [threads[1]]);
  assert.deepEqual(resolveDiscordThreadSelection(threads, "missing"), []);
});

test("discord helper functions format approval policy text", () => {
  const en = buildDiscordPolicyText("on-request");
  assert.equal(en.includes("Current approval policy:"), true);
  assert.equal(en.includes("`on-request`"), true);
  assert.equal(en.includes("Recommended for local use"), true);

  const zh = buildDiscordPolicyText("never", "zh-CN");
  assert.equal(zh.includes("当前审批策略："), true);
  assert.equal(zh.includes("`never`"), true);
  assert.equal(zh.includes("Codex 将尽量不经过审批直接执行"), true);
});

test("discord helper functions detect retriable startup errors", () => {
  const resetError = Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
  const badRequestError = Object.assign(new Error("Missing Access"), { status: 403 });
  const rateLimitError = Object.assign(new Error("Too Many Requests"), { status: 429 });

  assert.equal(isRetriableDiscordStartupError(resetError), true);
  assert.equal(isRetriableDiscordStartupError(rateLimitError), true);
  assert.equal(isRetriableDiscordStartupError(badRequestError), false);
});

test("discord helper functions detect ignorable interaction errors", () => {
  const unknownInteractionError = Object.assign(new Error("Unknown interaction"), { code: 10062 });
  const acknowledgedError = Object.assign(new Error("Interaction has already been acknowledged."), {
    code: 40060
  });
  const genericError = new Error("boom");

  assert.equal(isIgnorableDiscordInteractionError(unknownInteractionError), true);
  assert.equal(isIgnorableDiscordInteractionError(acknowledgedError), true);
  assert.equal(isIgnorableDiscordInteractionError(genericError), false);
});
