import { existsSync } from "node:fs";
import path from "node:path";

import { config as loadDotenv } from "dotenv";

export type ServerConfig = {
  botName: string;
  codexCommand?: string;
  port: number;
  defaultWorkspace: string;
  codexMode: "app-server" | "mock";
  codexApprovalPolicy: "untrusted" | "on-request" | "never";
  telegram: {
    enabled: boolean;
    botToken?: string;
    allowedChatIds: string[];
  };
  discord: {
    enabled: boolean;
    allowedChannelIds: string[];
    botToken?: string;
    guildId?: string;
    messageMode: "off" | "mention" | "mention-or-reply";
    uiLanguage: "en-US" | "zh-CN";
  };
  feishu: {
    enabled: boolean;
    appId?: string;
    appSecret?: string;
  };
};

function readBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) {
    return fallback;
  }

  return value === "1" || value.toLowerCase() === "true";
}

function readList(value: string | undefined): string[] {
  return value
    ? value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
}

function readApprovalPolicy(
  value: string | undefined
): "untrusted" | "on-request" | "never" {
  switch (value) {
    case "never":
    case "on-request":
    case "untrusted":
      return value;
    default:
      return "untrusted";
  }
}

function readDiscordUiLanguage(value: string | undefined): "en-US" | "zh-CN" {
  const normalized = value?.trim().toLowerCase();
  switch (normalized) {
    case "zh":
    case "zh-cn":
    case "zh_hans":
    case "zh-hans":
      return "zh-CN";
    case "en":
    case "en-us":
      return "en-US";
    default:
      return "en-US";
  }
}

function readDiscordMessageMode(
  value: string | undefined
): "off" | "mention" | "mention-or-reply" {
  const normalized = value?.trim().toLowerCase();
  switch (normalized) {
    case "mention":
      return "mention";
    case "mention-or-reply":
    case "mention_or_reply":
    case "reply":
      return "mention-or-reply";
    case "off":
    default:
      return "off";
  }
}

function readPort(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 65535) {
    return fallback;
  }

  return parsed;
}

function loadLocalEnvFiles(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const candidates = [
    path.resolve(process.cwd(), ".env.local"),
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "apps/im-bridge-server/.env.local"),
    path.resolve(process.cwd(), "apps/im-bridge-server/.env")
  ];

  const merged = { ...env };
  for (const filePath of candidates) {
    if (!existsSync(filePath)) {
      continue;
    }

    const parsed = loadDotenv({
      path: filePath,
      processEnv: {}
    }).parsed;
    if (!parsed) {
      continue;
    }

    for (const [key, value] of Object.entries(parsed)) {
      if (merged[key] === undefined) {
        merged[key] = value;
      }
    }
  }

  return merged;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const resolvedEnv = loadLocalEnvFiles(env);

  return {
    botName: resolvedEnv.CODERELAY_BOT_NAME ?? "CodeRelay",
    codexCommand: resolvedEnv.CODERELAY_CODEX_COMMAND,
    port: readPort(resolvedEnv.CODERELAY_PORT, 4317),
    defaultWorkspace: resolvedEnv.CODERELAY_DEFAULT_WORKSPACE ?? process.cwd(),
    codexMode: resolvedEnv.CODERELAY_CODEX_MODE === "app-server" ? "app-server" : "mock",
    codexApprovalPolicy: readApprovalPolicy(resolvedEnv.CODERELAY_CODEX_APPROVAL_POLICY),
    telegram: {
      enabled: readBoolean(resolvedEnv.TELEGRAM_ENABLED, true),
      botToken: resolvedEnv.TELEGRAM_BOT_TOKEN,
      allowedChatIds: readList(resolvedEnv.TELEGRAM_ALLOWED_CHAT_IDS)
    },
    discord: {
      enabled: readBoolean(resolvedEnv.DISCORD_ENABLED, false),
      allowedChannelIds: readList(resolvedEnv.DISCORD_ALLOWED_CHANNEL_IDS),
      botToken: resolvedEnv.DISCORD_BOT_TOKEN,
      guildId: resolvedEnv.DISCORD_GUILD_ID,
      messageMode: readDiscordMessageMode(resolvedEnv.DISCORD_MESSAGE_MODE),
      uiLanguage: readDiscordUiLanguage(resolvedEnv.DISCORD_UI_LANGUAGE)
    },
    feishu: {
      enabled: readBoolean(resolvedEnv.FEISHU_ENABLED, false),
      appId: resolvedEnv.FEISHU_APP_ID,
      appSecret: resolvedEnv.FEISHU_APP_SECRET
    }
  };
}
