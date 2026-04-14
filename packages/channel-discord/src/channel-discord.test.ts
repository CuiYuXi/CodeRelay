import assert from "node:assert/strict";
import test from "node:test";

import {
  buildDiscordDoctorText,
  buildDiscordHandoffText,
  buildDiscordHealthText,
  buildDiscordHelpText,
  buildDiscordPolicyText,
  buildDiscordProgressText,
  buildDiscordSessionId,
  formatDiscordApprovalChoiceName,
  formatDiscordApprovalList,
  formatDiscordPinTargetMatches,
  formatDiscordResumeChoiceName,
  formatDiscordProjectList,
  formatDiscordRecentHistory,
  formatDiscordThreadMatches,
  formatDiscordThreadList,
  formatDiscordThreadSummary,
  isDiscordDisallowedIntentsError,
  isIgnorableDiscordInteractionError,
  isRetriableDiscordStartupError,
  resolveDiscordApprovalSelection,
  resolveDiscordMessagePrompt,
  resolveDiscordPinTargetSelection,
  resolveDiscordProjectSelection,
  resolveDiscordThreadSelection,
  splitDiscordMessage,
  stripDiscordBotMention,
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
  assert.equal(buildDiscordHelpText().includes("/coderelay continue"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay approvals"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay approve"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay deny"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay-doctor"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay handoff"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay health"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay progress"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay hide"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay pin"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay policy"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay set-policy"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay projects"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay recent"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay use-project"), true);
  assert.equal(buildDiscordHelpText().includes("/coderelay rename"), true);
  assert.equal(buildDiscordHelpText("zh-CN").includes("CodeRelay Discord 命令"), true);
  assert.equal(buildDiscordHelpText("zh-CN").includes("查看当前线程 ID 和桌面接力命令"), true);
  assert.equal(buildDiscordHelpText("zh-CN").includes("检查 bridge 健康状态"), true);
  assert.equal(buildDiscordHelpText("zh-CN").includes("更深入的 Discord 和 bridge 诊断"), true);
  assert.equal(buildDiscordHelpText("zh-CN").includes("列出待审批请求"), true);
  assert.equal(buildDiscordHelpText("zh-CN").includes("隐藏一条线程"), true);
  assert.equal(buildDiscordHelpText("zh-CN").includes("置顶一条线程或一个项目"), true);
  assert.equal(buildDiscordHelpText("zh-CN").includes("重命名当前线程"), true);
  assert.equal(buildDiscordHelpText("zh-CN").includes("查看更详细的线程进度和审批状态"), true);
  assert.equal(buildDiscordHelpText("zh-CN").includes("查看当前审批策略"), true);
  assert.equal(buildDiscordHelpText("zh-CN").includes("列出最近线程里出现过的项目"), true);
  assert.equal(buildDiscordHelpText("zh-CN").includes("查看当前线程最近的消息"), true);
});

test("discord helper functions resolve mention and reply prompts", () => {
  assert.equal(
    stripDiscordBotMention("<@123456> summarize the repo please", "123456"),
    "summarize the repo please"
  );
  assert.equal(
    stripDiscordBotMention("hello <@!123456> world", "123456"),
    "hello world"
  );

  assert.equal(
    resolveDiscordMessagePrompt({
      botUserId: "123456",
      content: "<@123456> summarize the repo please",
      mentionedBot: true,
      messageMode: "mention",
      repliedToBot: false
    }),
    "summarize the repo please"
  );

  assert.equal(
    resolveDiscordMessagePrompt({
      botUserId: "123456",
      content: "continue from there",
      mentionedBot: false,
      messageMode: "mention-or-reply",
      repliedToBot: true
    }),
    "continue from there"
  );

  assert.equal(
    resolveDiscordMessagePrompt({
      botUserId: "123456",
      content: "hello there",
      mentionedBot: false,
      messageMode: "mention",
      repliedToBot: true
    }),
    null
  );

  assert.equal(
    resolveDiscordMessagePrompt({
      botUserId: "123456",
      content: "<@123456>",
      mentionedBot: true,
      messageMode: "mention-or-reply",
      repliedToBot: false
    }),
    null
  );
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

test("discord helper functions format progress summaries", () => {
  const progress = buildDiscordProgressText(
    {
      lastAgentOutputAt: "2026-04-10T08:00:00.000Z",
      lastEventAt: "2026-04-10T08:00:00.000Z",
      lastEventType: "approval.requested",
      latestPendingApprovalAt: "2026-04-10T08:00:00.000Z",
      latestPendingApprovalSummary: "Codex requested command approval.",
      lastUserMessage: "Run npm test",
      pendingApprovalCount: 1,
      recentAgentOutput: "Waiting for approval.",
      waitingForApproval: true
    },
    {
      id: "thread-1",
      status: "awaiting_approval",
      title: "Planning",
      workspace: "/workspace"
    }
  );

  assert.equal(progress.includes("Thread status: awaiting_approval"), true);
  assert.equal(progress.includes("Waiting for approval: yes"), true);
  assert.equal(progress.includes("Pending approvals: 1"), true);
  assert.equal(progress.includes("Last event: approval.requested"), true);
  assert.equal(progress.includes("Latest approval: Codex requested command approval."), true);
  assert.equal(progress.includes("Last user message: Run npm test"), true);
  assert.equal(progress.includes("Recent agent output: Waiting for approval."), true);

  const zhProgress = buildDiscordProgressText(
    {
      pendingApprovalCount: 0,
      recentAgentOutput: "",
      waitingForApproval: false
    },
    null,
    "zh-CN"
  );
  assert.equal(zhProgress.includes("线程状态: 当前没有活动线程"), true);
  assert.equal(zhProgress.includes("是否等待审批: 否"), true);
  assert.equal(zhProgress.includes("待审批数: 0"), true);
  assert.equal(zhProgress.includes("最新审批摘要: 当前没有待审批摘要。"), true);
  assert.equal(zhProgress.includes("还没有最近的 agent 输出。"), true);
});

test("discord helper functions format health summaries", () => {
  const health = buildDiscordHealthText({
    channelAllowed: true,
    codexCommand: "/Applications/Codex.app/Contents/Resources/codex",
    currentThread: {
      id: "thread-health-123",
      status: "idle",
      title: "Health Thread",
      workspace: "/workspace"
    },
    messageMode: "mention-or-reply",
    pendingApprovalCount: 1,
    policy: "on-request",
    progress: {
      pendingApprovalCount: 1,
      recentAgentOutput: "",
      waitingForApproval: true
    },
    threadCount: 4,
    workspace: "/workspace"
  });

  assert.equal(health.includes("CodeRelay health:"), true);
  assert.equal(health.includes("Discord channel: ok"), true);
  assert.equal(health.includes("Message mode: mention-or-reply"), true);
  assert.equal(health.includes("Approval policy: on-request"), true);
  assert.equal(health.includes("Thread list: ok (4 visible threads)"), true);
});

test("discord helper functions format doctor summaries", () => {
  const doctor = buildDiscordDoctorText({
    appServerStatus: "ok (reachable)",
    approvalSmoothing: "safe read-only commands and local read permissions are auto-approved",
    bindingInfo: {
      currentSource: "restored",
      lastBoundAt: "2026-04-14T07:45:00.000Z",
      lastBoundBy: "resumed",
      lastRestoredAt: "2026-04-14T07:46:00.000Z",
      lastRestoredFrom: ".coderelay/session-bindings.json"
    },
    bindingReachability: {
      message:
        "restored session binding points to a Codex thread that is not available on this machine",
      status: "missing"
    },
    channelAllowed: true,
    codexExecutable: "ok (/Applications/Codex.app/Contents/Resources/codex)",
    codexCommand: "/Applications/Codex.app/Contents/Resources/codex",
    currentThread: {
      id: "thread-doctor-123",
      status: "idle",
      title: "Doctor Thread",
      workspace: "/workspace"
    },
    messageIntakeStatus: "ready",
    messageMode: "mention-or-reply",
    pendingApprovalCount: 1,
    permissionsSummary: "view=yes send=yes history=yes attach=yes embed=yes",
    policy: "on-request",
    portStatus: "4318 (pid 1234)",
    progress: {
      latestPendingApprovalSummary: "Codex requested command approval.",
      pendingApprovalCount: 1,
      recentAgentOutput: "",
      waitingForApproval: true
    },
    threadCount: 2,
    workspace: "/workspace",
    workspaceStatus: "ok (/workspace)"
  });

  assert.equal(doctor.includes("CodeRelay doctor:"), true);
  assert.equal(doctor.includes("Codex executable: ok"), true);
  assert.equal(doctor.includes("App-server: ok (reachable)"), true);
  assert.equal(doctor.includes("Session binding: restored"), true);
  assert.equal(doctor.includes("Binding reachability: missing ("), true);
  assert.equal(doctor.includes("Restore source: .coderelay/session-bindings.json"), true);
  assert.equal(doctor.includes("Last restored:"), true);
  assert.equal(doctor.includes("Last bound: resumed @"), true);
  assert.equal(doctor.includes("Approval smoothing: safe read-only commands"), true);
  assert.equal(doctor.includes("Mention/reply intake: ready"), true);
  assert.equal(doctor.includes("Channel permissions: view=yes send=yes history=yes attach=yes embed=yes"), true);
  assert.equal(doctor.includes("Latest pending approval: Codex requested command approval."), true);
});

test("discord helper functions split long messages without breaking code fences", () => {
  const chunks = splitDiscordMessage(
    [
      "Intro",
      "```ts",
      "const value = '" + "x".repeat(2100) + "';",
      "```",
      "Tail"
    ].join("\n"),
    300
  );

  assert.equal(chunks.length > 1, true);
  assert.equal(chunks.every((chunk) => chunk.length <= 300), true);
  assert.equal(chunks[0]?.includes("```ts"), true);
  assert.equal(chunks.at(-1)?.includes("Tail"), true);
  assert.equal(chunks.filter((chunk) => chunk.includes("```")).length >= 2, true);
});

test("discord helper functions format and resolve approval requests", () => {
  const approvals = [
    {
      channel: "discord" as const,
      createdAt: "2026-04-10T08:00:00.000Z",
      id: "approval-alpha-123",
      sessionId: "session-1",
      summary: "Codex requested command approval.\nCommand: npm test"
    },
    {
      channel: "discord" as const,
      createdAt: "2026-04-10T08:01:00.000Z",
      id: "approval-beta-456",
      sessionId: "session-1",
      summary: "Codex requested file write approval."
    }
  ];

  const list = formatDiscordApprovalList(approvals, 5);
  assert.equal(list.includes("Pending approvals (2/2):"), true);
  assert.equal(list.includes("approval"), true);
  assert.equal(list.includes("Use /coderelay approve [id]"), true);

  assert.deepEqual(resolveDiscordApprovalSelection(approvals, "1"), [approvals[0]]);
  assert.deepEqual(resolveDiscordApprovalSelection(approvals, "approval-beta"), [approvals[1]]);
  assert.deepEqual(resolveDiscordApprovalSelection(approvals, "missing"), []);

  const choice = formatDiscordApprovalChoiceName(approvals[0], 0);
  assert.equal(choice.includes("1. approval"), true);
  assert.equal(choice.length <= 100, true);
});

test("discord helper functions format project lists", () => {
  const projects = formatDiscordProjectList(
    [
      {
        name: "CodeRelay",
        pinned: true,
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
  assert.equal(projects.includes("1. CodeRelay 已置顶 当前"), true);
  assert.equal(projects.includes("线程数: 6"), true);
  assert.equal(formatDiscordProjectList([], undefined, 5).includes("No projects"), true);
});

test("discord helper functions resolve thread selection by index or id", () => {
  const threads = [
    {
      id: "019d720c-e39b-7e70-b418-307882e37e1b",
      status: "idle" as const,
      title: "Planning handoff flow",
      workspace: "/Users/milo/Shinetech/Project/CodeRelay"
    },
    {
      id: "abc123-thread",
      status: "running" as const,
      title: "Implement progress command",
      workspace: "/Users/milo/Shinetech/Project/AnotherRepo"
    }
  ];

  assert.deepEqual(resolveDiscordThreadSelection(threads, "1"), [threads[0]]);
  assert.deepEqual(resolveDiscordThreadSelection(threads, "abc"), [threads[1]]);
  assert.deepEqual(resolveDiscordThreadSelection(threads, "progress command"), [threads[1]]);
  assert.deepEqual(resolveDiscordThreadSelection(threads, "coderelay"), [threads[0]]);
  assert.deepEqual(resolveDiscordThreadSelection(threads, "missing"), []);
});

test("discord helper functions resolve project and pin targets", () => {
  const threads = [
    {
      id: "thread-pin-1",
      pinned: true,
      status: "idle" as const,
      title: "Pinned Thread",
      workspace: "/Users/milo/Shinetech/Project/CodeRelay"
    }
  ];
  const projects = [
    {
      name: "CodeRelay",
      pinned: true,
      threadCount: 6,
      workspace: "/Users/milo/Shinetech/Project/CodeRelay"
    },
    {
      name: "AnotherRepo",
      threadCount: 2,
      workspace: "/Users/milo/Shinetech/Project/AnotherRepo"
    }
  ];

  assert.deepEqual(resolveDiscordProjectSelection(projects, "Another"), [projects[1]]);
  assert.deepEqual(resolveDiscordPinTargetSelection(threads, projects, "thread:thread-pin")[0], {
    kind: "thread",
    thread: threads[0]
  });
  assert.deepEqual(resolveDiscordPinTargetSelection(threads, projects, "project:Another")[0], {
    kind: "project",
    project: projects[1]
  });

  const matches = formatDiscordPinTargetMatches(
    resolveDiscordPinTargetSelection(threads, projects, "coderelay"),
    "coderelay"
  );
  assert.equal(matches.includes('Multiple pin targets matched "coderelay".'), true);
  assert.equal(matches.includes("Pinned Thread"), true);
  assert.equal(matches.includes("CodeRelay"), true);
});

test("discord helper functions format resume candidates", () => {
  const threads = [
    {
      id: "019d720c-e39b-7e70-b418-307882e37e1b",
      status: "idle" as const,
      title: "Planning handoff flow",
      workspace: "/Users/milo/Shinetech/Project/CodeRelay"
    },
    {
      id: "abc123-thread",
      status: "running" as const,
      title: "Implement progress command",
      workspace: "/Users/milo/Shinetech/Project/AnotherRepo"
    }
  ];

  const matches = formatDiscordThreadMatches(threads, "progress", 5);
  assert.equal(matches.includes('Thread matches for "progress" (2/2):'), true);
  assert.equal(matches.includes("Planning handoff flow"), true);
  assert.equal(matches.includes("Use /coderelay resume"), true);

  const choice = formatDiscordResumeChoiceName(threads[1], 1);
  assert.equal(choice.includes("2. Implement progress command [running]"), true);
  assert.equal(choice.length <= 100, true);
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
  const intentsError = new Error("Used disallowed intents");

  assert.equal(isRetriableDiscordStartupError(resetError), true);
  assert.equal(isRetriableDiscordStartupError(rateLimitError), true);
  assert.equal(isRetriableDiscordStartupError(badRequestError), false);
  assert.equal(isRetriableDiscordStartupError(intentsError), false);
  assert.equal(isDiscordDisallowedIntentsError(intentsError), true);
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
