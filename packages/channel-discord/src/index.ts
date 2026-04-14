import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  Events,
  GatewayIntentBits,
  Message,
  Partials,
  PermissionFlagsBits,
  REST,
  Routes,
  SlashCommandBuilder,
  type AutocompleteInteraction,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type RepliableInteraction,
  type RESTPostAPIApplicationCommandsJSONBody
} from "discord.js";

import type {
  ApprovalDecision,
  ApprovalRequest,
  BridgeEvent,
  ChannelAdapter,
  ChannelKind,
  CodexApprovalPolicy,
  PromptAttachment,
  ProjectSummary,
  SessionBindingInfo,
  SessionProgress,
  SessionThreadReachability,
  ThreadHistoryEntry,
  ThreadSummary,
  TypedEventBus
} from "@coderelay/bridge-core";
import type { BridgeRuntime } from "@coderelay/bridge-core";

export type DiscordUiLanguage = "en-US" | "zh-CN";
export type DiscordMessageMode = "off" | "mention" | "mention-or-reply";

const DISCORD_STARTUP_RETRY_DELAYS_MS = [0, 1_000, 3_000] as const;

type BridgeRuntimePort = Pick<
  BridgeRuntime,
  | "continueThread"
  | "getCurrentThread"
  | "getApprovalPolicy"
  | "getCurrentWorkspace"
  | "getProgress"
  | "getSessionBindingInfo"
  | "getSessionThreadReachability"
  | "handleIncomingMessage"
  | "interrupt"
  | "listApprovals"
  | "listHiddenThreads"
  | "listProjects"
  | "listThreads"
  | "readThreadHistory"
  | "renameThread"
  | "respondApproval"
  | "resumeThread"
  | "setProjectPinned"
  | "setApprovalPolicy"
  | "setThreadHidden"
  | "setThreadPinned"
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
  sendTyping?: () => Promise<void>;
  typingTimer?: NodeJS.Timeout;
  update: (content: string) => Promise<void>;
};

type DiscordChannelAdapterConfig = {
  allowedChannelIds: string[];
  botToken?: string;
  client?: Client;
  codexCommand?: string;
  doctorChecks?: () => Promise<{
    appServerStatus: string;
    approvalSmoothing: string;
    codexExecutable: string;
    portStatus: string;
    workspaceStatus: string;
  }>;
  eventBus: TypedEventBus<BridgeEvent>;
  guildId?: string;
  messageMode?: DiscordMessageMode;
  runtime: BridgeRuntimePort;
  uiLanguage?: DiscordUiLanguage;
};

type DiscordCopy = {
  activeThreadStillActive: string;
  allowLabel: string;
  approvalListHeader: (shown: number, total: number) => string;
  approvalNotFound: (query: string) => string;
  approvalRequested: (userId: string, summary: string) => string;
  approvalSelectionHint: string;
  approvalExpired: string;
  approveLatestDescription: string;
  approvalNotOwner: string;
  approvalUnsupported: string;
  approvalsDescription: string;
  approvalsEmpty: string;
  approved: string;
  approveDescription: string;
  archiveDescription: string;
  askDescription: string;
  bridgeDescription: string;
  continueDescription: string;
  continuePrompt: string;
  currentDescription: string;
  currentMarker: string;
  currentThreadPrefix: string;
  denyLabel: string;
  denyDescription: string;
  denied: string;
  doctorDescription: string;
  doctorAppServerLabel: string;
  doctorApprovalSmoothingLabel: string;
  doctorBindingLabel: string;
  doctorBindingRestoredAtLabel: string;
  doctorBindingSourceLabel: string;
  doctorBindingReachabilityLabel: string;
  doctorBindingUpdatedLabel: string;
  doctorCodexExecutableLabel: string;
  doctorHeader: string;
  doctorReachabilityMissing: string;
  doctorReachabilityNone: string;
  doctorReachabilityOk: string;
  doctorReachabilityUnavailable: string;
  doctorNoBinding: string;
  doctorRestoredBinding: string;
  doctorResumedBinding: string;
  doctorStartedBinding: string;
  doctorLatestApprovalLabel: string;
  doctorMessageIntakeLabel: string;
  doctorMessageIntakeNeedsPermissions: string;
  doctorMessageIntakeReady: string;
  doctorMessageIntakeSlashOnly: string;
  doctorPortLabel: string;
  doctorPermissionsLabel: string;
  doctorWorkspaceStatusLabel: string;
  emptyResponse: string;
  handoffDescription: string;
  handoffFallbackHint: string;
  handoffHeader: string;
  handoffResumeLabel: string;
  healthApprovalPolicyLabel: string;
  healthChannelLabel: string;
  healthCodexCommandLabel: string;
  healthCurrentThreadLabel: string;
  healthDescription: string;
  healthHeader: string;
  healthMessageModeLabel: string;
  healthNoCurrentThread: string;
  healthOk: string;
  healthPendingApprovalsLabel: string;
  healthThreadListLabel: string;
  healthUnavailable: (message: string) => string;
  healthVisibleThreads: (count: number) => string;
  healthWorkspaceLabel: string;
  helpDescription: string;
  helpHeader: string;
  helpLines: string[];
  hiddenMarker: string;
  hiddenThreadPrefix: string;
  hideDescription: string;
  interruptDescription: string;
  interruptSent: string;
  limitOptionDescription: string;
  multipleApprovalsMatched: (query: string) => string;
  multiplePinTargetsMatched: (query: string) => string;
  multipleProjectsMatched: (query: string) => string;
  multipleThreadsMatched: (query: string) => string;
  newDescription: string;
  noActiveThread: string;
  noChannelContext: string;
  noPinTargetMatched: (query: string) => string;
  noProjectsFound: string;
  noProjectMatched: (query: string) => string;
  noThreadsFound: string;
  noThreadMatched: (query: string) => string;
  notAllowedChannel: string;
  onRequestPolicyDescription: string;
  optionApprovalIdDescription: string;
  optionAttachmentDescription: string;
  optionPolicyDescription: string;
  optionPinTargetDescription: string;
  optionProjectQueryDescription: string;
  optionPromptDescription: string;
  optionRenameTitleDescription: string;
  optionThreadQueryDescription: string;
  thinkingMessage: string;
  progressDescription: string;
  progressLastEventLabel: string;
  progressLatestApprovalLabel: string;
  progressLastOutputLabel: string;
  progressLastUserMessageLabel: string;
  progressNo: string;
  progressNoActiveThreadStatus: string;
  progressNoLatestApproval: string;
  progressNoActiveTurn: string;
  progressNoLastEvent: string;
  progressNoLastOutput: string;
  progressNoLastUserMessage: string;
  progressNoRecentOutput: string;
  progressPendingApprovalsLabel: string;
  progressRecentOutputLabel: string;
  progressThreadStatusLabel: string;
  progressTurnStartedLabel: string;
  progressWaitingApprovalLabel: string;
  progressYes: string;
  pinDescription: string;
  pinnedMarker: string;
  pinnedProjectPrefix: string;
  pinnedThreadPrefix: string;
  pinSelectionHint: string;
  policyCurrentPrefix: string;
  policyDescription: string;
  policyHints: string[];
  policySetDescription: string;
  policySetPrefix: string;
  projectCurrentMarker: string;
  projectPinnedMarker: string;
  projectListHeader: (shown: number, total: number) => string;
  projectSwitchHint: string;
  projectsDescription: string;
  permissionAttachLabel: string;
  permissionEmbedLabel: string;
  permissionHistoryLabel: string;
  permissionSendLabel: string;
  permissionViewLabel: string;
  recentDescription: string;
  recentEmpty: string;
  recentHeader: (shown: number, total: number) => string;
  recentLimitDescription: string;
  recentRoleAssistant: string;
  recentRoleUser: string;
  optionResumeIdDescription: string;
  optionTitleDescription: string;
  resumedThreadPrefix: string;
  renamedThreadPrefix: string;
  renameDescription: string;
  resumeDescription: string;
  resumeSelectionHint: string;
  shortIdLabel: string;
  startedThreadPrefix: string;
  statusLabel: string;
  switchedProjectPrefix: string;
  switchHint: string;
  threadIdLabel: string;
  threadCountLabel: string;
  threadListHeader: (shown: number, total: number) => string;
  threadMatchesHeader: (query: string, shown: number, total: number) => string;
  threadsDescription: string;
  titleLabel: string;
  unhideDescription: string;
  unhiddenThreadPrefix: string;
  unexpectedInteractionError: string;
  unpinDescription: string;
  unpinnedProjectPrefix: string;
  unpinnedThreadPrefix: string;
  untrustedPolicyDescription: string;
  useProjectDescription: string;
  workspaceLabel: string;
  neverPolicyDescription: string;
};

const EN_US_COPY: DiscordCopy = {
  activeThreadStillActive:
    "The current thread is still active. Use /coderelay interrupt before switching threads.",
  allowLabel: "Allow",
  approvalListHeader: (shown, total) => `Pending approvals (${shown}/${total}):`,
  approvalNotFound: (query) => `No pending approval matched "${query}".`,
  approvalRequested: (userId, summary) => `<@${userId}> approval requested:\n${summary}`,
  approvalSelectionHint:
    "Use /coderelay approve [id] or /coderelay deny [id]. If id is omitted, the newest pending request is used.",
  approvalExpired: "This approval request is no longer pending.",
  approveLatestDescription: "Leave empty to use the newest pending approval request",
  approvalNotOwner: "Only the original Discord session can approve or deny this request.",
  approvalUnsupported: "Unsupported approval action.",
  approvalsDescription: "List pending approval requests for this session",
  approvalsEmpty: "No pending approvals for this Discord session.",
  approved: "Approved.",
  approveDescription: "Approve a pending approval request",
  archiveDescription: "Archive a thread from resume/thread candidates",
  askDescription: "Send a prompt to the current CodeRelay thread",
  bridgeDescription: "Control the local CodeRelay bridge",
  continueDescription: "Ask Codex to continue the current thread",
  continuePrompt: "Continue the previous task. First briefly report the current status, then continue executing.",
  currentDescription: "Show the current thread for this session",
  currentMarker: " current",
  currentThreadPrefix: "Current thread:",
  denyLabel: "Deny",
  denyDescription: "Deny a pending approval request",
  denied: "Denied.",
  doctorDescription: "Run a deeper Discord and bridge diagnostics check",
  doctorAppServerLabel: "App-server",
  doctorApprovalSmoothingLabel: "Approval smoothing",
  doctorBindingLabel: "Session binding",
  doctorBindingReachabilityLabel: "Binding reachability",
  doctorBindingRestoredAtLabel: "Last restored",
  doctorBindingSourceLabel: "Restore source",
  doctorBindingUpdatedLabel: "Last bound",
  doctorCodexExecutableLabel: "Codex executable",
  doctorHeader: "CodeRelay doctor:",
  doctorReachabilityMissing: "missing",
  doctorReachabilityNone: "none",
  doctorReachabilityOk: "ok",
  doctorReachabilityUnavailable: "unavailable",
  doctorNoBinding: "none",
  doctorRestoredBinding: "restored",
  doctorResumedBinding: "resumed",
  doctorStartedBinding: "started",
  doctorLatestApprovalLabel: "Latest pending approval",
  doctorMessageIntakeLabel: "Mention/reply intake",
  doctorMessageIntakeNeedsPermissions: "needs permissions",
  doctorMessageIntakeReady: "ready",
  doctorMessageIntakeSlashOnly: "slash-only",
  doctorPortLabel: "Server port",
  doctorPermissionsLabel: "Channel permissions",
  doctorWorkspaceStatusLabel: "Default workspace",
  emptyResponse: "(empty response)",
  handoffDescription: "Show the current thread id and desktop resume command",
  handoffFallbackHint: "If `codex` is already on your PATH, this also works:",
  handoffHeader: "Desktop handoff:",
  handoffResumeLabel: "Resume from your computer with:",
  healthApprovalPolicyLabel: "Approval policy",
  healthChannelLabel: "Discord channel",
  healthCodexCommandLabel: "Codex command",
  healthCurrentThreadLabel: "Current thread",
  healthDescription: "Check CodeRelay bridge health",
  healthHeader: "CodeRelay health:",
  healthMessageModeLabel: "Message mode",
  healthNoCurrentThread: "no active thread",
  healthOk: "ok",
  healthPendingApprovalsLabel: "Pending approvals",
  healthThreadListLabel: "Thread list",
  healthUnavailable: (message) => `unavailable (${message})`,
  healthVisibleThreads: (count) => `ok (${count} visible threads)`,
  healthWorkspaceLabel: "Workspace",
  helpDescription: "Show CodeRelay help",
  helpHeader: "CodeRelay Discord commands:",
  helpLines: [
    "/coderelay ask prompt:<text> - send a prompt to the current thread",
    "@CodexBot <text> - send a prompt when DISCORD_MESSAGE_MODE enables mention mode",
    "/coderelay continue - continue the current thread",
    "/coderelay current - show the thread bound to this Discord session",
    "/coderelay handoff - show the current thread id and desktop resume command",
    "/coderelay health - check bridge health and Codex reachability",
    "/coderelay-doctor - run deeper Discord and bridge diagnostics",
    "/coderelay approvals - list pending approvals",
    "/coderelay approve [id] - approve the latest pending request or choose one by index/id prefix",
    "/coderelay deny [id] - deny the latest pending request or choose one by index/id prefix",
    "/coderelay progress - show detailed thread progress and approval state",
    "/coderelay policy - show the current approval policy",
    "/coderelay set-policy policy:<mode> - change the approval policy",
    "/coderelay projects [limit] - list projects discovered from recent threads",
    "/coderelay recent [limit] - show recent messages from the current thread",
    "/coderelay threads [limit] - list recent threads in the current workspace",
    "/coderelay use-project query:<name-or-path> - switch this session to another project",
    "/coderelay new [title] - start a new thread for this Discord session",
    "/coderelay rename title:<text> - rename the current thread",
    "/coderelay resume id:<query> - resume by index, id prefix, title, or workspace keyword",
    "/coderelay hide id:<query> - hide a thread from resume/thread candidates",
    "/coderelay unhide id:<query> - show a hidden thread again",
    "/coderelay pin target:<query> - pin a thread or project",
    "/coderelay unpin target:<query> - unpin a thread or project",
    "/coderelay interrupt - interrupt the active turn"
  ],
  hiddenMarker: " hidden",
  hiddenThreadPrefix: "Hidden thread.",
  hideDescription: "Hide a thread from resume/thread candidates",
  interruptDescription: "Interrupt the active turn",
  interruptSent: "Interrupt sent.",
  limitOptionDescription: "Maximum number of threads to show",
  multipleApprovalsMatched: (query) => `Multiple approvals matched "${query}".`,
  multiplePinTargetsMatched: (query) => `Multiple pin targets matched "${query}".`,
  multipleProjectsMatched: (query) =>
    `Multiple projects matched "${query}". Please use a longer name or path prefix.`,
  multipleThreadsMatched: (query) => `Multiple threads matched "${query}".`,
  newDescription: "Start a new thread",
  noActiveThread:
    "No active thread is bound to this Discord session yet. Use /coderelay ask or /coderelay new.",
  noChannelContext: "This interaction does not have a usable channel context.",
  noPinTargetMatched: (query) => `No thread or project matched "${query}".`,
  noProjectsFound: "No projects were discovered from recent threads.",
  noProjectMatched: (query) => `No project matched "${query}".`,
  noThreadsFound: "No threads found for the current workspace.",
  noThreadMatched: (query) => `No thread matched "${query}".`,
  notAllowedChannel: "This channel is not allowed to control CodeRelay.",
  onRequestPolicyDescription: "Recommended for local use. Safe operations are auto-approved, riskier actions still ask.",
  optionApprovalIdDescription: "Optional approval id, id prefix, or list index",
  optionAttachmentDescription: "Optional image or file attachment",
  optionPolicyDescription: "Approval policy to use: untrusted, on-request, or never",
  optionPinTargetDescription: "Thread id/title or project name/path",
  optionProjectQueryDescription: "Project name, path prefix, or list index",
  optionPromptDescription: "Prompt text to send",
  optionRenameTitleDescription: "New title for the current thread",
  optionThreadQueryDescription: "Thread id, id prefix, title/workspace keyword, or list index",
  thinkingMessage: "Thinking...",
  progressDescription: "Show current thread status and recent agent progress",
  progressLastEventLabel: "Last event",
  progressLatestApprovalLabel: "Latest approval",
  progressLastOutputLabel: "Last output",
  progressLastUserMessageLabel: "Last user message",
  progressNo: "no",
  progressNoActiveThreadStatus: "no active thread",
  progressNoLatestApproval: "No pending approval tracked.",
  progressNoActiveTurn: "No active turn.",
  progressNoLastEvent: "No events tracked yet.",
  progressNoLastOutput: "No agent output yet.",
  progressNoLastUserMessage: "No user message tracked yet.",
  progressNoRecentOutput: "No recent agent output yet.",
  progressPendingApprovalsLabel: "Pending approvals",
  progressRecentOutputLabel: "Recent agent output",
  progressThreadStatusLabel: "Thread status",
  progressTurnStartedLabel: "Turn started",
  progressWaitingApprovalLabel: "Waiting for approval",
  progressYes: "yes",
  pinDescription: "Pin a thread or project",
  pinnedMarker: " pinned",
  pinnedProjectPrefix: "Pinned project.",
  pinnedThreadPrefix: "Pinned thread.",
  pinSelectionHint: "Use /coderelay pin target:<thread-or-project> with a longer query.",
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
  projectPinnedMarker: " pinned",
  projectListHeader: (shown, total) => `Projects (${shown}/${total}):`,
  projectSwitchHint: "Use /coderelay use-project query:<name-or-path> to switch projects.",
  projectsDescription: "List projects discovered from recent threads",
  permissionAttachLabel: "attach",
  permissionEmbedLabel: "embed",
  permissionHistoryLabel: "history",
  permissionSendLabel: "send",
  permissionViewLabel: "view",
  recentDescription: "Show recent messages from the current thread",
  recentEmpty: "No recent messages were found for the current thread.",
  recentHeader: (shown, total) => `Recent messages (${shown}/${total}):`,
  recentLimitDescription: "Maximum number of messages to show",
  recentRoleAssistant: "Codex",
  recentRoleUser: "You",
  optionResumeIdDescription: "Thread id, id prefix, title/workspace keyword, or list index",
  optionTitleDescription: "Optional thread title",
  resumedThreadPrefix: "Resumed thread.",
  renamedThreadPrefix: "Renamed thread.",
  renameDescription: "Rename the current thread",
  resumeDescription: "Resume an existing thread",
  resumeSelectionHint: "Use /coderelay resume id:<index|title keyword|thread-id-prefix> to choose one.",
  shortIdLabel: "Short ID",
  startedThreadPrefix: "Started new thread.",
  statusLabel: "Status",
  switchedProjectPrefix: "Switched project.",
  switchHint: "Use /coderelay resume id:<index|title keyword|thread-id-prefix> to switch threads.",
  threadIdLabel: "Thread ID",
  threadCountLabel: "Threads",
  threadListHeader: (shown, total) => `Recent threads (${shown}/${total}):`,
  threadMatchesHeader: (query, shown, total) => `Thread matches for "${query}" (${shown}/${total}):`,
  threadsDescription: "List recent threads",
  titleLabel: "Title",
  unhideDescription: "Show a hidden thread in resume/thread candidates again",
  unhiddenThreadPrefix: "Unhidden thread.",
  unexpectedInteractionError: "CodeRelay hit an unexpected error while handling that interaction.",
  unpinDescription: "Unpin a thread or project",
  unpinnedProjectPrefix: "Unpinned project.",
  unpinnedThreadPrefix: "Unpinned thread.",
  untrustedPolicyDescription: "Most command and file actions require approval.",
  useProjectDescription: "Switch this session to another project/workspace",
  workspaceLabel: "Workspace",
  neverPolicyDescription: "Codex can proceed without asking for approval."
};

const ZH_CN_COPY: DiscordCopy = {
  activeThreadStillActive: "当前线程仍在运行中。切换线程前请先使用 /coderelay interrupt。",
  allowLabel: "允许",
  approvalListHeader: (shown, total) => `待审批请求（${shown}/${total}）：`,
  approvalNotFound: (query) => `没有找到匹配 "${query}" 的待审批请求。`,
  approvalRequested: (userId, summary) => `<@${userId}> 需要审批：\n${summary}`,
  approvalSelectionHint:
    "使用 /coderelay approve [id] 或 /coderelay deny [id]。如果不填 id，会默认处理最新的一条待审批请求。",
  approvalExpired: "这条审批请求已经不在待处理列表里了。",
  approveLatestDescription: "留空时默认使用最新的一条待审批请求",
  approvalNotOwner: "只有发起这次会话的 Discord 用户可以处理这条审批。",
  approvalUnsupported: "暂不支持这个审批动作。",
  approvalsDescription: "列出这个 session 的待审批请求",
  approvalsEmpty: "这个 Discord 会话当前没有待审批请求。",
  approved: "已批准。",
  approveDescription: "批准一条待审批请求",
  archiveDescription: "从 resume/线程候选里归档一条线程",
  askDescription: "向当前 CodeRelay 线程发送一条消息",
  bridgeDescription: "控制本地 CodeRelay bridge",
  continueDescription: "让 Codex 继续当前线程",
  continuePrompt: "继续刚才的任务。先简要汇报当前状态，然后继续执行。",
  currentDescription: "查看当前会话绑定的线程",
  currentMarker: " 当前",
  currentThreadPrefix: "当前线程：",
  denyLabel: "拒绝",
  denyDescription: "拒绝一条待审批请求",
  denied: "已拒绝。",
  doctorDescription: "做一次更深入的 Discord 和 bridge 诊断",
  doctorAppServerLabel: "App-server",
  doctorApprovalSmoothingLabel: "审批降噪",
  doctorBindingLabel: "当前会话绑定",
  doctorBindingReachabilityLabel: "当前绑定可达性",
  doctorBindingRestoredAtLabel: "最后恢复时间",
  doctorBindingSourceLabel: "恢复来源",
  doctorBindingUpdatedLabel: "最近绑定更新",
  doctorCodexExecutableLabel: "Codex 可执行文件",
  doctorHeader: "CodeRelay 深度诊断：",
  doctorReachabilityMissing: "缺失",
  doctorReachabilityNone: "无绑定",
  doctorReachabilityOk: "正常",
  doctorReachabilityUnavailable: "暂不可检查",
  doctorNoBinding: "未绑定",
  doctorRestoredBinding: "已从本地恢复",
  doctorResumedBinding: "通过恢复线程绑定",
  doctorStartedBinding: "通过新建线程绑定",
  doctorLatestApprovalLabel: "最新待审批",
  doctorMessageIntakeLabel: "普通消息接入",
  doctorMessageIntakeNeedsPermissions: "权限不足",
  doctorMessageIntakeReady: "已就绪",
  doctorMessageIntakeSlashOnly: "仅 slash 命令",
  doctorPortLabel: "服务端口",
  doctorPermissionsLabel: "频道权限",
  doctorWorkspaceStatusLabel: "默认工作区",
  emptyResponse: "（空回复）",
  handoffDescription: "显示当前线程 ID 和桌面端 resume 命令",
  handoffFallbackHint: "如果你的 PATH 里已经有 `codex`，这条命令也可以：",
  handoffHeader: "桌面接力：",
  handoffResumeLabel: "你可以在电脑上执行：",
  healthApprovalPolicyLabel: "审批策略",
  healthChannelLabel: "Discord 频道",
  healthCodexCommandLabel: "Codex 命令",
  healthCurrentThreadLabel: "当前线程",
  healthDescription: "检查 CodeRelay bridge 健康状态",
  healthHeader: "CodeRelay 健康状态：",
  healthMessageModeLabel: "消息模式",
  healthNoCurrentThread: "当前没有活动线程",
  healthOk: "正常",
  healthPendingApprovalsLabel: "待审批数",
  healthThreadListLabel: "线程列表",
  healthUnavailable: (message) => `不可用（${message}）`,
  healthVisibleThreads: (count) => `正常（${count} 条可见线程）`,
  healthWorkspaceLabel: "工作区",
  helpDescription: "显示 CodeRelay 帮助",
  helpHeader: "CodeRelay Discord 命令：",
  helpLines: [
    "/coderelay ask prompt:<text> - 向当前线程发送一条消息",
    "@CodexBot <text> - 当 DISCORD_MESSAGE_MODE 开启 mention 模式时，可直接发消息",
    "/coderelay continue - 继续当前线程",
    "/coderelay current - 查看这个 Discord 会话当前绑定的线程",
    "/coderelay handoff - 查看当前线程 ID 和桌面接力命令",
    "/coderelay health - 检查 bridge 健康状态和 Codex 可达性",
    "/coderelay-doctor - 做一次更深入的 Discord 和 bridge 诊断",
    "/coderelay approvals - 列出待审批请求",
    "/coderelay approve [id] - 默认批准最新待审批，也可按序号或 ID 前缀指定",
    "/coderelay deny [id] - 默认拒绝最新待审批，也可按序号或 ID 前缀指定",
    "/coderelay progress - 查看更详细的线程进度和审批状态",
    "/coderelay policy - 查看当前审批策略",
    "/coderelay set-policy policy:<mode> - 修改审批策略",
    "/coderelay projects [limit] - 列出最近线程里出现过的项目",
    "/coderelay recent [limit] - 查看当前线程最近的消息",
    "/coderelay threads [limit] - 列出当前工作区最近的线程",
    "/coderelay use-project query:<name-or-path> - 切换到另一个项目",
    "/coderelay new [title] - 为这个 Discord 会话新建线程",
    "/coderelay rename title:<text> - 重命名当前线程",
    "/coderelay resume id:<query> - 按序号、ID 前缀、标题或 workspace 关键字恢复线程",
    "/coderelay hide id:<query> - 从 resume/线程候选里隐藏一条线程",
    "/coderelay unhide id:<query> - 恢复显示一条隐藏线程",
    "/coderelay pin target:<query> - 置顶一条线程或一个项目",
    "/coderelay unpin target:<query> - 取消置顶一条线程或一个项目",
    "/coderelay interrupt - 中断当前运行中的回复"
  ],
  hiddenMarker: " 已隐藏",
  hiddenThreadPrefix: "已隐藏线程。",
  hideDescription: "从 resume/线程候选里隐藏一条线程",
  interruptDescription: "中断当前运行中的回复",
  interruptSent: "已发送中断请求。",
  limitOptionDescription: "最多显示多少条线程",
  multipleApprovalsMatched: (query) => `有多条审批请求匹配 "${query}"。`,
  multiplePinTargetsMatched: (query) => `有多个置顶目标匹配 "${query}"。`,
  multipleProjectsMatched: (query) => `有多个项目匹配 "${query}"，请提供更长的名称或路径前缀。`,
  multipleThreadsMatched: (query) => `有多条线程匹配 "${query}"。`,
  newDescription: "新建一条线程",
  noActiveThread: "这个 Discord 会话还没有绑定线程。先用 /coderelay ask 或 /coderelay new。",
  noChannelContext: "这次交互没有可用的频道上下文。",
  noPinTargetMatched: (query) => `没有找到匹配 "${query}" 的线程或项目。`,
  noProjectsFound: "最近线程里还没有可用的项目。",
  noProjectMatched: (query) => `没有找到匹配 "${query}" 的项目。`,
  noThreadsFound: "当前工作区下还没有线程。",
  noThreadMatched: (query) => `没有找到匹配 "${query}" 的线程。`,
  notAllowedChannel: "这个频道不在 CodeRelay 的允许列表里。",
  onRequestPolicyDescription: "推荐本地使用。安全操作自动放行，风险动作仍会请求审批。",
  optionApprovalIdDescription: "可选的审批 ID、ID 前缀或列表序号",
  optionAttachmentDescription: "可选的图片或文件附件",
  optionPolicyDescription: "审批策略：untrusted、on-request 或 never",
  optionPinTargetDescription: "线程 ID/标题，或项目名称/路径",
  optionProjectQueryDescription: "项目名称、路径前缀或列表序号",
  optionPromptDescription: "要发送给 Codex 的内容",
  optionRenameTitleDescription: "当前线程的新标题",
  optionThreadQueryDescription: "线程 ID、ID 前缀、标题/workspace 关键字或列表序号",
  thinkingMessage: "思考中...",
  progressDescription: "查看当前线程状态和最近进度",
  progressLastEventLabel: "最近事件",
  progressLatestApprovalLabel: "最新审批摘要",
  progressLastOutputLabel: "最近输出时间",
  progressLastUserMessageLabel: "最近用户消息",
  progressNo: "否",
  progressNoActiveThreadStatus: "当前没有活动线程",
  progressNoLatestApproval: "当前没有待审批摘要。",
  progressNoActiveTurn: "当前没有运行中的 turn。",
  progressNoLastEvent: "还没有记录到事件。",
  progressNoLastOutput: "还没有 agent 输出。",
  progressNoLastUserMessage: "还没有记录到用户消息。",
  progressNoRecentOutput: "还没有最近的 agent 输出。",
  progressPendingApprovalsLabel: "待审批数",
  progressRecentOutputLabel: "最近一段输出",
  progressThreadStatusLabel: "线程状态",
  progressTurnStartedLabel: "Turn 开始时间",
  progressWaitingApprovalLabel: "是否等待审批",
  progressYes: "是",
  pinDescription: "置顶一条线程或一个项目",
  pinnedMarker: " 已置顶",
  pinnedProjectPrefix: "已置顶项目。",
  pinnedThreadPrefix: "已置顶线程。",
  pinSelectionHint: "使用 /coderelay pin target:<线程或项目>，并提供更长的关键词。",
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
  projectPinnedMarker: " 已置顶",
  projectListHeader: (shown, total) => `项目列表（${shown}/${total}）：`,
  projectSwitchHint: "使用 /coderelay use-project query:<name-or-path> 切换项目。",
  projectsDescription: "列出最近线程里出现过的项目",
  permissionAttachLabel: "附件",
  permissionEmbedLabel: "嵌入",
  permissionHistoryLabel: "历史",
  permissionSendLabel: "发送",
  permissionViewLabel: "查看",
  recentDescription: "查看当前线程最近的消息",
  recentEmpty: "当前线程还没有可显示的最近消息。",
  recentHeader: (shown, total) => `最近消息（${shown}/${total}）：`,
  recentLimitDescription: "最多显示多少条消息",
  recentRoleAssistant: "Codex",
  recentRoleUser: "你",
  optionResumeIdDescription: "线程 ID、ID 前缀、标题/workspace 关键字或列表序号",
  optionTitleDescription: "可选的线程标题",
  resumedThreadPrefix: "已恢复线程。",
  renamedThreadPrefix: "已重命名线程。",
  renameDescription: "重命名当前线程",
  resumeDescription: "恢复一条已有线程",
  resumeSelectionHint: "使用 /coderelay resume id:<序号|标题关键字|线程 ID 前缀> 选择其中一条。",
  shortIdLabel: "短 ID",
  startedThreadPrefix: "已新建线程。",
  statusLabel: "状态",
  switchedProjectPrefix: "已切换项目。",
  switchHint: "使用 /coderelay resume id:<序号|标题关键字|线程 ID 前缀> 切换到其他线程。",
  threadIdLabel: "线程 ID",
  threadCountLabel: "线程数",
  threadListHeader: (shown, total) => `最近线程（${shown}/${total}）：`,
  threadMatchesHeader: (query, shown, total) => `匹配 "${query}" 的线程（${shown}/${total}）：`,
  threadsDescription: "列出最近的线程",
  titleLabel: "标题",
  unhideDescription: "让隐藏线程重新出现在 resume/线程候选里",
  unhiddenThreadPrefix: "已恢复显示线程。",
  unexpectedInteractionError: "CodeRelay 处理这次交互时发生了意外错误。",
  unpinDescription: "取消置顶一条线程或一个项目",
  unpinnedProjectPrefix: "已取消置顶项目。",
  unpinnedThreadPrefix: "已取消置顶线程。",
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

export function stripDiscordBotMention(content: string, botUserId: string): string {
  const mentionPattern = new RegExp(`<@!?${botUserId}>`, "g");
  return content.replace(mentionPattern, " ").replace(/\s+/g, " ").trim();
}

export function resolveDiscordMessagePrompt(input: {
  botUserId: string;
  content: string;
  mentionedBot: boolean;
  messageMode: DiscordMessageMode;
  repliedToBot: boolean;
}): string | null {
  if (input.messageMode === "off") {
    return null;
  }

  if (input.mentionedBot) {
    const stripped = stripDiscordBotMention(input.content, input.botUserId);
    return stripped || null;
  }

  if (input.messageMode === "mention-or-reply" && input.repliedToBot) {
    const prompt = input.content.trim();
    return prompt || null;
  }

  return null;
}

function messageMentionsCurrentBot(message: Message, botUserId: string): boolean {
  return (
    message.mentions.users.has(botUserId) ||
    message.content.includes(`<@${botUserId}>`) ||
    message.content.includes(`<@!${botUserId}>`)
  );
}

function isDiscordImageAttachment(input: { contentType?: string | null; name: string }): boolean {
  if (input.contentType?.startsWith("image/")) {
    return true;
  }

  return /\.(apng|avif|bmp|gif|heic|heif|jpe?g|png|svg|webp)$/i.test(input.name);
}

function toPromptAttachment(input: {
  contentType?: string | null;
  name: string;
  url: string;
}): PromptAttachment {
  return {
    contentType: input.contentType ?? undefined,
    kind: isDiscordImageAttachment(input) ? "image" : "file",
    name: input.name,
    url: input.url
  };
}

export function truncateDiscordText(text: string): string {
  return truncateDiscordTextWithFallback(text, EN_US_COPY.emptyResponse);
}

export function truncateDiscordTextWithFallback(text: string, emptyFallback: string): string {
  const trimmed = text.trim();
  const normalized = trimmed.length > 0 ? trimmed : emptyFallback;
  return normalized.length <= 2000 ? normalized : `${normalized.slice(0, 1997)}...`;
}

function appendDiscordChunk(
  chunks: string[],
  chunk: string,
  openFenceHeader: string | null
): string {
  if (!chunk) {
    return openFenceHeader ? `${openFenceHeader}\n` : "";
  }

  if (openFenceHeader) {
    chunks.push(`${chunk}\n\`\`\``);
    return `${openFenceHeader}\n`;
  }

  chunks.push(chunk);
  return "";
}

export function splitDiscordMessage(text: string, maxLength = 2000): string[] {
  const normalized = text.trim();
  if (!normalized) {
    return ["(empty response)"];
  }

  if (normalized.length <= maxLength) {
    return [normalized];
  }

  const lines = normalized.split("\n");
  const chunks: string[] = [];
  let current = "";
  let openFenceHeader: string | null = null;

  const pushLine = (line: string): void => {
    if (line.length === 0) {
      if (current.length + 1 > maxLength && current.length > 0) {
        current = appendDiscordChunk(chunks, current, openFenceHeader);
      }
      current += current.length > 0 ? "\n" : "";
      return;
    }

    let remaining = line;
    while (remaining.length > 0) {
      const suffix = current.length > 0 ? "\n" : "";
      const reserveForFence = openFenceHeader ? 4 : 0;
      const available = maxLength - current.length - suffix.length - reserveForFence;
      if (available <= 0) {
        current = appendDiscordChunk(chunks, current, openFenceHeader);
        continue;
      }

      if (remaining.length <= available) {
        current += `${suffix}${remaining}`;
        remaining = "";
        continue;
      }

      const slice = remaining.slice(0, available);
      current += `${suffix}${slice}`;
      remaining = remaining.slice(available);
      current = appendDiscordChunk(chunks, current, openFenceHeader);
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const isFenceLine = /^```/.test(trimmed);
    const pending = current.length > 0 ? `${current}\n${line}` : line;
    if (pending.length > maxLength && current.length > 0) {
      current = appendDiscordChunk(chunks, current, openFenceHeader);
    }

    pushLine(line);

    if (isFenceLine) {
      openFenceHeader = openFenceHeader ? null : trimmed;
    }
  }

  appendDiscordChunk(chunks, current, openFenceHeader);
  return chunks.filter(Boolean);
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

export function isDiscordDisallowedIntentsError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  return error.message.toLowerCase().includes("used disallowed intents");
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
    return formatDiscordThreadListItem(thread, index, marker, language);
  });

  return [
    copy.threadListHeader(Math.min(limit, threads.length), threads.length),
    ...items,
    copy.switchHint
  ].join("\n");
}

function workspaceBasename(workspace: string): string {
  return workspace.split(/[\\/]/).filter(Boolean).at(-1) ?? workspace;
}

function formatDiscordThreadListItem(
  thread: ThreadSummary,
  index: number,
  marker = "",
  language: DiscordUiLanguage = "en-US"
): string {
  const copy = getDiscordCopy(language);
  const pinnedMarker = thread.pinned ? copy.pinnedMarker : "";
  const hiddenMarker = thread.hidden ? copy.hiddenMarker : "";
  return `${index + 1}. ${thread.id.slice(0, 12)} [${thread.status}] ${thread.title}${pinnedMarker}${hiddenMarker}${marker}`;
}

export function formatDiscordThreadMatches(
  threads: ThreadSummary[],
  rawQuery: string,
  limit = 5,
  language: DiscordUiLanguage = "en-US"
): string {
  const copy = getDiscordCopy(language);
  if (threads.length === 0) {
    return copy.noThreadsFound;
  }

  const visibleThreads = threads.slice(0, limit);
  return [
    copy.threadMatchesHeader(rawQuery, visibleThreads.length, threads.length),
    ...visibleThreads.map((thread, index) => {
      return `${formatDiscordThreadListItem(thread, index, "", language)} (${workspaceBasename(thread.workspace)})`;
    }),
    copy.resumeSelectionHint
  ].join("\n");
}

function summarizeWorkspacePath(workspace: string): string {
  return workspace.length <= 140 ? workspace : `...${workspace.slice(-137)}`;
}

export function formatDiscordProjectList(
  projects: ProjectSummary[],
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
    const pinnedMarker = project.pinned ? copy.projectPinnedMarker : "";
    return [
      `${index + 1}. ${project.name}${pinnedMarker}${marker}`,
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
  const index = /^\d+$/.test(query) ? Number.parseInt(query, 10) : Number.NaN;

  if (Number.isInteger(index) && index >= 1 && index <= threads.length) {
    return [threads[index - 1]];
  }

  if (!query) {
    return [];
  }

  const idMatches = threads.filter((thread) => {
    const threadId = thread.id.toLowerCase();
    return threadId === query || threadId.startsWith(query);
  });

  if (idMatches.length > 0) {
    return idMatches;
  }

  const tokens = query.split(/\s+/).filter(Boolean);

  return threads.filter((thread) => {
    const searchableFields = [
      thread.id.toLowerCase(),
      thread.title.toLowerCase(),
      thread.workspace.toLowerCase(),
      workspaceBasename(thread.workspace).toLowerCase(),
      thread.status.toLowerCase()
    ];

    return tokens.every((token) => searchableFields.some((field) => field.includes(token)));
  });
}

export function resolveDiscordProjectSelection(
  projects: ProjectSummary[],
  rawQuery: string
): ProjectSummary[] {
  const query = rawQuery.trim().toLowerCase();
  const index = /^\d+$/.test(query) ? Number.parseInt(query, 10) : Number.NaN;

  if (Number.isInteger(index) && index >= 1 && index <= projects.length) {
    return [projects[index - 1]];
  }

  if (!query) {
    return [];
  }

  const tokens = query.split(/\s+/).filter(Boolean);

  return projects.filter((project) => {
    const searchableFields = [
      project.name.toLowerCase(),
      project.workspace.toLowerCase(),
      workspaceBasename(project.workspace).toLowerCase()
    ];

    return tokens.every((token) => searchableFields.some((field) => field.includes(token)));
  });
}

export type DiscordPinTarget =
  | {
      kind: "project";
      project: ProjectSummary;
    }
  | {
      kind: "thread";
      thread: ThreadSummary;
    };

export function resolveDiscordPinTargetSelection(
  threads: ThreadSummary[],
  projects: ProjectSummary[],
  rawQuery: string
): DiscordPinTarget[] {
  const query = rawQuery.trim();
  const normalizedQuery = query.toLowerCase();

  if (normalizedQuery.startsWith("thread:")) {
    return resolveDiscordThreadSelection(threads, query.slice("thread:".length)).map((thread) => ({
      kind: "thread",
      thread
    }));
  }

  if (normalizedQuery.startsWith("project:")) {
    return resolveDiscordProjectSelection(projects, query.slice("project:".length)).map((project) => ({
      kind: "project",
      project
    }));
  }

  return [
    ...resolveDiscordThreadSelection(threads, query).map((thread) => ({
      kind: "thread" as const,
      thread
    })),
    ...resolveDiscordProjectSelection(projects, query).map((project) => ({
      kind: "project" as const,
      project
    }))
  ];
}

export function formatDiscordResumeChoiceName(thread: ThreadSummary, index: number): string {
  const pinnedMarker = thread.pinned ? " [pinned]" : "";
  const hiddenMarker = thread.hidden ? " [hidden]" : "";
  const name = `${index + 1}. ${thread.title} [${thread.status}]${pinnedMarker}${hiddenMarker} ${thread.id.slice(0, 12)} ${workspaceBasename(thread.workspace)}`;
  return name.length <= 100 ? name : `${name.slice(0, 97)}...`;
}

function formatDiscordProjectChoiceName(project: ProjectSummary, index: number): string {
  const pinnedMarker = project.pinned ? " [pinned]" : "";
  const name = `${index + 1}. ${project.name}${pinnedMarker} ${summarizeWorkspacePath(project.workspace)}`;
  return name.length <= 100 ? name : `${name.slice(0, 97)}...`;
}

function formatDiscordPinTargetChoiceName(target: DiscordPinTarget, index: number): string {
  const name =
    target.kind === "thread"
      ? `Thread ${formatDiscordResumeChoiceName(target.thread, index)}`
      : `Project ${formatDiscordProjectChoiceName(target.project, index)}`;
  return name.length <= 100 ? name : `${name.slice(0, 97)}...`;
}

function formatDiscordPinTargetValue(target: DiscordPinTarget, projects: ProjectSummary[]): string {
  if (target.kind === "thread") {
    return `thread:${target.thread.id}`;
  }

  const projectIndex = projects.findIndex((project) => project.workspace === target.project.workspace);
  return projectIndex >= 0 ? `project:${projectIndex + 1}` : `project:${target.project.name.slice(0, 92)}`;
}

export function formatDiscordPinTargetMatches(
  targets: DiscordPinTarget[],
  rawQuery: string,
  limit = 5,
  language: DiscordUiLanguage = "en-US"
): string {
  const copy = getDiscordCopy(language);
  const visibleTargets = targets.slice(0, limit);
  return [
    copy.multiplePinTargetsMatched(rawQuery),
    ...visibleTargets.map((target, index) => {
      if (target.kind === "thread") {
        return `Thread ${formatDiscordThreadListItem(target.thread, index, "", language)} (${workspaceBasename(target.thread.workspace)})`;
      }

      return `Project ${index + 1}. ${target.project.name}${target.project.pinned ? copy.projectPinnedMarker : ""} (${workspaceBasename(target.project.workspace)})`;
    }),
    copy.pinSelectionHint
  ].join("\n");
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

function buildDiscordDisallowedIntentsMessage(messageMode: DiscordMessageMode): string {
  const base =
    "Discord rejected the requested gateway intents. Enable MESSAGE CONTENT INTENT for this bot in the Discord Developer Portal";
  if (messageMode === "off") {
    return `${base}, or review the bot's configured intents.`;
  }

  return `${base}, or set DISCORD_MESSAGE_MODE=off if you want slash-command-only mode.`;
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

function formatDiscordProgressTimestamp(
  timestamp: string | undefined,
  language: DiscordUiLanguage = "en-US"
): string {
  const copy = getDiscordCopy(language);
  if (!timestamp) {
    return copy.progressNoLastOutput;
  }

  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.valueOf())) {
    return timestamp;
  }

  return parsed.toLocaleString(language, {
    hour12: false
  });
}

function formatDiscordElapsedDuration(
  timestamp: string | undefined,
  language: DiscordUiLanguage = "en-US"
): string | null {
  if (!timestamp) {
    return null;
  }

  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.valueOf())) {
    return null;
  }

  const totalSeconds = Math.max(0, Math.floor((Date.now() - parsed.valueOf()) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (language === "zh-CN") {
    if (hours > 0) {
      return `${hours}小时${minutes}分`;
    }
    if (minutes > 0) {
      return `${minutes}分${seconds}秒`;
    }
    return `${seconds}秒`;
  }

  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }
  return `${seconds}s`;
}

function formatDiscordEventSummary(
  progress: SessionProgress,
  language: DiscordUiLanguage
): string {
  const copy = getDiscordCopy(language);
  if (!progress.lastEventType) {
    return copy.progressNoLastEvent;
  }

  const timestamp = progress.lastEventAt
    ? formatDiscordProgressTimestamp(progress.lastEventAt, language)
    : "";
  return timestamp ? `${progress.lastEventType} (${timestamp})` : progress.lastEventType;
}

function formatDiscordTurnStarted(progress: SessionProgress, language: DiscordUiLanguage): string {
  const copy = getDiscordCopy(language);
  if (!progress.turnStartedAt) {
    return copy.progressNoActiveTurn;
  }

  const elapsed = formatDiscordElapsedDuration(progress.turnStartedAt, language);
  const timestamp = formatDiscordProgressTimestamp(progress.turnStartedAt, language);
  return elapsed ? `${timestamp} (${elapsed})` : timestamp;
}

function formatDiscordLatestApproval(
  progress: SessionProgress,
  language: DiscordUiLanguage = "en-US"
): string {
  const copy = getDiscordCopy(language);
  if (!progress.latestPendingApprovalSummary) {
    return copy.progressNoLatestApproval;
  }

  const timestamp = progress.latestPendingApprovalAt
    ? formatDiscordProgressTimestamp(progress.latestPendingApprovalAt, language)
    : "";
  return timestamp
    ? `${progress.latestPendingApprovalSummary} (${timestamp})`
    : progress.latestPendingApprovalSummary;
}

export function buildDiscordProgressText(
  progress: SessionProgress,
  thread?: ThreadSummary | null,
  language: DiscordUiLanguage = "en-US"
): string {
  const copy = getDiscordCopy(language);
  return [
    `${copy.progressThreadStatusLabel}: ${thread?.status ?? copy.progressNoActiveThreadStatus}`,
    `${copy.progressWaitingApprovalLabel}: ${progress.waitingForApproval ? copy.progressYes : copy.progressNo}`,
    `${copy.progressPendingApprovalsLabel}: ${progress.pendingApprovalCount}`,
    `${copy.progressTurnStartedLabel}: ${formatDiscordTurnStarted(progress, language)}`,
    `${copy.progressLastEventLabel}: ${formatDiscordEventSummary(progress, language)}`,
    `${copy.progressLatestApprovalLabel}: ${formatDiscordLatestApproval(progress, language)}`,
    `${copy.progressLastUserMessageLabel}: ${progress.lastUserMessage || copy.progressNoLastUserMessage}`,
    `${copy.progressLastOutputLabel}: ${formatDiscordProgressTimestamp(progress.lastAgentOutputAt, language)}`,
    `${copy.progressRecentOutputLabel}: ${progress.recentAgentOutput || copy.progressNoRecentOutput}`
  ].join("\n");
}

type DiscordHealthSummary = {
  channelAllowed: boolean;
  codexCommand?: string;
  currentThread?: ThreadSummary | null;
  messageMode: DiscordMessageMode;
  pendingApprovalCount: number;
  policy: CodexApprovalPolicy;
  progress?: SessionProgress;
  threadCount?: number;
  threadListError?: string;
  workspace?: string;
  workspaceError?: string;
};

type DiscordDoctorSummary = DiscordHealthSummary & {
  appServerStatus?: string;
  approvalSmoothing?: string;
  bindingInfo?: SessionBindingInfo | null;
  bindingReachability?: SessionThreadReachability;
  codexExecutable?: string;
  messageIntakeStatus: string;
  permissionsSummary: string;
  portStatus?: string;
  workspaceStatus?: string;
};

export function buildDiscordHealthText(
  health: DiscordHealthSummary,
  language: DiscordUiLanguage = "en-US"
): string {
  const copy = getDiscordCopy(language);
  const workspace = health.workspaceError
    ? copy.healthUnavailable(health.workspaceError)
    : health.workspace ?? copy.healthUnavailable("unknown");
  const threadList = health.threadListError
    ? copy.healthUnavailable(health.threadListError)
    : copy.healthVisibleThreads(health.threadCount ?? 0);
  const currentThread = health.currentThread
    ? `${health.currentThread.id.slice(0, 12)} [${health.currentThread.status}] ${health.currentThread.title}`
    : copy.healthNoCurrentThread;

  return [
    copy.healthHeader,
    `${copy.healthChannelLabel}: ${health.channelAllowed ? copy.healthOk : copy.healthUnavailable("not allowed")}`,
    `${copy.healthCodexCommandLabel}: ${health.codexCommand?.trim() || "codex"}`,
    `${copy.healthWorkspaceLabel}: ${workspace}`,
    `${copy.healthCurrentThreadLabel}: ${currentThread}`,
    `${copy.healthMessageModeLabel}: ${health.messageMode}`,
    `${copy.healthApprovalPolicyLabel}: ${health.policy}`,
    `${copy.healthPendingApprovalsLabel}: ${health.pendingApprovalCount}`,
    `${copy.progressWaitingApprovalLabel}: ${health.progress?.waitingForApproval ? copy.progressYes : copy.progressNo}`,
    `${copy.healthThreadListLabel}: ${threadList}`
  ].join("\n");
}

export function buildDiscordDoctorText(
  doctor: DiscordDoctorSummary,
  language: DiscordUiLanguage = "en-US"
): string {
  const copy = getDiscordCopy(language);
  const healthText = buildDiscordHealthText(doctor, language);
  const bindingUpdate = formatDiscordBindingUpdate(doctor.bindingInfo, language);
  const bindingReachability = formatDiscordBindingReachability(
    doctor.bindingReachability,
    language
  );
  const bindingDetails = [
    `${copy.doctorBindingLabel}: ${formatDiscordBindingState(doctor.bindingInfo, language)}`,
    bindingReachability
      ? `${copy.doctorBindingReachabilityLabel}: ${bindingReachability}`
      : null,
    doctor.bindingInfo?.lastRestoredFrom
      ? `${copy.doctorBindingSourceLabel}: ${doctor.bindingInfo.lastRestoredFrom}`
      : null,
    doctor.bindingInfo?.lastRestoredAt
      ? `${copy.doctorBindingRestoredAtLabel}: ${formatDiscordApprovalTimestamp(doctor.bindingInfo.lastRestoredAt, language)}`
      : null,
    bindingUpdate ? `${copy.doctorBindingUpdatedLabel}: ${bindingUpdate}` : null
  ].filter((line): line is string => Boolean(line));

  return [
    copy.doctorHeader,
    ...healthText.split("\n").slice(1),
    ...bindingDetails,
    `${copy.doctorCodexExecutableLabel}: ${doctor.codexExecutable ?? copy.healthUnavailable("unknown")}`,
    `${copy.doctorAppServerLabel}: ${doctor.appServerStatus ?? copy.healthUnavailable("unknown")}`,
    `${copy.doctorWorkspaceStatusLabel}: ${doctor.workspaceStatus ?? copy.healthUnavailable("unknown")}`,
    `${copy.doctorPortLabel}: ${doctor.portStatus ?? copy.healthUnavailable("unknown")}`,
    `${copy.doctorApprovalSmoothingLabel}: ${doctor.approvalSmoothing ?? copy.healthUnavailable("unknown")}`,
    `${copy.doctorMessageIntakeLabel}: ${doctor.messageIntakeStatus}`,
    `${copy.doctorPermissionsLabel}: ${doctor.permissionsSummary}`,
    `${copy.doctorLatestApprovalLabel}: ${formatDiscordLatestApproval(doctor.progress ?? { pendingApprovalCount: 0, recentAgentOutput: "", waitingForApproval: false }, language)}`
  ].join("\n");
}

function summarizeDiscordApprovalText(text: string): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= 180) {
    return normalized;
  }

  return `${normalized.slice(0, 177)}...`;
}

function formatDiscordApprovalTimestamp(
  timestamp: string,
  language: DiscordUiLanguage = "en-US"
): string {
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.valueOf())) {
    return timestamp;
  }

  return parsed.toLocaleString(language, {
    hour12: false
  });
}

function formatDiscordBindingState(
  bindingInfo: SessionBindingInfo | null | undefined,
  language: DiscordUiLanguage = "en-US"
): string {
  const copy = getDiscordCopy(language);
  if (!bindingInfo) {
    return copy.doctorNoBinding;
  }

  switch (bindingInfo.currentSource) {
    case "restored":
      return copy.doctorRestoredBinding;
    case "resumed":
      return copy.doctorResumedBinding;
    case "started":
    default:
      return copy.doctorStartedBinding;
  }
}

function formatDiscordBindingUpdate(
  bindingInfo: SessionBindingInfo | null | undefined,
  language: DiscordUiLanguage = "en-US"
): string | null {
  if (!bindingInfo?.lastBoundAt && !bindingInfo?.lastBoundBy) {
    return null;
  }

  const copy = getDiscordCopy(language);
  const action =
    bindingInfo.lastBoundBy === "resumed"
      ? copy.doctorResumedBinding
      : bindingInfo.lastBoundBy === "started"
        ? copy.doctorStartedBinding
        : undefined;
  const timestamp = bindingInfo.lastBoundAt
    ? formatDiscordApprovalTimestamp(bindingInfo.lastBoundAt, language)
    : undefined;

  if (action && timestamp) {
    return `${action} @ ${timestamp}`;
  }

  return action ?? timestamp ?? null;
}

function formatDiscordBindingReachability(
  reachability: SessionThreadReachability | undefined,
  language: DiscordUiLanguage = "en-US"
): string | null {
  if (!reachability) {
    return null;
  }

  const copy = getDiscordCopy(language);
  const statusLabel =
    reachability.status === "ok"
      ? copy.doctorReachabilityOk
      : reachability.status === "missing"
        ? copy.doctorReachabilityMissing
        : reachability.status === "unavailable"
          ? copy.doctorReachabilityUnavailable
          : copy.doctorReachabilityNone;

  if (!reachability.message || reachability.message === "ok") {
    return statusLabel;
  }

  return `${statusLabel} (${reachability.message})`;
}

export function formatDiscordApprovalList(
  requests: ApprovalRequest[],
  limit = 5,
  language: DiscordUiLanguage = "en-US"
): string {
  const copy = getDiscordCopy(language);
  if (requests.length === 0) {
    return copy.approvalsEmpty;
  }

  const visibleRequests = requests.slice(0, limit);
  return [
    copy.approvalListHeader(visibleRequests.length, requests.length),
    ...visibleRequests.map((request, index) => {
      return [
        `${index + 1}. ${request.id.slice(0, 8)}`,
        `${formatDiscordApprovalTimestamp(request.createdAt, language)} - ${summarizeDiscordApprovalText(request.summary)}`
      ].join(" ");
    }),
    copy.approvalSelectionHint
  ].join("\n");
}

export function resolveDiscordApprovalSelection(
  requests: ApprovalRequest[],
  rawQuery: string
): ApprovalRequest[] {
  const query = rawQuery.trim().toLowerCase();
  const index = /^\d+$/.test(query) ? Number.parseInt(query, 10) : Number.NaN;

  if (Number.isInteger(index) && index >= 1 && index <= requests.length) {
    return [requests[index - 1]];
  }

  if (!query) {
    return [];
  }

  return requests.filter((request) => {
    const requestId = request.id.toLowerCase();
    return requestId === query || requestId.startsWith(query);
  });
}

export function formatDiscordApprovalChoiceName(request: ApprovalRequest, index: number): string {
  const name = `${index + 1}. ${request.id.slice(0, 8)} ${summarizeDiscordApprovalText(request.summary)}`;
  return name.length <= 100 ? name : `${name.slice(0, 97)}...`;
}

function formatDiscordPermissionSummary(
  permissions: {
    attach: boolean;
    embed: boolean;
    history: boolean;
    send: boolean;
    view: boolean;
  },
  language: DiscordUiLanguage = "en-US"
): string {
  const copy = getDiscordCopy(language);
  const yes = copy.progressYes;
  const no = copy.progressNo;
  return [
    `${copy.permissionViewLabel}=${permissions.view ? yes : no}`,
    `${copy.permissionSendLabel}=${permissions.send ? yes : no}`,
    `${copy.permissionHistoryLabel}=${permissions.history ? yes : no}`,
    `${copy.permissionAttachLabel}=${permissions.attach ? yes : no}`,
    `${copy.permissionEmbedLabel}=${permissions.embed ? yes : no}`
  ].join(" ");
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
          .addAttachmentOption((option) =>
            option
              .setName("attachment")
              .setDescription(copy.optionAttachmentDescription)
              .setRequired(false)
          )
      )
      .addSubcommand((subcommand) =>
        subcommand.setName("continue").setDescription(copy.continueDescription)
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
        subcommand
          .setName("health")
          .setDescription(copy.healthDescription)
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName("progress")
          .setDescription(copy.progressDescription)
      )
      .addSubcommand((subcommand) =>
        subcommand.setName("approvals").setDescription(copy.approvalsDescription)
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName("approve")
          .setDescription(copy.approveDescription)
          .addStringOption((option) =>
            option
              .setName("id")
              .setDescription(`${copy.optionApprovalIdDescription}. ${copy.approveLatestDescription}`)
              .setRequired(false)
              .setAutocomplete(true)
          )
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName("deny")
          .setDescription(copy.denyDescription)
          .addStringOption((option) =>
            option
              .setName("id")
              .setDescription(`${copy.optionApprovalIdDescription}. ${copy.approveLatestDescription}`)
              .setRequired(false)
              .setAutocomplete(true)
          )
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
          .setName("rename")
          .setDescription(copy.renameDescription)
          .addStringOption((option) =>
            option
              .setName("title")
              .setDescription(copy.optionRenameTitleDescription)
              .setRequired(true)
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
              .setAutocomplete(true)
          )
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName("hide")
          .setDescription(copy.hideDescription)
          .addStringOption((option) =>
            option
              .setName("id")
              .setDescription(copy.optionThreadQueryDescription)
              .setRequired(true)
              .setAutocomplete(true)
          )
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName("archive")
          .setDescription(copy.archiveDescription)
          .addStringOption((option) =>
            option
              .setName("id")
              .setDescription(copy.optionThreadQueryDescription)
              .setRequired(true)
              .setAutocomplete(true)
          )
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName("unhide")
          .setDescription(copy.unhideDescription)
          .addStringOption((option) =>
            option
              .setName("id")
              .setDescription(copy.optionThreadQueryDescription)
              .setRequired(true)
              .setAutocomplete(true)
          )
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName("pin")
          .setDescription(copy.pinDescription)
          .addStringOption((option) =>
            option
              .setName("target")
              .setDescription(copy.optionPinTargetDescription)
              .setRequired(true)
              .setAutocomplete(true)
          )
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName("unpin")
          .setDescription(copy.unpinDescription)
          .addStringOption((option) =>
            option
              .setName("target")
              .setDescription(copy.optionPinTargetDescription)
              .setRequired(true)
              .setAutocomplete(true)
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
      .toJSON(),
    new SlashCommandBuilder()
      .setName("coderelay-doctor")
      .setDescription(copy.doctorDescription)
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

  private readonly approvalSessionByRequestId = new Map<string, string>();
  private readonly client: Client;
  private readonly outboundMessages = new Map<string, OutboundMessageState>();
  private readonly sessionContexts = new Map<string, SessionContext>();

  constructor(private readonly deps: DiscordChannelAdapterConfig) {
    const intents = [GatewayIntentBits.Guilds, GatewayIntentBits.DirectMessages];
    if ((deps.messageMode ?? "off") !== "off") {
      intents.push(GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent);
    }

    this.client =
      deps.client ??
      new Client({
        intents,
        partials: [Partials.Channel]
      });
  }

  private get language(): DiscordUiLanguage {
    return this.deps.uiLanguage ?? "en-US";
  }

  private get copy(): DiscordCopy {
    return getDiscordCopy(this.language);
  }

  private get messageMode(): DiscordMessageMode {
    return this.deps.messageMode ?? "off";
  }

  private truncateText(text: string): string {
    return truncateDiscordTextWithFallback(text, this.copy.emptyResponse);
  }

  private async sendLongContent(
    send: (payload: {
      components?: ActionRowBuilder<ButtonBuilder>[];
      content: string;
    }) => Promise<unknown>,
    content: string,
    components?: ActionRowBuilder<ButtonBuilder>[]
  ): Promise<void> {
    const chunks = splitDiscordMessage(content);
    for (const [index, chunk] of chunks.entries()) {
      await send({
        components: index === 0 ? components : undefined,
        content: chunk
      });
    }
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
        if (interaction.isAutocomplete()) {
          await this.handleAutocomplete(interaction);
          return;
        }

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

    this.client.on(Events.MessageCreate, async (message) => {
      try {
        await this.handleMessageCreate(message);
      } catch (error) {
        console.error("[Discord] message handling failed");
        console.error(error);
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
        if (isDiscordDisallowedIntentsError(error)) {
          throw new Error(buildDiscordDisallowedIntentsMessage(this.messageMode));
        }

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

  private async handleAutocomplete(interaction: AutocompleteInteraction): Promise<void> {
    if (interaction.commandName !== "coderelay") {
      return;
    }

    const subcommand = interaction.options.getSubcommand(false);
    if (
      ![
        "approve",
        "archive",
        "deny",
        "hide",
        "pin",
        "resume",
        "unhide",
        "unpin"
      ].includes(subcommand ?? "")
    ) {
      await interaction.respond([]);
      return;
    }

    const channelId = interaction.channelId;
    if (!channelId || !this.isAllowedChannel(channelId)) {
      await interaction.respond([]);
      return;
    }

    const sessionId = buildDiscordSessionId(channelId, interaction.user.id);
    const query = String(interaction.options.getFocused() ?? "").trim();
    if (subcommand === "approve" || subcommand === "deny") {
      const approvals = this.deps.runtime.listApprovals(sessionId);
      const matches = query ? resolveDiscordApprovalSelection(approvals, query) : approvals;
      await interaction.respond(
        matches.slice(0, 25).map((request) => {
          const index = Math.max(approvals.indexOf(request), 0);
          return {
            name: formatDiscordApprovalChoiceName(request, index),
            value: request.id
          };
        })
      );
      return;
    }

    if (subcommand === "pin" || subcommand === "unpin") {
      const [allThreads, allProjects] = await Promise.all([
        this.deps.runtime.listThreads(sessionId),
        this.deps.runtime.listProjects(sessionId, 20)
      ]);
      const threads = subcommand === "unpin" ? allThreads.filter((thread) => thread.pinned) : allThreads;
      const projects = subcommand === "unpin" ? allProjects.filter((project) => project.pinned) : allProjects;
      const targets: DiscordPinTarget[] = [
        ...threads.map((thread) => ({
          kind: "thread" as const,
          thread
        })),
        ...projects.map((project) => ({
          kind: "project" as const,
          project
        }))
      ];
      const matches = query ? resolveDiscordPinTargetSelection(threads, projects, query) : targets;

      await interaction.respond(
        matches.slice(0, 25).map((target) => {
          const index = Math.max(targets.findIndex((candidate) => {
            if (candidate.kind !== target.kind) {
              return false;
            }

            return target.kind === "thread"
              ? candidate.kind === "thread" && candidate.thread.id === target.thread.id
              : candidate.kind === "project" && candidate.project.workspace === target.project.workspace;
          }), 0);
          return {
            name: formatDiscordPinTargetChoiceName(target, index),
            value: formatDiscordPinTargetValue(target, projects)
          };
        })
      );
      return;
    }

    const threads =
      subcommand === "unhide"
        ? await this.deps.runtime.listHiddenThreads(sessionId)
        : await this.deps.runtime.listThreads(sessionId);
    const matches = query ? resolveDiscordThreadSelection(threads, query) : threads;

    await interaction.respond(
      matches.slice(0, 25).map((thread) => {
        const index = Math.max(threads.indexOf(thread), 0);
        return {
          name: formatDiscordResumeChoiceName(thread, index),
          value: thread.id
        };
      })
    );
  }

  private async handleChatInput(interaction: ChatInputCommandInteraction): Promise<void> {
    if (interaction.commandName === "coderelay-doctor") {
      await this.handleDoctor(interaction);
      return;
    }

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
        await this.sendLongContent(
          async (payload) => {
            await interaction.followUp(payload);
          },
          content,
          components
        );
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
      case "continue":
        await this.handleContinue(interaction, sessionId);
        return;
      case "current":
        await this.handleCurrent(interaction, sessionId);
        return;
      case "handoff":
        await this.handleHandoff(interaction, sessionId);
        return;
      case "health":
        await this.handleHealth(interaction, sessionId);
        return;
      case "progress":
        await this.handleProgress(interaction, sessionId);
        return;
      case "approvals":
        await this.handleApprovals(interaction, sessionId);
        return;
      case "approve":
        await this.handleApprovalDecision(interaction, sessionId, "allow");
        return;
      case "deny":
        await this.handleApprovalDecision(interaction, sessionId, "deny");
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
      case "rename":
        await this.handleRename(interaction, sessionId);
        return;
      case "resume":
        await this.handleResume(interaction, sessionId);
        return;
      case "hide":
      case "archive":
        await this.handleThreadVisibility(interaction, sessionId, true);
        return;
      case "unhide":
        await this.handleThreadVisibility(interaction, sessionId, false);
        return;
      case "pin":
        await this.handlePinTarget(interaction, sessionId, true);
        return;
      case "unpin":
        await this.handlePinTarget(interaction, sessionId, false);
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
    const attachment = interaction.options.getAttachment("attachment");
    await this.handlePrompt(
      interaction,
      sessionId,
      prompt,
      attachment ? [toPromptAttachment(attachment)] : []
    );
  }

  private async handleContinue(interaction: ChatInputCommandInteraction, sessionId: string): Promise<void> {
    const thread = await this.deps.runtime.getCurrentThread(sessionId);
    if (!thread) {
      await safeReplyWithLanguage(interaction, this.copy.noActiveThread, this.language);
      return;
    }

    await this.handlePrompt(interaction, sessionId, this.copy.continuePrompt, [], async (input) => {
      await this.deps.runtime.continueThread(input.channel, input.sessionId, input.text);
    });
  }

  private async handlePrompt(
    interaction: ChatInputCommandInteraction,
    sessionId: string,
    prompt: string,
    attachments: PromptAttachment[] = [],
    sendPrompt: (input: {
      attachments?: PromptAttachment[];
      channel: ChannelKind;
      sessionId: string;
      text: string;
    }) => Promise<void> =
      async (input) => {
        await this.deps.runtime.handleIncomingMessage(input);
      }
  ): Promise<void> {
    await interaction.deferReply();

    this.sessionContexts.set(sessionId, {
      channelId: interaction.channelId,
      send: async (content, components) => {
        await this.sendLongContent(
          async (payload) => {
            await interaction.followUp(payload);
          },
          content,
          components
        );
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
      await sendPrompt({
        attachments,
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

  private async handleMessageCreate(message: Message): Promise<void> {
    if (this.messageMode === "off") {
      return;
    }

    if (!message.channelId || !this.isAllowedChannel(message.channelId)) {
      return;
    }

    if (message.author.bot || message.webhookId) {
      return;
    }

    const botUserId = this.client.user?.id;
    if (!botUserId) {
      return;
    }

    const repliedToBot = await this.isReplyToCurrentBot(message, botUserId);
    const mentionedBot = messageMentionsCurrentBot(message, botUserId);
    const addressedToBot = mentionedBot || (this.messageMode === "mention-or-reply" && repliedToBot);
    const attachments = Array.from(message.attachments.values()).map((attachment) =>
      toPromptAttachment(attachment)
    );
    const prompt = resolveDiscordMessagePrompt({
      botUserId,
      content: message.content,
      mentionedBot,
      messageMode: this.messageMode,
      repliedToBot
    });
    if (!prompt && (!addressedToBot || attachments.length === 0)) {
      return;
    }

    const sessionId = buildDiscordSessionId(message.channelId, message.author.id);
    this.sessionContexts.set(sessionId, {
      channelId: message.channelId,
      send: async (content, components) => {
        await this.sendLongContent(
          async (payload) => {
            await message.reply(payload);
          },
          content,
          components
        );
      },
      userId: message.author.id
    });

    await this.handleMessagePrompt(message, sessionId, prompt ?? "", attachments);
  }

  private async isReplyToCurrentBot(message: Message, botUserId: string): Promise<boolean> {
    if (message.mentions.repliedUser?.id === botUserId) {
      return true;
    }

    if (!message.reference?.messageId) {
      return false;
    }

    try {
      const referencedMessage = await message.fetchReference();
      return referencedMessage.author.id === botUserId;
    } catch {
      return false;
    }
  }

  private async handleMessagePrompt(
    message: Message,
    sessionId: string,
    prompt: string,
    attachments: PromptAttachment[] = [],
    sendPrompt: (input: {
      attachments?: PromptAttachment[];
      channel: ChannelKind;
      sessionId: string;
      text: string;
    }) => Promise<void> =
      async (input) => {
        await this.deps.runtime.handleIncomingMessage(input);
      }
  ): Promise<void> {
    this.resetOutboundState(sessionId);
    const typingChannel =
      "sendTyping" in message.channel && typeof message.channel.sendTyping === "function"
        ? (message.channel as { sendTyping(): Promise<void> })
        : null;

    const placeholder = await message.reply({
      content: this.truncateText(this.copy.thinkingMessage)
    });
    this.outboundMessages.set(sessionId, {
      buffer: "",
      sendTyping: typingChannel
        ? async () => {
            await typingChannel.sendTyping();
          }
        : undefined,
      update: async (content) => {
        await placeholder.edit(this.truncateText(content));
      }
    });
    this.startTypingHeartbeat(sessionId);

    try {
      await sendPrompt({
        attachments,
        channel: this.kind,
        sessionId,
        text: prompt
      });
    } catch (error) {
      this.resetOutboundState(sessionId);
      const errorMessage = error instanceof Error ? error.message : "Unknown error";
      await placeholder.edit(this.truncateText(`[CodeRelay error] ${errorMessage}`));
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

  private async handleHealth(interaction: ChatInputCommandInteraction, sessionId: string): Promise<void> {
    const pendingApprovalCount = this.deps.runtime.listApprovals(sessionId).length;
    const policy = this.deps.runtime.getApprovalPolicy();
    const [workspaceResult, threadResult, progressResult, threadsResult] = await Promise.allSettled([
      this.deps.runtime.getCurrentWorkspace(sessionId),
      this.deps.runtime.getCurrentThread(sessionId),
      this.deps.runtime.getProgress(sessionId),
      this.deps.runtime.listThreads(sessionId)
    ]);

    await safeReplyWithLanguage(
      interaction,
      buildDiscordHealthText(
        {
          channelAllowed: this.isAllowedChannel(interaction.channelId),
          codexCommand: this.deps.codexCommand,
          currentThread: threadResult.status === "fulfilled" ? threadResult.value : null,
          messageMode: this.messageMode,
          pendingApprovalCount,
          policy,
          progress: progressResult.status === "fulfilled" ? progressResult.value : undefined,
          threadCount: threadsResult.status === "fulfilled" ? threadsResult.value.length : undefined,
          threadListError:
            threadsResult.status === "rejected" ? summarizeDiscordStartupError(threadsResult.reason) : undefined,
          workspace: workspaceResult.status === "fulfilled" ? workspaceResult.value : undefined,
          workspaceError:
            workspaceResult.status === "rejected" ? summarizeDiscordStartupError(workspaceResult.reason) : undefined
        },
        this.language
      ),
      this.language
    );
  }

  private async handleDoctor(interaction: ChatInputCommandInteraction): Promise<void> {
    const channelId = interaction.channelId;
    if (!channelId) {
      await safeReplyWithLanguage(interaction, this.copy.noChannelContext, this.language);
      return;
    }

    const sessionId = buildDiscordSessionId(channelId, interaction.user.id);
    const channelAllowed = this.isAllowedChannel(channelId);
    const pendingApprovalCount = channelAllowed ? this.deps.runtime.listApprovals(sessionId).length : 0;
    const policy = this.deps.runtime.getApprovalPolicy();
    const permissionSummary = await this.inspectChannelPermissions(channelId);
    const doctorChecks = this.deps.doctorChecks ? await this.deps.doctorChecks() : undefined;

    let currentThread: ThreadSummary | null = null;
    let bindingInfo: SessionBindingInfo | null | undefined;
    let bindingReachability: SessionThreadReachability | undefined;
    let progress: SessionProgress | undefined;
    let threadCount: number | undefined;
    let threadListError: string | undefined;
    let workspace: string | undefined;
    let workspaceError: string | undefined;

    if (channelAllowed) {
      const [workspaceResult, threadResult, bindingResult, reachabilityResult, progressResult, threadsResult] =
        await Promise.allSettled([
        this.deps.runtime.getCurrentWorkspace(sessionId),
        this.deps.runtime.getCurrentThread(sessionId),
        this.deps.runtime.getSessionBindingInfo(sessionId),
        this.deps.runtime.getSessionThreadReachability(sessionId),
        this.deps.runtime.getProgress(sessionId),
        this.deps.runtime.listThreads(sessionId)
      ]);

      currentThread = threadResult.status === "fulfilled" ? threadResult.value : null;
      bindingInfo = bindingResult.status === "fulfilled" ? bindingResult.value : undefined;
      bindingReachability =
        reachabilityResult.status === "fulfilled" ? reachabilityResult.value : undefined;
      progress = progressResult.status === "fulfilled" ? progressResult.value : undefined;
      threadCount = threadsResult.status === "fulfilled" ? threadsResult.value.length : undefined;
      threadListError =
        threadsResult.status === "rejected"
          ? summarizeDiscordStartupError(threadsResult.reason)
          : undefined;
      workspace = workspaceResult.status === "fulfilled" ? workspaceResult.value : undefined;
      workspaceError =
        workspaceResult.status === "rejected"
          ? summarizeDiscordStartupError(workspaceResult.reason)
          : undefined;
    } else {
      workspaceError = this.copy.notAllowedChannel;
      threadListError = this.copy.notAllowedChannel;
    }

    await safeReplyWithLanguage(
      interaction,
      buildDiscordDoctorText(
        {
          channelAllowed,
          codexCommand: this.deps.codexCommand,
          currentThread,
          appServerStatus: doctorChecks?.appServerStatus,
          approvalSmoothing: doctorChecks?.approvalSmoothing,
          bindingInfo,
          bindingReachability,
          codexExecutable: doctorChecks?.codexExecutable,
          messageIntakeStatus:
            this.messageMode === "off"
              ? this.copy.doctorMessageIntakeSlashOnly
              : permissionSummary.ready
                ? this.copy.doctorMessageIntakeReady
                : this.copy.doctorMessageIntakeNeedsPermissions,
          messageMode: this.messageMode,
          pendingApprovalCount,
          permissionsSummary: permissionSummary.summary,
          policy,
          portStatus: doctorChecks?.portStatus,
          progress,
          threadCount,
          threadListError,
          workspace,
          workspaceError,
          workspaceStatus: doctorChecks?.workspaceStatus
        },
        this.language
      ),
      this.language
    );
  }

  private async handleProgress(interaction: ChatInputCommandInteraction, sessionId: string): Promise<void> {
    const [thread, progress] = await Promise.all([
      this.deps.runtime.getCurrentThread(sessionId),
      this.deps.runtime.getProgress(sessionId)
    ]);

    await safeReplyWithLanguage(
      interaction,
      buildDiscordProgressText(progress, thread, this.language),
      this.language
    );
  }

  private async handleApprovals(interaction: ChatInputCommandInteraction, sessionId: string): Promise<void> {
    const approvals = this.deps.runtime.listApprovals(sessionId);
    await safeReplyWithLanguage(
      interaction,
      formatDiscordApprovalList(approvals, 10, this.language),
      this.language
    );
  }

  private async handleApprovalDecision(
    interaction: ChatInputCommandInteraction,
    sessionId: string,
    decision: ApprovalDecision
  ): Promise<void> {
    const approvals = this.deps.runtime.listApprovals(sessionId);
    const rawQuery = interaction.options.getString("id")?.trim();
    const matches = rawQuery
      ? resolveDiscordApprovalSelection(approvals, rawQuery)
      : approvals.length > 0
        ? [approvals[approvals.length - 1]]
        : [];

    if (matches.length === 0) {
      await safeReplyWithLanguage(
        interaction,
        rawQuery ? this.copy.approvalNotFound(rawQuery) : this.copy.approvalsEmpty,
        this.language
      );
      return;
    }

    if (matches.length > 1) {
      await safeReplyWithLanguage(
        interaction,
        [
          this.copy.multipleApprovalsMatched(rawQuery ?? ""),
          formatDiscordApprovalList(matches, 5, this.language)
        ].join("\n"),
        this.language
      );
      return;
    }

    await this.deps.runtime.respondApproval(matches[0].id, decision);
    await safeReplyWithLanguage(
      interaction,
      decision === "allow" ? this.copy.approved : this.copy.denied,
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

  private async handleRename(interaction: ChatInputCommandInteraction, sessionId: string): Promise<void> {
    const title = interaction.options.getString("title", true).trim();
    const thread = await this.deps.runtime.renameThread(sessionId, title);
    await safeReplyWithLanguage(
      interaction,
      thread
        ? `${this.copy.renamedThreadPrefix}\n${formatDiscordThreadSummary(thread, this.language)}`
        : this.copy.noActiveThread,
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
      await safeReplyWithLanguage(
        interaction,
        [
          this.copy.multipleThreadsMatched(rawQuery),
          formatDiscordThreadMatches(matches, rawQuery, 5, this.language)
        ].join("\n"),
        this.language
      );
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

  private async handleThreadVisibility(
    interaction: ChatInputCommandInteraction,
    sessionId: string,
    hidden: boolean
  ): Promise<void> {
    const rawQuery = interaction.options.getString("id", true).trim();
    const threads = hidden
      ? await this.deps.runtime.listThreads(sessionId)
      : await this.deps.runtime.listHiddenThreads(sessionId);
    const matches = resolveDiscordThreadSelection(threads, rawQuery);

    if (matches.length === 0) {
      await safeReplyWithLanguage(interaction, this.copy.noThreadMatched(rawQuery), this.language);
      return;
    }

    if (matches.length > 1) {
      await safeReplyWithLanguage(
        interaction,
        [
          this.copy.multipleThreadsMatched(rawQuery),
          formatDiscordThreadMatches(matches, rawQuery, 5, this.language)
        ].join("\n"),
        this.language
      );
      return;
    }

    const thread = await this.deps.runtime.setThreadHidden(sessionId, matches[0].id, hidden);
    await safeReplyWithLanguage(
      interaction,
      thread
        ? `${hidden ? this.copy.hiddenThreadPrefix : this.copy.unhiddenThreadPrefix}\n${formatDiscordThreadSummary(thread, this.language)}`
        : this.copy.noThreadMatched(rawQuery),
      this.language
    );
  }

  private async handlePinTarget(
    interaction: ChatInputCommandInteraction,
    sessionId: string,
    pinned: boolean
  ): Promise<void> {
    const rawQuery = interaction.options.getString("target", true).trim();
    const [threads, projects] = await Promise.all([
      this.deps.runtime.listThreads(sessionId),
      this.deps.runtime.listProjects(sessionId, 20)
    ]);
    const matches = resolveDiscordPinTargetSelection(threads, projects, rawQuery);

    if (matches.length === 0) {
      await safeReplyWithLanguage(interaction, this.copy.noPinTargetMatched(rawQuery), this.language);
      return;
    }

    if (matches.length > 1) {
      await safeReplyWithLanguage(
        interaction,
        formatDiscordPinTargetMatches(matches, rawQuery, 5, this.language),
        this.language
      );
      return;
    }

    const [target] = matches;
    if (target.kind === "thread") {
      const thread = await this.deps.runtime.setThreadPinned(sessionId, target.thread.id, pinned);
      await safeReplyWithLanguage(
        interaction,
        thread
          ? `${pinned ? this.copy.pinnedThreadPrefix : this.copy.unpinnedThreadPrefix}\n${formatDiscordThreadSummary(thread, this.language)}`
          : this.copy.noThreadMatched(rawQuery),
        this.language
      );
      return;
    }

    const project = await this.deps.runtime.setProjectPinned(
      sessionId,
      target.project.workspace,
      pinned
    );
    await safeReplyWithLanguage(
      interaction,
      [
        pinned ? this.copy.pinnedProjectPrefix : this.copy.unpinnedProjectPrefix,
        `${this.copy.titleLabel}: ${project.name}`,
        `${this.copy.workspaceLabel}: ${project.workspace}`
      ].join("\n"),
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
    const ownerSessionId = this.approvalSessionByRequestId.get(requestId);
    if (!ownerSessionId) {
      await safeReplyWithLanguage(interaction, this.copy.approvalExpired, this.language);
      return;
    }

    const sessionId = buildDiscordSessionId(interaction.channelId, interaction.user.id);
    if (sessionId !== ownerSessionId) {
      await safeReplyWithLanguage(interaction, this.copy.approvalNotOwner, this.language);
      return;
    }

    if (!this.deps.runtime.listApprovals(ownerSessionId).some((request) => request.id === requestId)) {
      this.approvalSessionByRequestId.delete(requestId);
      await safeReplyWithLanguage(interaction, this.copy.approvalExpired, this.language);
      return;
    }

    await this.deps.runtime.respondApproval(requestId, decision);
    this.approvalSessionByRequestId.delete(requestId);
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
      case "approval.resolved":
        this.approvalSessionByRequestId.delete(event.requestId);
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

    if (state.typingTimer) {
      clearInterval(state.typingTimer);
      state.typingTimer = undefined;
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

  private async inspectChannelPermissions(channelId: string): Promise<{
    ready: boolean;
    summary: string;
  }> {
    try {
      const channel = await this.client.channels.fetch(channelId);
      if (!channel || !("permissionsFor" in channel) || typeof channel.permissionsFor !== "function") {
        return {
          ready: false,
          summary: this.copy.healthUnavailable("permission inspection unavailable")
        };
      }

      if (!this.client.user) {
        return {
          ready: false,
          summary: this.copy.healthUnavailable("bot user unavailable")
        };
      }

      const permissions = channel.permissionsFor(this.client.user.id);
      if (!permissions) {
        return {
          ready: false,
          summary: this.copy.healthUnavailable("missing permissions")
        };
      }

      const summary = formatDiscordPermissionSummary(
        {
          attach: permissions.has(PermissionFlagsBits.AttachFiles),
          embed: permissions.has(PermissionFlagsBits.EmbedLinks),
          history: permissions.has(PermissionFlagsBits.ReadMessageHistory),
          send: permissions.has(PermissionFlagsBits.SendMessages),
          view: permissions.has(PermissionFlagsBits.ViewChannel)
        },
        this.language
      );

      return {
        ready:
          permissions.has(PermissionFlagsBits.ViewChannel) &&
          permissions.has(PermissionFlagsBits.SendMessages) &&
          permissions.has(PermissionFlagsBits.ReadMessageHistory),
        summary
      };
    } catch (error) {
      return {
        ready: false,
        summary: this.copy.healthUnavailable(summarizeDiscordStartupError(error))
      };
    }
  }

  private startTypingHeartbeat(sessionId: string): void {
    const state = this.outboundMessages.get(sessionId);
    if (!state?.sendTyping) {
      return;
    }

    const sendTyping = async () => {
      try {
        await state.sendTyping?.();
      } catch {
        return;
      }
    };

    void sendTyping();
    state.typingTimer = setInterval(() => {
      void sendTyping();
    }, 8_000);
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
    if (state?.typingTimer) {
      clearInterval(state.typingTimer);
      state.typingTimer = undefined;
    }

    const chunks = splitDiscordMessage(finalText);
    if (state) {
      await state.update(chunks[0]);
      const context = this.sessionContexts.get(sessionId);
      if (context && chunks.length > 1) {
        for (const chunk of chunks.slice(1)) {
          await context.send(chunk);
        }
      }
      this.outboundMessages.delete(sessionId);
      return;
    }

    const context = this.sessionContexts.get(sessionId);
    if (!context) {
      return;
    }

    await context.send(finalText);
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

    this.approvalSessionByRequestId.set(requestId, sessionId);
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
    if (state?.typingTimer) {
      clearInterval(state.typingTimer);
    }

    this.outboundMessages.delete(sessionId);
  }

  private isAllowedChannel(channelId: string): boolean {
    return this.deps.allowedChannelIds.length === 0 || this.deps.allowedChannelIds.includes(channelId);
  }
}
