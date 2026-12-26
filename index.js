// Task Bot: development workflow MCP server (stdio). Each tool lives in src/tools/.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { closeDb, dbError, isConnectionError } from "./src/db/connection.js";
import { BotError } from "./src/errors.js";
import { redact } from "./src/redact.js";
import { endSession, logCall, session } from "./src/services/activity.js";
import { releaseAll } from "./src/services/claims.js";
import { outdated, VERSION } from "./src/version.js";
import { keepClaims, startWorker } from "./src/workers/background.js";
import { JOBS } from "./src/workers/jobs.js";
import * as start from "./src/tools/start.js";
import * as next from "./src/tools/next.js";
import * as update from "./src/tools/update.js";
import * as finish from "./src/tools/finish.js";
import * as resume from "./src/tools/resume.js";
import * as status from "./src/tools/status.js";
import * as setup from "./src/tools/setup.js";
import * as checks from "./src/tools/checks.js";
import * as cleanup from "./src/tools/cleanup.js";
import * as reports from "./src/tools/reports.js";
import * as projectContext from "./src/tools/project-context.js";
import * as find from "./src/tools/find.js";
import * as taskContext from "./src/tools/task-context.js";
import * as memory from "./src/tools/memory.js";
import * as recordLesson from "./src/tools/record-lesson.js";
import * as subtask from "./src/tools/subtask.js";
import * as blocker from "./src/tools/blocker.js";
import * as reportTests from "./src/tools/report-tests.js";
import * as claims from "./src/tools/claim.js";
import * as team from "./src/tools/team.js";
import * as runs from "./src/tools/runs.js";
import * as ciStatus from "./src/tools/ci-status.js";
import * as setupCi from "./src/tools/setup-ci.js";

const server = new McpServer({ name: "task-bot", version: VERSION });

const tools = [
  start, next, update, finish, resume, status, setup, checks, cleanup, reports.daily, reports.weekly,
  projectContext, find, taskContext, memory, recordLesson, subtask, blocker, reportTests,
  claims.claim, claims.release, runs.request, runs.status, runs.stop,
  team.start, team.join, team.review,
  ciStatus, setupCi,
];
for (const tool of tools) {
  server.registerTool(tool.name, tool.config, async (input) => {
    const client = server.server.getClientVersion()?.name;
    const meta = { client, session }; // project and task are filled in by the tool
    const began = Date.now();
    const log = (code) => meta.project && logCall({ action: tool.name, client, meta, code, ms: Date.now() - began });
    try {
      const result = await tool.handler(input, meta);
      await log();
      // Newer tools return { text, data }; the older ones only text.
      const { text, data } = typeof result === "string" ? { text: result } : result;
      const old = outdated();
      return { content: [{ type: "text", text: old ? `${text}\n\n⚠️ ${old}` : text }], ...(data && { structuredContent: data }) };
    } catch (raw) {
      const e = isConnectionError(raw) ? dbError(raw) : raw;
      const code = e instanceof BotError ? e.code : "INTERNAL";
      if (code !== "DB_UNAVAILABLE") await log(code);
      return { isError: true, content: [{ type: "text", text: redact(`❌ [${code}] ${e.message}`) }] };
    }
  });
}

const stopWorker = startWorker(JOBS);
const stopClaims = keepClaims(session);
let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  stopWorker();
  setTimeout(() => process.exit(0), 5000).unref();
  stopClaims();
  await releaseAll(session); // the next agent does not have to wait
  await endSession();
  await closeDb().catch(() => {});
  process.exit(0);
}
// The open database connection keeps the process alive, so follow the agent when it goes away.
process.stdin.on("end", shutdown).on("close", shutdown);
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) process.on(signal, shutdown);

await server.connect(new StdioServerTransport());
