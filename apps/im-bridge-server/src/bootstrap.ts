import { existsSync } from "node:fs";
import { delimiter, isAbsolute, join, resolve } from "node:path";

import {
  ApprovalBroker,
  BridgeRuntime,
  FileSessionProgressStore,
  SessionRegistry,
  TypedEventBus
} from "@coderelay/bridge-core";
import type { BridgeEvent, ChannelAdapter } from "@coderelay/bridge-core";
import { DiscordChannelAdapter } from "@coderelay/channel-discord";
import { FeishuChannelAdapter } from "@coderelay/channel-feishu";
import { TelegramChannelAdapter } from "@coderelay/channel-telegram";
import { CodexAppServerAdapter, MockCodexAdapter } from "@coderelay/codex-adapter";

import type { ServerConfig } from "./config.js";

export type BootstrapResult = {
  runtime: BridgeRuntime;
  channels: ChannelAdapter[];
  startupInfo: {
    restoredSessionBindings: number;
    restoredSessionBindingsAt?: string;
    restoredSessionBindingsSource?: string;
  };
};

function resolveCommandPath(command: string | undefined): string | undefined {
  const candidate = command?.trim() || "codex";
  if (!candidate) {
    return undefined;
  }

  if (isAbsolute(candidate) || candidate.includes("/") || candidate.includes("\\")) {
    return existsSync(candidate) ? resolve(candidate) : undefined;
  }

  const pathEntries = (process.env.PATH ?? "")
    .split(delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean);
  const pathExtensions =
    process.platform === "win32"
      ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM")
          .split(";")
          .map((extension) => extension.trim())
          .filter(Boolean)
      : [""];

  for (const entry of pathEntries) {
    for (const extension of pathExtensions) {
      const resolvedPath = join(entry, `${candidate}${extension}`);
      if (existsSync(resolvedPath)) {
        return resolvedPath;
      }
    }
  }

  return undefined;
}

function describeApprovalSmoothing(policy: ServerConfig["codexApprovalPolicy"]): string {
  switch (policy) {
    case "never":
      return "all approval requests are auto-accepted by the bridge";
    case "on-request":
      return "safe read-only commands and local read permissions are auto-approved";
    case "untrusted":
    default:
      return "no extra bridge-side auto-approvals";
  }
}

export async function bootstrap(config: ServerConfig): Promise<BootstrapResult> {
  const eventBus = new TypedEventBus<BridgeEvent>();
  const sessionRegistry = new SessionRegistry();
  const approvalBroker = new ApprovalBroker(eventBus);
  const codexAdapter =
    config.codexMode === "app-server"
      ? new CodexAppServerAdapter({
          approvalPolicy: config.codexApprovalPolicy,
          clientName: config.botName,
          command: config.codexCommand,
          eventBus,
          requestApproval: (channel, sessionId, summary) =>
            approvalBroker.request(channel, sessionId, summary),
          workspaceRoot: config.defaultWorkspace
        })
      : new MockCodexAdapter(eventBus);
  const restoredSessionBindings =
    config.codexMode === "app-server" && codexAdapter instanceof CodexAppServerAdapter
      ? codexAdapter.getRestoredSessionBindingSummary()
      : {
          count: 0,
          restoredAt: undefined,
          restoredFrom: undefined
        };

  const runtime = new BridgeRuntime({
    approvalBroker,
    codexAdapter,
    defaultWorkspace: config.defaultWorkspace,
    eventBus,
    progressStore: new FileSessionProgressStore(
      join(config.defaultWorkspace, ".coderelay", "session-progress.json")
    ),
    sessionRegistry
  });

  const channels: ChannelAdapter[] = [];

  if (config.telegram.enabled) {
    channels.push(
      new TelegramChannelAdapter({
        allowedChatIds: config.telegram.allowedChatIds,
        botToken: config.telegram.botToken,
        eventBus,
        runtime
      })
    );
  }

  if (config.discord.enabled) {
    channels.push(
      new DiscordChannelAdapter({
        allowedChannelIds: config.discord.allowedChannelIds,
        botToken: config.discord.botToken,
        codexCommand: config.codexCommand,
        eventBus,
        guildId: config.discord.guildId,
        messageMode: config.discord.messageMode,
        doctorChecks: async () => {
          const resolvedCommandPath = resolveCommandPath(config.codexCommand);
          const workspaceExists = existsSync(config.defaultWorkspace);
          const appServerStatus =
            config.codexMode === "app-server" && codexAdapter instanceof CodexAppServerAdapter
              ? await codexAdapter.getHealthSnapshot()
              : {
                  message: config.codexMode === "mock" ? "mock mode" : "unknown",
                  ok: config.codexMode === "mock"
                };

          return {
            appServerStatus: appServerStatus.ok
              ? `ok (${appServerStatus.message})`
              : `unavailable (${appServerStatus.message})`,
            approvalSmoothing: describeApprovalSmoothing(config.codexApprovalPolicy),
            codexExecutable: resolvedCommandPath
              ? `ok (${resolvedCommandPath})`
              : `missing (${config.codexCommand?.trim() || "codex"})`,
            portStatus: `${config.port} (pid ${process.pid})`,
            workspaceStatus: workspaceExists
              ? `ok (${config.defaultWorkspace})`
              : `missing (${config.defaultWorkspace})`
          };
        },
        runtime,
        uiLanguage: config.discord.uiLanguage
      })
    );
  }

  if (config.feishu.enabled) {
    channels.push(
      new FeishuChannelAdapter({
        appId: config.feishu.appId,
        appSecret: config.feishu.appSecret,
        eventBus,
        runtime
      })
    );
  }

  for (const channel of channels) {
    await channel.start();
  }

  return {
    channels,
    runtime,
    startupInfo: {
      restoredSessionBindings: restoredSessionBindings.count,
      restoredSessionBindingsAt: restoredSessionBindings.restoredAt,
      restoredSessionBindingsSource: restoredSessionBindings.restoredFrom
    }
  };
}
