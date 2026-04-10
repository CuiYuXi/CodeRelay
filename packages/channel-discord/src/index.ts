import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  Events,
  GatewayIntentBits,
  Partials,
  REST,
  Routes,
  SlashCommandBuilder,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type RepliableInteraction,
  type RESTPostAPIApplicationCommandsJSONBody
} from "discord.js";

import type {
  ApprovalDecision,
  BridgeEvent,
  ChannelAdapter,
  ChannelKind,
  CodexApprovalPolicy,
  ThreadHistoryEntry,
  ThreadSummary,
  TypedEventBus
} from "@coderelay/bridge-core";
import type { BridgeRuntime } from "@coderelay/bridge-core";

export type DiscordUiLanguage = "en-US" | "zh-CN";

const DISCORD_STARTUP_RETRY_DELAYS_MS = [0, 1_000, 3_000] as const;

type BridgeRuntimePort = Pick<
  BridgeRuntime,
  | "getCurrentThread"
  | "getApprovalPolicy"
  | "getCurrentWorkspace"
  | "handleIncomingMessage"
  | "interrupt"
  | "listProjects"
  | "listThreads"
  | "readThreadHistory"
  | "respondApproval"
  | "resumeThread"
  | "setApprovalPolicy"
  | "startThread"
  | "useProject"
>;

type SessionContext = {
  channelId: string;
  send: (
    content: string,
    components?: ActionRowBuilder<ButtonBuilder>[]
  ) => Promise<void>;
  userId: string;
};

type OutboundMessageState = {
  buffer: string;
  flushTimer?: NodeJS.Timeout;
  update: (content: string) => Promise<void>;
};

type DiscordChannelAdapterConfig = {
  allowedChannelIds: string[];
  botToken?: string;
  client?: Client;
  codexCommand?: string;
  eventBus: TypedEventBus<BridgeEvent>;
  guildId?: string;
  runtime: BridgeRuntimePort;
  uiLanguage?: DiscordUiLanguage;
};

type DiscordCopy = {
  activeThreadStillActive: string;
  allowLabel: string;
  approvalRequested: (userId: string, summary: string) => string;
  approvalUnsupported: string;
  approved: string;
  askDescription: string;
  bridgeDescription: string;
  currentDescription: string;
  currentMarker: string;
  currentThreadPrefix: string;
  denyLabel: string;
  denied: string;
  emptyResponse: string;
  handoffDescription: string;
  handoffFallbackHint: string;
  handoffHeader: string;
  handoffResumeLabel: string;
  helpDescription: string;
  helpHeader: string;
  helpLines: string[];
  interruptDescription: string;
  interruptSent: string;
  limitOptionDescription: string;
  multipleProjectsMatched: (query: string) => string;
  multipleThreadsMatched: (query: string) => string;
  newDescription: string;
  noActiveThread: string;
  noChannelContext: string;
  noProjectsFound: string;
  noProjectMatched: (query: string) => string;
  noThreadsFound: string;
  noThreadMatched: (query: string) => string;
  notAllowedChannel: string;
  onRequestPolicyDescription: string;
  optionPolicyDescription: string;
  optionProjectQueryDescription: string;
  optionPromptDescription: string;
  policyCurrentPrefix: string;
  policyDescription: string;
  policyHints: string[];
  policySetDescription: string;
  policySetPrefix: string;
  projectCurrentMarker: string;
  projectListHeader: (shown: number, total: number) => string;
  projectSwitchHint: string;
  projectsDescription: string;
  recentDescription: string;
  recentEmpty: string;
  recentHeader: (shown: number, total: number) => string;
  recentLimitDescription: string;
  recentRoleAssistant: string;
  recentRoleUser: string;
  optionResumeIdDescription: string;
  optionTitleDescription: string;
  resumedThreadPrefix: string;
  resumeDescription: string;
  shortIdLabel: string;
  startedThreadPrefix: string;
  statusLabel: string;
  switchedProjectPrefix: string;
  switchHint: string;
  threadIdLabel: string;
  threadCountLabel: string;
  threadListHeader: (shown: number, total: number) => string;
  threadsDescription: string;
  titleLabel: string;
  unexpectedInteractionError: string;
  untrustedPolicyDescription: string;
  useProjectDescription: string;
  workspaceLabel: string;
  neverPolicyDescription: string;
};

const EN_US_COPY: DiscordCopy = {
  activeThreadStillActive:
    "The current thread is still active. Use /coderelay interrupt before switching threads.",
  allowLabel: "Allow",
  approvalRequested: (userId, summary) => `<@${userId}> approval requested:\n${summary}`,
  approvalUnsupported: "Unsupported approval action.",
  approved: "Approved.",
  askDescription: "Send a prompt to the current CodeRelay thread",
  bridgeDescription: "Control the local CodeRelay bridge",
  currentDescription: "Show the current thread for this session",
  currentMarker: " current",
  currentThreadPrefix: "Current thread:",
  denyLabel: "Deny",
  denied: "Denied.",
  emptyResponse: "(empty response)",
  handoffDescription: "Show the current thread id and desktop resume command",
  handoffFallbackHint: "If `codex` is already on your PATH, this also works:",
  handoffHeader: "Desktop handoff:",
  handoffResumeLabel: "Resume from your computer with:",
  helpDescription: "Show CodeRelay help",
  helpHeader: "CodeRelay Discord commands:",
  helpLines: [
    "/coderelay ask prompt:<text> - send a prompt to the current thread",
    "/coderelay current - show the thread bound to this Discord session",
    "/coderelay handoff - show the current thread id and desktop resume command",
    "/coderelay policy - show the current approval policy",
    "/coderelay set-policy policy:<mode> - change the approval policy",
    "/coderelay projects [limit] - list projects discovered from recent threads",
    "/coderelay recent [limit] - show recent messages from the current thread",
    "/coderelay threads [limit] - list recent threads in the current workspace",
    "/coderelay use-project query:<name-or-path> - switch this session to another project",
    "/coderelay new [title] - start a new thread for this Discord session",
    "/coderelay resume id:<thread-id-prefix> - resume an existing thread",
    "/coderelay interrupt - interrupt the active turn"
  ],
  interruptDescription: "Interrupt the active turn",
  interruptSent: "Interrupt sent.",
  limitOptionDescription: "Maximum number of threads to show",
  multipleProjectsMatched: (query) =>
    `Multiple projects matched "${query}". Please use a longer name or path prefix.`,
  multipleThreadsMatched: (query) => `Multiple threads matched "${query}". Please use a longer prefix.`,
  newDescription: "Start a new thread",
  noActiveThread:
    "No active thread is bound to this Discord session yet. Use /coderelay ask or /coderelay new.",
  noChannelContext: "This interaction does not have a usable channel context.",
  noProjectsFound: "No projects were discovered from recent threads.",
  noProjectMatched: (query) => `No project matched "${query}".`,
  noThreadsFound: "No threads found for the current workspace.",
  noThreadMatched: (query) => `No thread matched "${query}".`,
  notAllowedChannel: "This channel is not allowed to control CodeRelay.",
  onRequestPolicyDescription: "Recommended for local use. Safe operations are auto-approved, riskier actions still ask.",
  optionPolicyDescription: "Approval policy to use: untrusted, on-request, or never",
  optionProjectQueryDescription: "Project name, path prefix, or list index",
  optionPromptDescription: "Prompt text to send",
  policyCurrentPrefix: "Current approval policy:",
  policyDescription: "Show the current approval policy",
  policyHints: [
    "`untrusted` - most actions ask for approval",
    "`on-request` - safer default for local use",
    "`never` - least friction, highest trust"
  ],
  policySetDescription: "Change the approval policy",
  policySetPrefix: "Approval policy updated.",
  projectCurrentMarker: " current",
  projectListHeader: (shown, total) => `Projects (${shown}/${total}):`,
  projectSwitchHint: "Use /coderelay use-project query:<name-or-path> to switch projects.",
  projectsDescription: "List projects discovered from recent threads",
  recentDescription: "Show recent messages from the current thread",
  recentEmpty: "No recent messages were found for the current thread.",
  recentHeader: (shown, total) => `Recent messages (${shown}/${total}):`,
  recentLimitDescription: "Maximum number of messages to show",
  recentRoleAssistant: "Codex",
  recentRoleUser: "You",
  optionResumeIdDescription: "Thread id, id prefix, or list index",
  optionTitleDescription: "Optional thread title",
  resumedThreadPrefix: "Resumed thread.",
  resumeDescription: "Resume an existing thread",
  shortIdLabel: "Short ID",
  startedThreadPrefix: "Started new thread.",
  statusLabel: "Status",
  switchedProjectPrefix: "Switched project.",
  switchHint: "Use /coderelay resume id:<thread-id-prefix> to switch threads.",
  threadIdLabel: "Thread ID",
  threadCountLabel: "Threads",
  threadListHeader: (shown, total) => `Recent threads (${shown}/${total}):`,
  threadsDescription: "List recent threads",
  titleLabel: "Title",
  unexpectedInteractionError: "CodeRelay hit an unexpected error while handling that interaction.",
  untrustedPolicyDescription: "Most command and file actions require approval.",
  useProjectDescription: "Switch this session to another project/workspace",
  workspaceLabel: "Workspace",
  neverPolicyDescription: "Codex can proceed without asking for approval."
};

const ZH_CN_COPY: DiscordCopy = {
  activeThreadStillActive: "当前线程仍在运行中。切换线程前请先使用 /coderelay interrupt。",
  allowLabel: "允许",
  approvalRequested: (userId, summary) => `<@${userId}> 需要审批：\n${summary}`,
  approvalUnsupported: "暂不支持这个审批动作。",
  approved: "已批准。",
  askDescription: "向当前 CodeRelay 线程发送一条消息",
  bridgeDescription: "控制本地 CodeRelay bridge",
  currentDescription: "查看当前会话绑定的线程",
  currentMarker: " 当前",
  currentThreadPrefix: "当前线程：",
  denyLabel: "拒绝",
  denied: "已拒绝。",
  emptyResponse: "（空回复）",
  handoffDescription: "显示当前线程 ID 和桌面端 resume 命令",
  handoffFallbackHint: "如果你的 PATH 里已经有 `codex`，这条命令也可以：",
  handoffHeader: "桌面接力：",
  handoffResumeLabel: "你可以在电脑上执行：",
  helpDescription: "显示 CodeRelay 帮助",
  helpHeader: "CodeRelay Discord 命令：",
  helpLines: [
    "/coderelay ask prompt:<text> - 向当前线程发送一条消息",
    "/coderelay current - 查看这个 Discord 会话当前绑定的线程",
    "/coderelay handoff - 查看当前线程 ID 和桌面接力命令",
    "/coderelay policy - 查看当前审批策略",
    "/coderelay set-policy policy:<mode> - 修改审批策略",
    "/coderelay projects [limit] - 列出最近线程里出现过的项目",
    "/coderelay recent [limit] - 查看当前线程最近的消息",
    "/coderelay threads [limit] - 列出当前工作区最近的线程",
    "/coderelay use-project query:<name-or-path> - 切换到另一个项目",
    "/coderelay new [title] - 为这个 Discord 会话新建线程",
    "/coderelay resume id:<thread-id-prefix> - 恢复一条已有线程",
    "/coderelay interrupt - 中断当前运行中的回复"
  ],
  interruptDescription: "中断当前运行中的回复",
  interruptSent: "已发送中断请求。",
  limitOptionDescription: "最多显示多少条线程",
  multipleProjectsMatched: (query) => `有多个项目匹配 "${query}"，请提供更长的名称或路径前缀。`,
  multipleThreadsMatched: (query) => `有多条线程匹配 "${query}"，请提供更长的前缀。`,
  newDescription: "新建一条线程",
  noActiveThread: "这个 Discord 会话还没有绑定线程。先用 /coderelay ask 或 /coderelay new。",
  noChannelContext: "这次交互没有可用的频道上下文。",
  noProjectsFound: "最近线程里还没有可用的项目。",
  noProjectMatched: (query) => `没有找到匹配 "${query}" 的项目。`,
  noThreadsFound: "当前工作区下还没有线程。",
  noThreadMatched: (query) => `没有找到匹配 "${query}" 的线程。`,
  notAllowedChannel: "这个频道不在 CodeRelay 的允许列表里。",
  onRequestPolicyDescription: "推荐本地使用。安全操作自动放行，风险动作仍会请求审批。",
  optionPolicyDescription: "审批策略：untrusted、on-request 或 never",
  optionProjectQueryDescription: "项目名称、路径前缀或列表序号",
  optionPromptDescription: "要发送给 Codex 的内容",
  policyCurrentPrefix: "当前审批策略：",
  policyDescription: "查看当前审批策略",
  policyHints: [
    "`untrusted` - 大多数命令和文件操作都会请求审批",
    "`on-request` - 更适合本地个人使用",
    "`never` - 几乎不打断，但信任级别最高"
  ],
  policySetDescription: "修改当前审批策略",
  policySetPrefix: "审批策略已更新。",
  projectCurrentMarker: " 当前",
  projectListHeader: (shown, total) => `项目列表（${shown}/${total}）：`,
  projectSwitchHint: "使用 /coderelay use-project query:<name-or-path> 切换项目。",
  projectsDescription: "列出最近线程里出现过的项目",
  recentDescription: "查看当前线程最近的消息",
  recentEmpty: "当前线程还没有可显示的最近消息。",
  recentHeader: (shown, total) => `最近消息（${shown}/${total}）：`,
  recentLimitDescription: "最多显示多少条消息",
  recentRoleAssistant: "Codex",
  recentRoleUser: "你",
  optionResumeIdDescription: "线程 ID、ID 前缀或列表序号",
  optionTitleDescription: "可选的线程标题",
  resumedThreadPrefix: "已恢复线程。",
  resumeDescription: "恢复一条已有线程",
  shortIdLabel: "短 ID",
  startedThreadPrefix: "已新建线程。",
  statusLabel: "状态",
  switchedProjectPrefix: "已切换项目。",
  switchHint: "使用 /coderelay resume id:<thread-id-prefix> 切换到其他线程。",
  threadIdLabel: "线程 ID",
  threadCountLabel: "线程数",
  threadListHeader: (shown, total) => `最近线程（${shown}/${total}）：`,
  threadsDescription: "列出最近的线程",
  titleLabel: "标题",
  unexpectedInteractionError: "CodeRelay 处理这次交互时发生了意外错误。",
  untrustedPolicyDescription: "大多数命令和文件操作都会请求审批。",
  useProjectDescription: "把当前会话切换到另一个项目或工作区",
  workspaceLabel: "工作区",
  neverPolicyDescription: "Codex 将尽量不经过审批直接执行。"
};

function getDiscordCopy(language: DiscordUiLanguage = "en-US"): DiscordCopy {
  return language === "zh-CN" ? ZH_CN_COPY : EN_US_COPY;
}

export function buildDiscordSessionId(channelId: string, userId: string): string {
  return `${channelId}:${userId}`;
}

export function truncateDiscordText(text: string): string {
  return truncateDiscordTextWithFallback(text, EN_US_COPY.emptyResponse);
}

export function truncateDiscordTextWithFallback(text: string, emptyFallback: string): string {
  const trimmed = text.trim();
  const normalized = trimmed.length > 0 ? trimmed : emptyFallback;
  return normalized.length <= 2000 ? normalized : `${normalized.slice(0, 1997)}...`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function isRetriableDiscordStartupError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const code = "code" in error && typeof error.code === "string" ? error.code : undefined;
  if (
    code &&
    [
      "ECONNRESET",
      "ECONNREFUSED",
      "EAI_AGAIN",
      "ENETDOWN",
      "ENETUNREACH",
      "ENOTFOUND",
      "ETIMEDOUT",
      "UND_ERR_CONNECT_TIMEOUT",
      "UND_ERR_HEADERS_TIMEOUT",
      "UND_ERR_SOCKET"
    ].includes(code)
  ) {
    return true;
  }

  const status = "status" in error && typeof error.status === "number" ? error.status : undefined;
  if (status && (status === 429 || status >= 500)) {
    return true;
  }

  const message = error.message.toLowerCase();
  return (
    message.includes("econnreset") ||
    message.includes("socket hang up") ||
    message.includes("network error") ||
    message.includes("fetch failed") ||
    message.includes("connection reset")
  );
}

export function isIgnorableDiscordInteractionError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const numericCode =
    "code" in error && typeof error.code === "number"
      ? error.code
      : "code" in error && typeof error.code === "string"
        ? Number.parseInt(error.code, 10)
        : Number.NaN;

  if (numericCode === 10062 || numericCode === 40060) {
    return true;
  }

  const message = error.message.toLowerCase();
  return message.includes("unknown interaction") || message.includes("already been acknowledged");
}

export function formatDiscordThreadSummary(
  thread: ThreadSummary,
  language: DiscordUiLanguage = "en-US"
): string {
  const copy = getDiscordCopy(language);
  return [
    `${copy.threadIdLabel}: ${thread.id}`,
    `${copy.titleLabel}: ${thread.title}`,
    `${copy.statusLabel}: ${thread.status}`,
    `${copy.workspaceLabel}: ${thread.workspace}`
  ].join("\n");
}

export function formatDiscordThreadList(
  threads: ThreadSummary[],
  currentThreadId?: string,
  limit = 5,
  language: DiscordUiLanguage = "en-US"
): string {
  const copy = getDiscordCopy(language);
  if (threads.length === 0) {
    return copy.noThreadsFound;
  }

  const items = threads.slice(0, limit).map((thread, index) => {
    const marker = thread.id === currentThreadId ? copy.currentMarker : "";
    return `${index + 1}. ${thread.id.slice(0, 12)} [${thread.status}] ${thread.title}${marker}`;
  });

  return [
    copy.threadListHeader(Math.min(limit, threads.length), threads.length),
    ...items,
    copy.switchHint
  ].join("\n");
}

function summarizeWorkspacePath(workspace: string): string {
  return workspace.length <= 140 ? workspace : `...${workspace.slice(-137)}`;
}

export function formatDiscordProjectList(
  projects: Array<{ name: string; threadCount: number; workspace: string }>,
  currentWorkspace?: string,
  limit = 5,
  language: DiscordUiLanguage = "en-US"
): string {
  const copy = getDiscordCopy(language);
  if (projects.length === 0) {
    return copy.noProjectsFound;
  }

  const visibleProjects = projects.slice(0, limit);
  const lines = visibleProjects.flatMap((project, index) => {
    const marker = project.workspace === currentWorkspace ? copy.projectCurrentMarker : "";
    return [
      `${index + 1}. ${project.name}${marker}`,
      `${copy.workspaceLabel}: ${summarizeWorkspacePath(project.workspace)}`,
      `${copy.threadCountLabel}: ${project.threadCount}`
    ];
  });

  return [
    copy.projectListHeader(visibleProjects.length, projects.length),
    ...lines,
    copy.projectSwitchHint
  ].join("\n");
}

export function resolveDiscordThreadSelection(
  threads: ThreadSummary[],
  rawQuery: string
): ThreadSummary[] {
  const query = rawQuery.trim().toLowerCase();
  const index = Number.parseInt(query, 10);

  if (Number.isInteger(index) && index >= 1 && index <= threads.length) {
    return [threads[index - 1]];
  }

  return threads.filter((thread) => {
    const threadId = thread.id.toLowerCase();
    return threadId === query || threadId.startsWith(query);
  });
}

export function buildDiscordHelpText(language: DiscordUiLanguage = "en-US"): string {
  const copy = getDiscordCopy(language);
  return [copy.helpHeader, ...copy.helpLines].join("\n");
}

function describeApprovalPolicy(
  policy: CodexApprovalPolicy,
  language: DiscordUiLanguage = "en-US"
): string {
  const copy = getDiscordCopy(language);
  switch (policy) {
    case "never":
      return copy.neverPolicyDescription;
    case "on-request":
      return copy.onRequestPolicyDescription;
    case "untrusted":
    default:
      return copy.untrustedPolicyDescription;
  }
}

export function buildDiscordPolicyText(
  policy: CodexApprovalPolicy,
  language: DiscordUiLanguage = "en-US"
): string {
  const copy = getDiscordCopy(language);
  return [
    copy.policyCurrentPrefix,
    `Mode: \`${policy}\``,
    describeApprovalPolicy(policy, language),
    ...copy.policyHints
  ].join("\n");
}

function summarizeDiscordStartupError(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.trim();
  }

  return String(error);
}

export function buildDiscordHandoffText(
  thread: ThreadSummary,
  codexCommand?: string,
  language: DiscordUiLanguage = "en-US"
): string {
  const copy = getDiscordCopy(language);
  const command = codexCommand?.trim() || "codex";
  const primaryResumeCommand = `${command} resume ${thread.id}`;
  const fallbackResumeCommand =
    command === "codex" ? null : `codex resume ${thread.id}`;

  return [
    copy.handoffHeader,
    `${copy.threadIdLabel}: ${thread.id}`,
    `${copy.shortIdLabel}: ${thread.id.slice(0, 12)}`,
    `${copy.statusLabel}: ${thread.status}`,
    copy.handoffResumeLabel,
    `\`${primaryResumeCommand}\``,
    ...(fallbackResumeCommand
      ? [copy.handoffFallbackHint, `\`${fallbackResumeCommand}\``]
      : [])
  ].join("\n");
}

function summarizeDiscordHistoryText(text: string): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= 220) {
    return normalized;
  }

  return `${normalized.slice(0, 217)}...`;
}

export function formatDiscordRecentHistory(
  entries: ThreadHistoryEntry[],
  limit = 6,
  language: DiscordUiLanguage = "en-US"
): string {
  const copy = getDiscordCopy(language);
  if (entries.length === 0) {
    return copy.recentEmpty;
  }

  const visibleEntries = entries.slice(-Math.max(limit, 1));
  return [
    copy.recentHeader(visibleEntries.length, entries.length),
    ...visibleEntries.map((entry, index) => {
      const roleLabel =
        entry.role === "assistant" ? copy.recentRoleAssistant : copy.recentRoleUser;
      return `${index + 1}. ${roleLabel}: ${summarizeDiscordHistoryText(entry.text)}`;
    })
  ].join("\n");
}

function isThreadActive(status: ThreadSummary["status"]): boolean {
  return status === "running" || status === "awaiting_approval";
}

function buildCommandData(language: DiscordUiLanguage = "en-US"): RESTPostAPIApplicationCommandsJSONBody[] {
  const copy = getDiscordCopy(language);
  return [
    new SlashCommandBuilder()
      .setName("coderelay")
      .setDescription(copy.bridgeDescription)
      .addSubcommand((subcommand) =>
        subcommand
          .setName("ask")
          .setDescription(copy.askDescription)
          .addStringOption((option) =>
            option.setName("prompt").setDescription(copy.optionPromptDescription).setRequired(true)
          )
      )
      .addSubcommand((subcommand) =>
        subcommand.setName("current").setDescription(copy.currentDescription)
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName("handoff")
          .setDescription(copy.handoffDescription)
      )
      .addSubcommand((subcommand) =>
        subcommand.setName("policy").setDescription(copy.policyDescription)
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName("set-policy")
          .setDescription(copy.policySetDescription)
          .addStringOption((option) =>
            option
              .setName("policy")
              .setDescription(copy.optionPolicyDescription)
              .setRequired(true)
              .addChoices(
                { name: "untrusted", value: "untrusted" },
                { name: "on-request", value: "on-request" },
                { name: "never", value: "never" }
              )
          )
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName("projects")
          .setDescription(copy.projectsDescription)
          .addIntegerOption((option) =>
            option
              .setName("limit")
              .setDescription(copy.limitOptionDescription)
              .setMinValue(1)
              .setMaxValue(20)
          )
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName("recent")
          .setDescription(copy.recentDescription)
          .addIntegerOption((option) =>
            option
              .setName("limit")
              .setDescription(copy.recentLimitDescription)
              .setMinValue(1)
              .setMaxValue(20)
          )
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName("threads")
          .setDescription(copy.threadsDescription)
          .addIntegerOption((option) =>
            option
              .setName("limit")
              .setDescription(copy.limitOptionDescription)
              .setMinValue(1)
              .setMaxValue(20)
          )
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName("new")
          .setDescription(copy.newDescription)
          .addStringOption((option) =>
            option.setName("title").setDescription(copy.optionTitleDescription)
          )
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName("resume")
          .setDescription(copy.resumeDescription)
          .addStringOption((option) =>
            option
              .setName("id")
              .setDescription(copy.optionResumeIdDescription)
              .setRequired(true)
          )
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName("use-project")
          .setDescription(copy.useProjectDescription)
          .addStringOption((option) =>
            option
              .setName("query")
              .setDescription(copy.optionProjectQueryDescription)
              .setRequired(true)
          )
      )
      .addSubcommand((subcommand) =>
        subcommand.setName("interrupt").setDescription(copy.interruptDescription)
      )
      .addSubcommand((subcommand) =>
        subcommand.setName("help").setDescription(copy.helpDescription)
      )
      .toJSON()
  ];
}

async function safeReply(interaction: RepliableInteraction, content: string): Promise<void> {
  return safeReplyWithLanguage(interaction, content, "en-US");
}

async function safeReplyWithLanguage(
  interaction: RepliableInteraction,
  content: string,
  language: DiscordUiLanguage
): Promise<void> {
  const copy = getDiscordCopy(language);
  const payload = {
    content: truncateDiscordTextWithFallback(content, copy.emptyResponse),
    flags: ["Ephemeral"] as const
  };

  try {
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(payload);
      return;
    }

    await interaction.reply(payload);
  } catch (error) {
    if (isIgnorableDiscordInteractionError(error)) {
      console.warn("[Discord] interaction reply skipped because the interaction was already consumed.");
      return;
    }

    throw error;
  }
}

export class DiscordChannelAdapter implements ChannelAdapter {
  readonly kind: ChannelKind = "discord";

  private readonly client: Client;
  private readonly outboundMessages = new Map<string, OutboundMessageState>();
  private readonly sessionContexts = new Map<string, SessionContext>();

  constructor(private readonly deps: DiscordChannelAdapterConfig) {
    this.client =
      deps.client ??
      new Client({
        intents: [GatewayIntentBits.Guilds, GatewayIntentBits.DirectMessages],
        partials: [Partials.Channel]
      });
  }

  private get language(): DiscordUiLanguage {
    return this.deps.uiLanguage ?? "en-US";
  }

  private get copy(): DiscordCopy {
    return getDiscordCopy(this.language);
  }

  private truncateText(text: string): string {
    return truncateDiscordTextWithFallback(text, this.copy.emptyResponse);
  }

  async start(): Promise<void> {
    this.deps.eventBus.subscribe(async (event) => {
      try {
        await this.handleBridgeEvent(event);
      } catch (error) {
        console.error("[Discord] bridge event handling failed");
        console.error(error);
      }
    });

    console.log(
      `[Discord] adapter ready (${this.deps.botToken ? "token configured" : "token missing"})`
    );
    console.log(
      `[Discord] allowed channel ids: ${this.deps.allowedChannelIds.join(", ") || "not set"}`
    );

    if (!this.deps.botToken) {
      return;
    }

    this.client.once(Events.ClientReady, (client) => {
      void this.handleClientReady(client);
    });

    this.client.on(Events.InteractionCreate, async (interaction) => {
      try {
        if (interaction.isChatInputCommand()) {
          await this.handleChatInput(interaction);
          return;
        }

        if (interaction.isButton()) {
          await this.handleButton(interaction);
        }
      } catch (error) {
        console.error("[Discord] interaction handling failed");
        console.error(error);
        if (interaction.isRepliable()) {
          try {
            await safeReplyWithLanguage(interaction, this.copy.unexpectedInteractionError, this.language);
          } catch (replyError) {
            console.error("[Discord] failed to send fallback interaction error");
            console.error(replyError);
          }
        }
      }
    });

    await this.loginWithRetry();
  }

  private async handleClientReady(client: Client<true>): Promise<void> {
    console.log(`[Discord] logged in as ${client.user.tag}`);

    try {
      await this.registerCommandsWithRetry(client.application?.id ?? client.user.id);
      if (this.deps.guildId) {
        console.log(`[Discord] slash commands registered for guild ${this.deps.guildId}`);
      } else {
        console.log("[Discord] slash commands registered globally");
      }
    } catch (error) {
      console.error("[Discord] slash command registration failed");
      console.error(error);
    }
  }

  private async loginWithRetry(): Promise<void> {
    if (!this.deps.botToken) {
      return;
    }

    let lastError: unknown;
    for (let attempt = 0; attempt < DISCORD_STARTUP_RETRY_DELAYS_MS.length; attempt += 1) {
      const delayMs = DISCORD_STARTUP_RETRY_DELAYS_MS[attempt];
      if (delayMs > 0) {
        await sleep(delayMs);
      }

      try {
        await this.client.login(this.deps.botToken);
        return;
      } catch (error) {
        lastError = error;
        const shouldRetry =
          attempt < DISCORD_STARTUP_RETRY_DELAYS_MS.length - 1 && isRetriableDiscordStartupError(error);
        if (!shouldRetry) {
          throw error;
        }

        const nextDelayMs = DISCORD_STARTUP_RETRY_DELAYS_MS[attempt + 1];
        console.warn(
          `[Discord] login attempt ${attempt + 1} failed: ${summarizeDiscordStartupError(error)}. Retrying in ${nextDelayMs}ms...`
        );
      }
    }

    throw lastError;
  }

  private async registerCommandsWithRetry(applicationId: string): Promise<void> {
    let lastError: unknown;
    for (let attempt = 0; attempt < DISCORD_STARTUP_RETRY_DELAYS_MS.length; attempt += 1) {
      const delayMs = DISCORD_STARTUP_RETRY_DELAYS_MS[attempt];
      if (delayMs > 0) {
        await sleep(delayMs);
      }

      try {
        await this.registerCommands(applicationId);
        return;
      } catch (error) {
        lastError = error;
        const shouldRetry =
          attempt < DISCORD_STARTUP_RETRY_DELAYS_MS.length - 1 && isRetriableDiscordStartupError(error);
        if (!shouldRetry) {
          throw error;
        }

        const nextDelayMs = DISCORD_STARTUP_RETRY_DELAYS_MS[attempt + 1];
        console.warn(
          `[Discord] slash command registration attempt ${attempt + 1} failed: ${summarizeDiscordStartupError(error)}. Retrying in ${nextDelayMs}ms...`
        );
      }
    }

    throw lastError;
  }

  private async registerCommands(applicationId: string): Promise<void> {
    if (!this.deps.botToken) {
      return;
    }

    const rest = new REST({ version: "10" }).setToken(this.deps.botToken);
    const body = buildCommandData(this.language);

    if (this.deps.guildId) {
      await rest.put(Routes.applicationGuildCommands(applicationId, this.deps.guildId), {
        body
      });
      return;
    }

    await rest.put(Routes.applicationCommands(applicationId), {
      body
    });
  }

  private async handleChatInput(interaction: ChatInputCommandInteraction): Promise<void> {
    if (interaction.commandName !== "coderelay") {
      return;
    }

    const channelId = interaction.channelId;
    if (!channelId) {
      await safeReplyWithLanguage(interaction, this.copy.noChannelContext, this.language);
      return;
    }

    if (!this.isAllowedChannel(channelId)) {
      await safeReplyWithLanguage(interaction, this.copy.notAllowedChannel, this.language);
      return;
    }

    const userId = interaction.user.id;
    const sessionId = buildDiscordSessionId(channelId, userId);
    this.sessionContexts.set(sessionId, {
      channelId,
      send: async (content, components) => {
        await interaction.followUp({
          components,
          content: this.truncateText(content)
        });
      },
      userId
    });

    const subcommand = interaction.options.getSubcommand();
    switch (subcommand) {
      case "help":
        await safeReplyWithLanguage(interaction, buildDiscordHelpText(this.language), this.language);
        return;
      case "ask":
        await this.handleAsk(interaction, sessionId);
        return;
      case "current":
        await this.handleCurrent(interaction, sessionId);
        return;
      case "handoff":
        await this.handleHandoff(interaction, sessionId);
        return;
      case "policy":
        await safeReplyWithLanguage(
          interaction,
          buildDiscordPolicyText(this.deps.runtime.getApprovalPolicy(), this.language),
          this.language
        );
        return;
      case "set-policy":
        await this.handleSetPolicy(interaction);
        return;
      case "projects":
        await this.handleProjects(interaction, sessionId);
        return;
      case "recent":
        await this.handleRecent(interaction, sessionId);
        return;
      case "threads":
        await this.handleThreads(interaction, sessionId);
        return;
      case "new":
        await this.handleNew(interaction, sessionId);
        return;
      case "resume":
        await this.handleResume(interaction, sessionId);
        return;
      case "use-project":
        await this.handleUseProject(interaction, sessionId);
        return;
      case "interrupt":
        await this.deps.runtime.interrupt(sessionId);
        await safeReplyWithLanguage(interaction, this.copy.interruptSent, this.language);
        return;
      default:
        await safeReplyWithLanguage(interaction, buildDiscordHelpText(this.language), this.language);
    }
  }

  private async handleAsk(interaction: ChatInputCommandInteraction, sessionId: string): Promise<void> {
    const prompt = interaction.options.getString("prompt", true);
    await interaction.deferReply();

    this.sessionContexts.set(sessionId, {
      channelId: interaction.channelId,
      send: async (content, components) => {
        await interaction.followUp({
          components,
          content: this.truncateText(content)
        });
      },
      userId: interaction.user.id
    });

    this.resetOutboundState(sessionId);
    this.outboundMessages.set(sessionId, {
      buffer: "",
      update: async (content) => {
        await interaction.editReply(this.truncateText(content));
      }
    });

    try {
      await this.deps.runtime.handleIncomingMessage({
        channel: this.kind,
        sessionId,
        text: prompt
      });
    } catch (error) {
      this.resetOutboundState(sessionId);
      const message = error instanceof Error ? error.message : "Unknown error";
      await interaction.editReply(this.truncateText(`[CodeRelay error] ${message}`));
    }
  }

  private async handleCurrent(interaction: ChatInputCommandInteraction, sessionId: string): Promise<void> {
    const [thread, workspace] = await Promise.all([
      this.deps.runtime.getCurrentThread(sessionId),
      this.deps.runtime.getCurrentWorkspace(sessionId)
    ]);
    await safeReplyWithLanguage(
      interaction,
      thread
        ? `${this.copy.currentThreadPrefix}\n${formatDiscordThreadSummary(thread, this.language)}`
        : `${this.copy.noActiveThread}\n${this.copy.workspaceLabel}: ${workspace}`,
      this.language
    );
  }

  private async handleProjects(interaction: ChatInputCommandInteraction, sessionId: string): Promise<void> {
    const limit = interaction.options.getInteger("limit") ?? 5;
    const [projects, currentWorkspace] = await Promise.all([
      this.deps.runtime.listProjects(sessionId, limit),
      this.deps.runtime.getCurrentWorkspace(sessionId)
    ]);

    await safeReplyWithLanguage(
      interaction,
      formatDiscordProjectList(projects, currentWorkspace, limit, this.language),
      this.language
    );
  }

  private async handleSetPolicy(interaction: ChatInputCommandInteraction): Promise<void> {
    const policy = interaction.options.getString("policy", true) as CodexApprovalPolicy;
    await this.deps.runtime.setApprovalPolicy(policy);
    await safeReplyWithLanguage(
      interaction,
      [
        this.copy.policySetPrefix,
        buildDiscordPolicyText(policy, this.language)
      ].join("\n"),
      this.language
    );
  }

  private async handleThreads(interaction: ChatInputCommandInteraction, sessionId: string): Promise<void> {
    const limit = interaction.options.getInteger("limit") ?? 5;
    const [threads, currentThread] = await Promise.all([
      this.deps.runtime.listThreads(sessionId),
      this.deps.runtime.getCurrentThread(sessionId)
    ]);

    await safeReplyWithLanguage(
      interaction,
      formatDiscordThreadList(threads, currentThread?.id, limit, this.language),
      this.language
    );
  }

  private async handleRecent(interaction: ChatInputCommandInteraction, sessionId: string): Promise<void> {
    const currentThread = await this.deps.runtime.getCurrentThread(sessionId);
    if (!currentThread) {
      await safeReplyWithLanguage(interaction, this.copy.noActiveThread, this.language);
      return;
    }

    const limit = interaction.options.getInteger("limit") ?? 6;
    const entries = await this.deps.runtime.readThreadHistory(sessionId, limit);
    await safeReplyWithLanguage(
      interaction,
      formatDiscordRecentHistory(entries, limit, this.language),
      this.language
    );
  }

  private async handleHandoff(interaction: ChatInputCommandInteraction, sessionId: string): Promise<void> {
    const thread = await this.deps.runtime.getCurrentThread(sessionId);
    await safeReplyWithLanguage(
      interaction,
      thread
        ? buildDiscordHandoffText(thread, this.deps.codexCommand, this.language)
        : this.copy.noActiveThread,
      this.language
    );
  }

  private async handleNew(interaction: ChatInputCommandInteraction, sessionId: string): Promise<void> {
    const currentThread = await this.deps.runtime.getCurrentThread(sessionId);
    if (currentThread && isThreadActive(currentThread.status)) {
      await safeReplyWithLanguage(interaction, this.copy.activeThreadStillActive, this.language);
      return;
    }

    this.resetOutboundState(sessionId);
    const title = interaction.options.getString("title") ?? undefined;
    const thread = await this.deps.runtime.startThread(this.kind, sessionId, title);
    await safeReplyWithLanguage(
      interaction,
      `${this.copy.startedThreadPrefix}\n${formatDiscordThreadSummary(thread, this.language)}`,
      this.language
    );
  }

  private async handleResume(interaction: ChatInputCommandInteraction, sessionId: string): Promise<void> {
    const currentThread = await this.deps.runtime.getCurrentThread(sessionId);
    if (currentThread && isThreadActive(currentThread.status)) {
      await safeReplyWithLanguage(interaction, this.copy.activeThreadStillActive, this.language);
      return;
    }

    const rawQuery = interaction.options.getString("id", true).trim();
    const threads = await this.deps.runtime.listThreads(sessionId);
    const matches = resolveDiscordThreadSelection(threads, rawQuery);

    if (matches.length === 0) {
      await safeReplyWithLanguage(interaction, this.copy.noThreadMatched(rawQuery), this.language);
      return;
    }

    if (matches.length > 1) {
      await safeReplyWithLanguage(interaction, this.copy.multipleThreadsMatched(rawQuery), this.language);
      return;
    }

    this.resetOutboundState(sessionId);
    const thread = await this.deps.runtime.resumeThread(this.kind, sessionId, matches[0].id);
    await safeReplyWithLanguage(
      interaction,
      `${this.copy.resumedThreadPrefix}\n${formatDiscordThreadSummary(thread, this.language)}`,
      this.language
    );
  }

  private async handleUseProject(interaction: ChatInputCommandInteraction, sessionId: string): Promise<void> {
    const currentThread = await this.deps.runtime.getCurrentThread(sessionId);
    if (currentThread && isThreadActive(currentThread.status)) {
      await safeReplyWithLanguage(interaction, this.copy.activeThreadStillActive, this.language);
      return;
    }

    const rawQuery = interaction.options.getString("query", true).trim();
    const query = rawQuery.toLowerCase();
    const projects = await this.deps.runtime.listProjects(sessionId, 20);
    const index = Number.parseInt(query, 10);
    let matches = projects.filter((project) => {
      const projectName = project.name.toLowerCase();
      const workspace = project.workspace.toLowerCase();
      return (
        projectName === query ||
        workspace === query ||
        projectName.startsWith(query) ||
        workspace.startsWith(query)
      );
    });

    if (Number.isInteger(index) && index >= 1 && index <= projects.length) {
      matches = [projects[index - 1]];
    }

    if (matches.length === 0) {
      await safeReplyWithLanguage(interaction, this.copy.noProjectMatched(rawQuery), this.language);
      return;
    }

    if (matches.length > 1) {
      await safeReplyWithLanguage(
        interaction,
        this.copy.multipleProjectsMatched(rawQuery),
        this.language
      );
      return;
    }

    this.resetOutboundState(sessionId);
    await this.deps.runtime.useProject(sessionId, matches[0].workspace);
    await safeReplyWithLanguage(
      interaction,
      [
        this.copy.switchedProjectPrefix,
        `${this.copy.titleLabel}: ${matches[0].name}`,
        `${this.copy.workspaceLabel}: ${matches[0].workspace}`
      ].join("\n"),
      this.language
    );
  }

  private async handleButton(interaction: ButtonInteraction): Promise<void> {
    const customId = interaction.customId;
    if (!customId.startsWith("approval:")) {
      return;
    }

    const parts = customId.split(":");
    if (parts.length !== 3) {
      await safeReplyWithLanguage(interaction, this.copy.approvalUnsupported, this.language);
      return;
    }

    const decision: ApprovalDecision = parts[1] === "allow" ? "allow" : "deny";
    const requestId = parts[2];
    await this.deps.runtime.respondApproval(requestId, decision);
    await interaction.update({ components: [] });
    await interaction.followUp({
      content: decision === "allow" ? this.copy.approved : this.copy.denied,
      flags: ["Ephemeral"]
    });
  }

  private async handleBridgeEvent(event: BridgeEvent): Promise<void> {
    switch (event.type) {
      case "turn.started":
        await this.ensurePlaceholderMessage(event.sessionId);
        return;
      case "message.agent.delta":
        if (event.channel !== this.kind) {
          return;
        }

        this.appendDelta(event.sessionId, event.textDelta);
        return;
      case "message.agent.done":
        if (event.channel !== this.kind) {
          return;
        }

        await this.publishFinalMessage(event.sessionId, event.finalText);
        return;
      case "approval.requested":
        if (event.request.channel !== this.kind) {
          return;
        }

        await this.publishApprovalRequest(event.request.sessionId, event.request.id, event.request.summary);
        return;
      default:
        return;
    }
  }

  private appendDelta(sessionId: string, delta: string): void {
    const state = this.outboundMessages.get(sessionId);
    if (!state) {
      return;
    }

    state.buffer += delta;
    if (!state.flushTimer) {
      state.flushTimer = setTimeout(() => {
        void this.flushBufferedDelta(sessionId);
      }, 750);
    }
  }

  private async ensurePlaceholderMessage(sessionId: string): Promise<void> {
    const state = this.outboundMessages.get(sessionId);
    if (state) {
      return;
    }
  }

  private async flushBufferedDelta(sessionId: string): Promise<void> {
    const state = this.outboundMessages.get(sessionId);
    if (!state) {
      return;
    }

    state.flushTimer = undefined;
    if (!state.buffer.trim()) {
      return;
    }

    await state.update(state.buffer);
  }

  private async publishFinalMessage(sessionId: string, finalText: string): Promise<void> {
    const state = this.outboundMessages.get(sessionId);
    if (state?.flushTimer) {
      clearTimeout(state.flushTimer);
      state.flushTimer = undefined;
    }

    const text = this.truncateText(finalText);
    if (state) {
      await state.update(text);
      this.outboundMessages.delete(sessionId);
      return;
    }

    const context = this.sessionContexts.get(sessionId);
    if (!context) {
      return;
    }

    await context.send(text);
  }

  private async publishApprovalRequest(
    sessionId: string,
    requestId: string,
    summary: string
  ): Promise<void> {
    const context = this.sessionContexts.get(sessionId);
    if (!context) {
      return;
    }

    const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`approval:allow:${requestId}`)
        .setLabel(this.copy.allowLabel)
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`approval:deny:${requestId}`)
        .setLabel(this.copy.denyLabel)
        .setStyle(ButtonStyle.Danger)
    );

    await context.send(this.copy.approvalRequested(context.userId, summary), [buttons]);
  }

  private async sendChannelMessage(
    channelId: string,
    content: string,
    components?: ActionRowBuilder<ButtonBuilder>[]
  ): Promise<{ id: string }> {
    const channel = await this.fetchTextChannel(channelId);
    return channel.send({
      components,
      content
    });
  }

  private async editChannelMessage(
    channelId: string,
    messageId: string,
    content: string
  ): Promise<void> {
    const channel = await this.fetchTextChannel(channelId);
    const message = await channel.messages.fetch(messageId);
    await message.edit({ content });
  }

  private async fetchTextChannel(channelId: string): Promise<{
    messages: {
      fetch(messageId: string): Promise<{ edit(payload: { content: string }): Promise<void> }>;
    };
    send(payload: {
      components?: ActionRowBuilder<ButtonBuilder>[];
      content: string;
    }): Promise<{ id: string }>;
  }> {
    const channel = await this.client.channels.fetch(channelId);
    if (!channel || !channel.isTextBased()) {
      throw new Error(`Channel ${channelId} is not text-based.`);
    }

    return channel as unknown as {
      messages: {
        fetch(messageId: string): Promise<{ edit(payload: { content: string }): Promise<void> }>;
      };
      send(payload: {
        components?: ActionRowBuilder<ButtonBuilder>[];
        content: string;
      }): Promise<{ id: string }>;
    };
  }

  private resetOutboundState(sessionId: string): void {
    const state = this.outboundMessages.get(sessionId);
    if (state?.flushTimer) {
      clearTimeout(state.flushTimer);
    }

    this.outboundMessages.delete(sessionId);
  }

  private isAllowedChannel(channelId: string): boolean {
    return this.deps.allowedChannelIds.length === 0 || this.deps.allowedChannelIds.includes(channelId);
  }
}
