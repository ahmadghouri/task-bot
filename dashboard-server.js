// The admin dashboard (npm run dashboard). Its own process and port, apart from the MCP server and the webhook server.
import path from "node:path";
import { closeDb, connectDb } from "./src/db/connection.js";
import { loadRoutes } from "./src/dashboard/server/areas.js";
import { createDashboard } from "./src/dashboard/server/app.js";
import { readDashboardConfig } from "./src/dashboard/server/config.js";
import { BOT_DIR } from "./src/env.js";
import { BotError } from "./src/errors.js";
import { recoverPreviews } from "./src/preview/start.js";
import { redact } from "./src/redact.js";
import { startWorker } from "./src/workers/background.js";
import { JOBS } from "./src/workers/jobs.js";

let server;
let closing = false;
async function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  setTimeout(() => process.exit(code), 5000).unref();
  server?.close();
  server?.closeAllConnections();
  await closeDb().catch(() => {});
  process.exit(code);
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => shutdown());

const listen = ({ host, port }) => new Promise((resolve, reject) => {
  server.once("error", (e) => reject(e.code === "EADDRINUSE" ? new BotError("PORT_BUSY", `Port ${port} pehle se istemal mein hai. DASHBOARD_PORT badlein.`) : e));
  server.listen(port, host, resolve);
});

try {
  const config = readDashboardConfig();
  const routes = await loadRoutes();
  await connectDb();
  const app = await createDashboard({ routes, config, dist: path.join(BOT_DIR, "dashboard", "dist") });
  server = app.server;
  await listen(config);
  if (!app.isBuilt()) console.error("⚠️ " + app.missing);
  await recoverPreviews();
  startWorker(JOBS); // the dashboard often stays open all day, longer than an agent
  console.log(`Dashboard: ${config.origin ?? `http://${config.host.includes(":") ? `[${config.host}]` : config.host}:${config.port}`}\nBand karne ke liye Ctrl+C.`);
} catch (e) {
  console.error("❌ " + redact(e.message));
  await shutdown(1);
}
