import { createServer } from "node:http";

import { bootstrap } from "./bootstrap.js";
import { loadConfig } from "./config.js";

function listen(server: ReturnType<typeof createServer>, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const handleError = (error: NodeJS.ErrnoException) => {
      server.off("listening", handleListening);
      reject(error);
    };
    const handleListening = () => {
      server.off("error", handleError);
      resolve();
    };

    server.once("error", handleError);
    server.once("listening", handleListening);
    server.listen(port);
  });
}

async function main(): Promise<void> {
  const config = loadConfig();
  let channelKinds: string[] = [];

  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    response.end(
      JSON.stringify({
        botName: config.botName,
        channels: channelKinds,
        status: "ok"
      })
    );
  });

  try {
    await listen(server, config.port);
  } catch (error) {
    const bindError = error as NodeJS.ErrnoException;
    if (bindError.code === "EADDRINUSE") {
      console.error(
        `[CodeRelay] Port ${config.port} is already in use. Stop the old server or set CODERELAY_PORT to a different port.`
      );
      process.exitCode = 1;
      return;
    }

    console.error("[CodeRelay] Failed to bind IM bridge server");
    console.error(error);
    process.exitCode = 1;
    return;
  }

  try {
    const { channels, startupInfo } = await bootstrap(config);
    channelKinds = channels.map((channel) => channel.kind);
    console.log(`[CodeRelay] IM bridge server ready on http://127.0.0.1:${config.port}`);
    console.log(`[CodeRelay] Enabled channels: ${channelKinds.join(", ") || "none"}`);
    console.log(`[CodeRelay] Codex mode: ${config.codexMode}`);
    console.log(`[CodeRelay] Approval policy: ${config.codexApprovalPolicy}`);
    if (startupInfo.restoredSessionBindingsSource) {
      console.log(
        `[CodeRelay] Restored ${startupInfo.restoredSessionBindings} session binding${startupInfo.restoredSessionBindings === 1 ? "" : "s"} from ${startupInfo.restoredSessionBindingsSource}`
      );
    }
  } catch (error) {
    server.close();
    throw error;
  }

  server.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EADDRINUSE") {
      console.error(
        `[CodeRelay] Port ${config.port} is already in use. Stop the old server or set CODERELAY_PORT to a different port.`
      );
      process.exitCode = 1;
      return;
    }

    console.error("[CodeRelay] Failed to bind IM bridge server");
    console.error(error);
    process.exitCode = 1;
  });
}

main().catch((error: unknown) => {
  console.error("[CodeRelay] Failed to start IM bridge server");
  console.error(error);
  process.exitCode = 1;
});
