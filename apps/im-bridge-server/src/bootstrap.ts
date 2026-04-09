import {
  ApprovalBroker,
  BridgeRuntime,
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
};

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

  const runtime = new BridgeRuntime({
    approvalBroker,
    codexAdapter,
    defaultWorkspace: config.defaultWorkspace,
    eventBus,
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

  return { channels, runtime };
}
