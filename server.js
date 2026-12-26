// Long-running companion of the MCP server (`npm run server`): GitHub webhooks and Discord retries. Optional.
import { closeDb } from "./src/db/connection.js";
import { setting } from "./src/env.js";
import { startServer } from "./src/http/start.js";
import { incidentSecrets } from "./src/incidents/intake.js";
import { redact } from "./src/redact.js";

let app;
try {
  app = await startServer();
} catch (e) {
  const why = e.code === "EADDRINUSE" ? "Ye port pehle se istemal mein hai. .env mein PORT badlein ya purana server band karein." : e.message;
  console.error(`❌ Server start nahi hua: ${redact(why)}`);
  process.exit(1);
}
console.log(`Task Bot server: ${app.url}`);
console.log(setting("GITHUB_WEBHOOK_SECRET") ? "GitHub webhooks: /webhooks/github" : "⚠️ GITHUB_WEBHOOK_SECRET set nahi, webhooks band hain. Dekhein docs/WEBHOOKS.md");
console.log(incidentSecrets().length ? `Incidents: /incidents (${incidentSecrets().length} project)` : "Incidents band hain (optional). Dekhein docs/INCIDENTS.md");

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  setTimeout(() => process.exit(1), 15_000).unref(); // unfinished events are picked up on the next start
  await app.close();
  await closeDb().catch(() => {});
  process.exit(0);
}
for (const signal of ["SIGINT", "SIGTERM", "SIGBREAK", "SIGHUP"]) process.on(signal, shutdown);
