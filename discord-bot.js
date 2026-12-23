// Optional Discord bot with slash commands (npm run discord-bot). Separate from the MCP server; needs no public URL.
import { closeDb, connectDb } from "./src/db/connection.js";
import { readBotConfig } from "./src/discord-bot/config.js";
import { redact } from "./src/redact.js";
import { reportZone } from "./src/reports/period.js";

let client;
let closing = false;
async function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  setTimeout(() => process.exit(code), 5000).unref();
  await client?.destroy();
  await closeDb().catch(() => {});
  process.exit(code);
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => shutdown());

try {
  const config = readBotConfig();
  reportZone(); // a wrong time zone should show up now, not at the first report
  await connectDb();
  const { startBot } = await import("./src/discord-bot/client.js");
  client = await startBot(config);
  console.log(`Discord bot chal raha hai: ${config.users.size} user aur ${config.channels.size} channel ko ijazat hai. Band karne ke liye Ctrl+C.`);
} catch (e) {
  console.error("❌ " + redact(e.message));
  await shutdown(1);
}
