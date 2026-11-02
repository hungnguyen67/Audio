import { createServer } from "node:http";
import { app } from "./app.js";
import { config } from "./config.js";
import { closeBrowser } from "./lib/browser.js";

const server = createServer(app);

server.listen(config.port, config.host, () => {
  console.log(`[Douyin Service] Running at http://${config.host}:${config.port}`);
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Douyin Service] Received ${signal}; shutting down.`);

  const closeServer = new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });

  try {
    await Promise.all([closeServer, closeBrowser()]);
    process.exitCode = 0;
  } catch (error) {
    console.error("[Douyin Service] Shutdown failed:", error);
    process.exitCode = 1;
  }
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
