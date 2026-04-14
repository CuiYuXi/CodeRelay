import type {
  ApprovalDecision,
  BridgeEvent,
  ChannelAdapter,
  ChannelKind,
  SessionProgress,
  ThreadSummary,
  TypedEventBus
} from "@coderelay/bridge-core";
import type { BridgeRuntime } from "@coderelay/bridge-core";

type TelegramChat = {
  id: number;
};

type TelegramMessage = {
  chat: TelegramChat;
  message_id: number;
  text?: string;
};

type TelegramCallbackQuery = {
  data?: string;
  id: string;
  message?: TelegramMessage;
};

type TelegramUpdate = {
  callback_query?: TelegramCallbackQuery;
  message?: TelegramMessage;
  update_id: number;
};

type TelegramSendMessageOptions = {
  reply_markup?: {
    inline_keyboard: Array<Array<{ callback_data: string; text: string }>>;
  } | null;
};

type TelegramApi = {
  answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void>;
  editMessageReplyMarkup(
    chatId: string,
    messageId: number,
    replyMarkup?: TelegramSendMessageOptions["reply_markup"]
  ): Promise<void>;
  editMessageText(chatId: string, messageId: number, text: string): Promise<void>;
  getUpdates(offset: number | undefined, timeoutSeconds: number): Promise<TelegramUpdate[]>;
  sendMessage(
    chatId: string,
    text: string,
    options?: TelegramSendMessageOptions
  ): Promise<{ message_id: number }>;
};

type BridgeRuntimePort = Pick<
  BridgeRuntime,
  | "getCurrentThread"
  | "getProgress"
  | "handleIncomingMessage"
  | "interrupt"
  | "listThreads"
  | "respondApproval"
  | "resumeThread"
  | "startThread"
>;

type OutboundMessageState = {
  buffer: string;
  flushTimer?: NodeJS.Timeout;
  messageId?: number;
};

type TelegramChannelAdapterConfig = {
  allowedChatIds: string[];
  api?: TelegramApi;
  baseUrl?: string;
  botToken?: string;
  enablePolling?: boolean;
  eventBus: TypedEventBus<BridgeEvent>;
  runtime: BridgeRuntimePort;
};

class TelegramHttpApi implements TelegramApi {
  constructor(
    private readonly config: {
      baseUrl: string;
      botToken: string;
    }
  ) {}

  async getUpdates(offset: number | undefined, timeoutSeconds: number): Promise<TelegramUpdate[]> {
    const response = await this.callApi<{ result: TelegramUpdate[] }>("getUpdates", {
      allowed_updates: ["message", "callback_query"],
      offset,
      timeout: timeoutSeconds
    });

    return response.result;
  }

  async sendMessage(
    chatId: string,
    text: string,
    options: TelegramSendMessageOptions = {}
  ): Promise<{ message_id: number }> {
    const response = await this.callApi<{ result: { message_id: number } }>("sendMessage", {
      chat_id: chatId,
      reply_markup: options.reply_markup,
      text
    });

    return response.result;
  }

  async editMessageText(chatId: string, messageId: number, text: string): Promise<void> {
    await this.callApi("editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text
    });
  }

  async editMessageReplyMarkup(
    chatId: string,
    messageId: number,
    replyMarkup: TelegramSendMessageOptions["reply_markup"] = null
  ): Promise<void> {
    await this.callApi("editMessageReplyMarkup", {
      chat_id: chatId,
      message_id: messageId,
      reply_markup: replyMarkup
    });
  }

  async answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {
    await this.callApi("answerCallbackQuery", {
      callback_query_id: callbackQueryId,
      text
    });
  }

  private async callApi<TResult>(method: string, body: Record<string, unknown>): Promise<TResult> {
    const response = await fetch(`${this.config.baseUrl}/bot${this.config.botToken}/${method}`, {
      body: JSON.stringify(body),
      headers: {
        "content-type": "application/json; charset=utf-8"
      },
      method: "POST"
    });

    if (!response.ok) {
      throw new Error(`Telegram API ${method} failed with status ${response.status}.`);
    }

    const payload = (await response.json()) as { description?: string; ok?: boolean };
    if (!payload.ok) {
      throw new Error(payload.description ?? `Telegram API ${method} returned an error.`);
    }

    return payload as TResult;
  }
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

function truncateTelegramText(text: string): string {
  const trimmed = text.trim();
  const normalized = trimmed.length > 0 ? trimmed : "(empty response)";
  return normalized.length <= 4096 ? normalized : `${normalized.slice(0, 4093)}...`;
}

function isThreadActive(status: ThreadSummary["status"]): boolean {
  return status === "running" || status === "awaiting_approval";
}

function formatThreadSummary(thread: ThreadSummary): string {
  return [
    `ID: ${thread.id}`,
    `Title: ${thread.title}`,
    `Status: ${thread.status}`,
    `Workspace: ${thread.workspace}`
  ].join("\n");
}

function formatThreadList(threads: ThreadSummary[], currentThreadId?: string, limit = 5): string {
  if (threads.length === 0) {
    return "No threads found for the current workspace.";
  }

  const items = threads.slice(0, limit).map((thread, index) => {
    const marker = thread.id === currentThreadId ? " current" : "";
    return `${index + 1}. ${thread.id.slice(0, 12)} [${thread.status}] ${thread.title}${marker}`;
  });

  return [
    `Recent threads (${Math.min(limit, threads.length)}/${threads.length}):`,
    ...items,
    "Use /resume <id-prefix> to switch threads."
  ].join("\n");
}

function formatProgressTimestamp(timestamp: string | undefined): string {
  if (!timestamp) {
    return "No agent output yet.";
  }

  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.valueOf())) {
    return timestamp;
  }

  return parsed.toLocaleString("en-US", {
    hour12: false
  });
}

function formatProgress(thread: ThreadSummary | null, progress: SessionProgress): string {
  return [
    "Progress:",
    `Thread status: ${thread?.status ?? "no active thread"}`,
    `Waiting for approval: ${progress.waitingForApproval ? "yes" : "no"}`,
    `Pending approvals: ${progress.pendingApprovalCount}`,
    `Turn started: ${progress.turnStartedAt ? formatProgressTimestamp(progress.turnStartedAt) : "No active turn."}`,
    `Last event: ${progress.lastEventType ?? "No events tracked yet."}`,
    `Latest approval: ${progress.latestPendingApprovalSummary ?? "No pending approval tracked yet."}`,
    `Last user message: ${progress.lastUserMessage || "No user message tracked yet."}`,
    `Last output: ${formatProgressTimestamp(progress.lastAgentOutputAt)}`,
    `Recent agent output: ${progress.recentAgentOutput || "No recent agent output yet."}`
  ].join("\n");
}

function buildHelpText(): string {
  return [
    "CodeRelay Telegram commands:",
    "/help - show this help",
    "/current - show the thread currently bound to this chat",
    "/progress - show thread status, recent agent output, and approval state",
    "/threads [limit] - list recent threads in the current workspace",
    "/new [title] - start a new thread for this chat",
    "/resume <id-prefix> - resume an existing thread for this chat",
    "/interrupt - interrupt the active turn",
    "Any non-command message is sent to the current Codex thread."
  ].join("\n");
}

export class TelegramChannelAdapter implements ChannelAdapter {
  readonly kind: ChannelKind = "telegram";

  private readonly api?: TelegramApi;
  private nextUpdateOffset?: number;
  private running = false;
  private readonly outboundMessages = new Map<string, OutboundMessageState>();

  constructor(private readonly deps: TelegramChannelAdapterConfig) {
    this.api = deps.api ?? (deps.botToken ? new TelegramHttpApi({
      baseUrl: deps.baseUrl ?? "https://api.telegram.org",
      botToken: deps.botToken
    }) : undefined);
  }

  async start(): Promise<void> {
    this.deps.eventBus.subscribe(async (event) => {
      await this.handleBridgeEvent(event);
    });

    console.log(
      `[Telegram] adapter ready (${this.deps.botToken ? "token configured" : "token missing"})`
    );
    console.log(`[Telegram] allowed chat ids: ${this.deps.allowedChatIds.join(", ") || "not set"}`);

    if (!this.api || this.deps.enablePolling === false) {
      return;
    }

    this.running = true;
    void this.runPollingLoop();
  }

  async processUpdate(update: TelegramUpdate): Promise<void> {
    if (update.message?.text) {
      const chatId = String(update.message.chat.id);
      if (!this.isAllowedChat(chatId)) {
        console.warn(`[Telegram] ignored update from unauthorized chat ${chatId}`);
        return;
      }

      const text = update.message.text.trim();
      if (!text) {
        return;
      }

      if (text.startsWith("/")) {
        await this.handleCommand(chatId, text);
        return;
      }

      await this.deps.runtime.handleIncomingMessage({
        channel: this.kind,
        sessionId: chatId,
        text
      });
      return;
    }

    if (update.callback_query) {
      await this.handleCallbackQuery(update.callback_query);
    }
  }

  private async handleBridgeEvent(event: BridgeEvent): Promise<void> {
    if (!this.api) {
      return;
    }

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

        await this.api.sendMessage(event.request.sessionId, truncateTelegramText(event.request.summary), {
          reply_markup: {
            inline_keyboard: [
              [
                {
                  callback_data: `approval:allow:${event.request.id}`,
                  text: "Allow"
                },
                {
                  callback_data: `approval:deny:${event.request.id}`,
                  text: "Deny"
                }
              ]
            ]
          }
        });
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
    if (!this.api) {
      return;
    }

    const existing = this.outboundMessages.get(sessionId);
    if (existing?.messageId) {
      return;
    }

    const sent = await this.api.sendMessage(sessionId, "Thinking...");
    this.outboundMessages.set(sessionId, {
      buffer: "",
      messageId: sent.message_id
    });
  }

  private async flushBufferedDelta(sessionId: string): Promise<void> {
    const state = this.outboundMessages.get(sessionId);
    if (!this.api || !state?.messageId) {
      return;
    }

    state.flushTimer = undefined;
    if (!state.buffer.trim()) {
      return;
    }

    await this.api.editMessageText(sessionId, state.messageId, truncateTelegramText(state.buffer));
  }

  private async publishFinalMessage(sessionId: string, finalText: string): Promise<void> {
    if (!this.api) {
      return;
    }

    const state = this.outboundMessages.get(sessionId);
    if (state?.flushTimer) {
      clearTimeout(state.flushTimer);
      state.flushTimer = undefined;
    }

    const text = truncateTelegramText(finalText);
    if (state?.messageId) {
      await this.api.editMessageText(sessionId, state.messageId, text);
      this.outboundMessages.delete(sessionId);
      return;
    }

    await this.api.sendMessage(sessionId, text);
  }

  private async handleCallbackQuery(query: TelegramCallbackQuery): Promise<void> {
    if (!this.api || !query.data) {
      return;
    }

    const parts = query.data.split(":");
    if (parts.length !== 3 || parts[0] !== "approval") {
      await this.api.answerCallbackQuery(query.id, "Unsupported action.");
      return;
    }

    const decision = parts[1] === "allow" ? "allow" : "deny";
    const requestId = parts[2];
    await this.deps.runtime.respondApproval(requestId, decision as ApprovalDecision);
    await this.api.answerCallbackQuery(query.id, decision === "allow" ? "Approved." : "Denied.");

    if (query.message) {
      await this.api.editMessageReplyMarkup(String(query.message.chat.id), query.message.message_id, null);
    }
  }

  private async handleCommand(chatId: string, text: string): Promise<void> {
    if (!this.api) {
      return;
    }

    const [rawCommand, ...args] = text.split(/\s+/);
    const command = rawCommand.slice(1).split("@")[0]?.toLowerCase();
    const argumentText = args.join(" ").trim();

    switch (command) {
      case "start":
      case "help":
        await this.api.sendMessage(chatId, buildHelpText());
        return;
      case "interrupt":
        await this.deps.runtime.interrupt(chatId);
        await this.api.sendMessage(chatId, "Interrupt sent.");
        return;
      case "current":
      case "status": {
        const thread = await this.deps.runtime.getCurrentThread(chatId);
        await this.api.sendMessage(
          chatId,
          thread
            ? `Current thread:\n${formatThreadSummary(thread)}`
            : "No active thread is bound to this chat yet. Send a message or use /new."
        );
        return;
      }
      case "progress": {
        const [thread, progress] = await Promise.all([
          this.deps.runtime.getCurrentThread(chatId),
          this.deps.runtime.getProgress(chatId)
        ]);
        await this.api.sendMessage(chatId, formatProgress(thread, progress));
        return;
      }
      case "threads": {
        const limit = Number.parseInt(args[0] ?? "", 10);
        const normalizedLimit = Number.isFinite(limit) && limit > 0 ? Math.min(limit, 20) : 5;
        const [threads, currentThread] = await Promise.all([
          this.deps.runtime.listThreads(chatId),
          this.deps.runtime.getCurrentThread(chatId)
        ]);
        await this.api.sendMessage(chatId, formatThreadList(threads, currentThread?.id, normalizedLimit));
        return;
      }
      case "new": {
        const currentThread = await this.deps.runtime.getCurrentThread(chatId);
        if (currentThread && isThreadActive(currentThread.status)) {
          await this.api.sendMessage(
            chatId,
            "The current thread is still active. Use /interrupt first before switching threads."
          );
          return;
        }

        this.resetOutboundState(chatId);
        const thread = await this.deps.runtime.startThread(this.kind, chatId, argumentText || undefined);
        await this.api.sendMessage(chatId, `Started new thread.\n${formatThreadSummary(thread)}`);
        return;
      }
      case "resume": {
        if (!argumentText) {
          await this.api.sendMessage(chatId, "Usage: /resume <thread-id-prefix>");
          return;
        }

        const currentThread = await this.deps.runtime.getCurrentThread(chatId);
        if (currentThread && isThreadActive(currentThread.status)) {
          await this.api.sendMessage(
            chatId,
            "The current thread is still active. Use /interrupt first before switching threads."
          );
          return;
        }

        const threads = await this.deps.runtime.listThreads(chatId);
        const query = argumentText.toLowerCase();
        const matches = threads.filter((thread) => thread.id.toLowerCase() === query || thread.id.toLowerCase().startsWith(query));

        if (matches.length === 0) {
          await this.api.sendMessage(chatId, `No thread matched "${argumentText}".`);
          return;
        }

        if (matches.length > 1) {
          await this.api.sendMessage(
            chatId,
            `Multiple threads matched "${argumentText}". Please use a longer prefix.`
          );
          return;
        }

        this.resetOutboundState(chatId);
        const thread = await this.deps.runtime.resumeThread(this.kind, chatId, matches[0].id);
        await this.api.sendMessage(chatId, `Resumed thread.\n${formatThreadSummary(thread)}`);
        return;
      }
      default:
        await this.api.sendMessage(chatId, `Unknown command: ${rawCommand}\n\n${buildHelpText()}`);
    }
  }

  private resetOutboundState(sessionId: string): void {
    const state = this.outboundMessages.get(sessionId);
    if (state?.flushTimer) {
      clearTimeout(state.flushTimer);
    }

    this.outboundMessages.delete(sessionId);
  }

  private isAllowedChat(chatId: string): boolean {
    return this.deps.allowedChatIds.length === 0 || this.deps.allowedChatIds.includes(chatId);
  }

  private async runPollingLoop(): Promise<void> {
    while (this.running && this.api) {
      try {
        const updates = await this.api.getUpdates(this.nextUpdateOffset, 20);
        for (const update of updates) {
          this.nextUpdateOffset = update.update_id + 1;
          await this.processUpdate(update);
        }
      } catch (error) {
        console.error("[Telegram] polling failed");
        console.error(error);
        await sleep(1000);
      }
    }
  }
}
