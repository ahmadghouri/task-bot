// Runs the previews of this PC, see docs/PREVIEW.md. The dashboard starts it by itself when the owner starts a preview.
// It ends, with everything it started, when its stdin closes: that is, when the dashboard is gone.
import { closeDb, connectDb } from "./src/db/connection.js";
import { createSupervisor } from "./src/preview/supervisor.js";
import { redact } from "./src/redact.js";

process.stderr.on("error", () => {}); // the dashboard that reads it may be gone while we tidy up
const say = (text) => console.error(text);
let supervisor;
let closing;
function shutdown() {
  closing ||= (async () => {
    await supervisor?.stop();
    await closeDb().catch(() => {});
    process.exit(0);
  })().catch((e) => { say(`❌ ${redact(e.message)}`); process.exit(1); });
}
for (const signal of ["SIGINT", "SIGTERM", "SIGBREAK", "SIGHUP"]) process.on(signal, shutdown);
process.stdin.on("end", shutdown).on("close", shutdown).on("error", shutdown).resume();

try {
  await connectDb();
  if (!closing) {
    supervisor = createSupervisor({ log: say });
    await supervisor.start();
  }
} catch (e) {
  say(`❌ preview: ${redact(e.message)}`);
  process.exit(1);
}
