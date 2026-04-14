export type ChannelKind = "telegram" | "discord" | "feishu" | "web";

export type ThreadStatus = "idle" | "running" | "awaiting_approval" | "completed" | "failed";

export type ThreadSummary = {
  hidden?: boolean;
  id: string;
  pinned?: boolean;
  workspace: string;
  title: string;
  status: ThreadStatus;
};

export type ProjectSummary = {
  name: string;
  pinned?: boolean;
  threadCount: number;
  workspace: string;
};

export type ThreadHistoryEntry = {
  itemId: string;
  role: "assistant" | "user";
  text: string;
};

export type PromptAttachment = {
  contentType?: string;
  kind: "file" | "image";
  name: string;
  url: string;
};

export type SessionProgress = {
  lastEventAt?: string;
  lastEventType?: BridgeEvent["type"];
  lastAgentOutputAt?: string;
  latestPendingApprovalAt?: string;
  latestPendingApprovalSummary?: string;
  lastUserMessage?: string;
  lastUserMessageAt?: string;
  pendingApprovalCount: number;
  recentAgentOutput: string;
  turnStartedAt?: string;
  waitingForApproval: boolean;
};

export type ApprovalDecision = "allow" | "deny";

export type ApprovalRequest = {
  id: string;
  channel: ChannelKind;
  sessionId: string;
  summary: string;
  createdAt: string;
};

export type UserMessageEvent = {
  type: "message.user";
  channel: ChannelKind;
  sessionId: string;
  text: string;
};

export type AgentDeltaEvent = {
  type: "message.agent.delta";
  channel: ChannelKind;
  sessionId: string;
  textDelta: string;
};

export type AgentDoneEvent = {
  type: "message.agent.done";
  channel: ChannelKind;
  sessionId: string;
  finalText: string;
};

export type TurnStatusEvent =
  | {
      type: "turn.started";
      sessionId: string;
    }
  | {
      type: "turn.completed";
      sessionId: string;
    }
  | {
      type: "turn.interrupted";
      sessionId: string;
    };

export type ApprovalEvent =
  | {
      type: "approval.requested";
      request: ApprovalRequest;
    }
  | {
      type: "approval.resolved";
      requestId: string;
      decision: ApprovalDecision;
    };

export type BridgeEvent = UserMessageEvent | AgentDeltaEvent | AgentDoneEvent | TurnStatusEvent | ApprovalEvent;
