// npm run approve-run -- <run id>            shows the whole plan and asks for a code. Only in your own terminal.
// npm run approve-run -- <run id> --clear    for a run whose process could not be identified after a crash
import readline from "node:readline/promises";
import { closeDb, connectDb } from "../src/db/connection.js";
import { redact } from "../src/redact.js";
import { approveRun, assertOwnerTerminal, clearRun } from "../src/runner/approval.js";
import { loadDeps } from "../src/runner/wiring.js";

const [id, flag, ...rest] = process.argv.slice(2);
const io = {
  interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  env: process.env,
  write: (text) => console.log(text),
  ask: async (text) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const closed = new Promise((r) => rl.once("close", () => r(""))); // Ctrl+C counts as "no"
    try {
      return await Promise.race([rl.question(text), closed]);
    } finally {
      rl.close();
    }
  },
};
try {
  if (!id || rest.length || (flag && flag !== "--clear")) throw new Error("Istemal: npm run approve-run -- <run id> [--clear]");
  assertOwnerTerminal(io);
  const deps = await loadDeps();
  await connectDb();
  console.log(await (flag ? clearRun : approveRun)(id, io, deps));
} catch (e) {
  console.error(`❌ ${redact(e.message)}`);
  process.exitCode = 1;
} finally {
  await closeDb();
}
