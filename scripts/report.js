// npm run report -- daily|weekly [--date YYYY-MM-DD] [--project <folder>] [--all]
import { parseArgs } from "node:util";
import { closeDb } from "../src/db/connection.js";
import { redact } from "../src/redact.js";
import { runReport } from "../src/reports/index.js";

const USAGE = "Istemal: npm run report -- daily|weekly [--date YYYY-MM-DD] [--project <folder>] [--all]";
function readArgs() {
  let parsed;
  try {
    parsed = parseArgs({ allowPositionals: true, options: { date: { type: "string" }, project: { type: "string" }, all: { type: "boolean", default: false } } });
  } catch (e) {
    throw new Error(`${e.message}\n${USAGE}`);
  }
  const { values, positionals: [kind, ...rest] } = parsed;
  if (!["daily", "weekly"].includes(kind) || rest.length) throw new Error(USAGE);
  // npm runs scripts in the bot's folder; INIT_CWD is where the user typed the command
  return [kind, { date: values.date, all_projects: values.all, project_dir: values.project || process.env.INIT_CWD }];
}

try {
  console.log(await runReport(...readArgs()));
} catch (e) {
  console.error("❌ " + redact(e.message));
  process.exitCode = 1;
} finally {
  await closeDb();
}
