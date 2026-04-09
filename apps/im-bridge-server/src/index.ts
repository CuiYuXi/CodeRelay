import { createServer } from "node:http";

import { bootstrap } from "./bootstrap.js";
import { loadConfig } from "./config.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const { channels } = await bootstrap(config);

  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    response.end(
      JSON.stringify({
        botName: config.botName,
        channels: channels.map((channel) => channel.kind),
        status: "ok"
      })
    );
  });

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

  server.listen(config.port, () => {
    const enabledChannels = channels.map((channel) => channel.kind).join(", ") || "none";
    console.log(`[CodeRelay] IM bridge server ready on http://127.0.0.1:${config.port}`);
    console.log(`[CodeRelay] Enabled channels: ${enabledChannels}`);
    console.log(`[CodeRelay] Codex mode: ${config.codexMode}`);
    console.log(`[CodeRelay] Approval policy: ${config.codexApprovalPolicy}`);
  });
}

main().catch((error: unknown) => {
  console.error("[CodeRelay] Failed to start IM bridge server");
  console.error(error);
  process.exitCode = 1;
});
