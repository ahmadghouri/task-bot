// Runs the project's checks for a task and stores one TestRun per check. Used by finish_task and run_task_checks.
import { BotError } from "../errors.js";
import { git, runShell } from "../exec.js";
import { TestRun } from "../models/index.js";
import { redact } from "../redact.js";
import { checkBase, howItEnded } from "./baseline.js";
import { findException } from "./config.js";
import { parseCounts } from "./counts.js";

const head = async (root) => (await git(root, "rev-parse", "HEAD")).out;

async function runOne(root, task, { check, command, source, commit, allow_failures }) {
  const r = await runShell(command, root);
  // Exceptions are approved for the project's own command, not for one an agent brings.
  const { exception, expired } = !r.ok && source === "project" ? findException(allow_failures, check) : {};
  const result = {
    check, command, source,
    shown: redact(command),
    ok: r.ok,
    why: howItEnded(r),
    time: `${Math.round(r.ms / 1000)}s`,
    counts: check === "test" ? parseCounts(r.out) : null,
    exception: exception && { reason: redact(exception.reason).replace(/\s+/g, " ").trim().slice(0, 300), until: exception.until },
    expired,
    output: r.ok ? "" : redact(r.out),
  };
  await TestRun.create({
    project: task.project, task: task._id, check, command: result.shown, source, commit,
    passed: r.ok, exit_code: r.code ?? undefined, timed_out: r.timedOut, duration_ms: r.ms,
    exception: result.exception?.reason,
    tests_passed: result.counts?.passed, tests_failed: result.counts?.failed,
  });
  return result;
}

// -> { results, blocking, ready, verified }
// ready: the project's own checks allow a ready PR. verified: they all really passed, without an exception.
// dirty: uncommitted changes were tested too, so the result belongs to no commit.
export async function runChecks(root, task, { checks, setup_command, allow_failures }, { agentCommand, dirty = false } = {}) {
  const plan = Object.entries(checks).map(([check, command]) => ({ check, command, source: "project" }));
  if (!checks.test && agentCommand) plan.push({ check: "test", command: agentCommand, source: "agent" });

  const start = await head(root);
  const results = [];
  for (const p of plan) results.push(await runOne(root, task, { ...p, allow_failures, commit: dirty ? undefined : await head(root) }));
  const moved = (await head(root)) !== start;

  const failures = results.filter((r) => !r.ok);
  if (failures.length) (await checkBase(root, { base: task.base, setup_command, failures })).forEach((b, i) => { failures[i].base = b; });

  const blocking = failures.filter((r) => !r.exception);
  if (moved && !blocking.length) throw new BotError("HEAD_MOVED", "Checks ke dauran naya commit hua. Dobara chalao.");
  const ready = Boolean(checks.test) && !blocking.length;
  return { results, blocking, ready, verified: ready && !failures.length };
}
