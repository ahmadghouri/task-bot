// Ends runs whose runner is gone. A run is never started again: that needs a new request and approval.
import { randomUUID } from "node:crypto";
import os from "node:os";
import { AgentRun } from "../models/index.js";
import { audit, finishRun } from "../services/runs.js";
import { sleep } from "../util.js";
import { inspectRun } from "./inspect.js";

const HOLD_MS = 10 * 60_000; // longer than killing and inspecting can take

// Kills the process only when it is certainly the one we started. false = it may still be alive.
export async function endProcess({ pid, startedAt, command }, { processMatches, killTree }, waitMs = 10_000) {
  const end = Date.now() + waitMs;
  for (let killed = false; ; killed = true) {
    const alive = await processMatches({ pid, startedAt, command });
    if (alive === false) return true;
    if (alive !== true || Date.now() >= end) return false;
    if (!killed) await killTree(pid);
    else await sleep(200);
  }
}

export const claimOwner = (run) => `run:${run._id}`;

const attention = (run, text, owner) =>
  AgentRun.updateOne({ _id: run._id, state: "running", ...(owner && { "leases.run.owner": owner }) }, { $set: { attention: text, ...(owner && { "leases.run.until": new Date() }) } });

// Returns true when the run is over. While it is unclear, the run keeps its slot and its task.
export async function recoverRun(run, deps, { host = os.hostname(), waitMs } = {}) {
  if (run.host !== host) {
    await attention(run, `Ye run doosre PC (${run.host}) par tha, faisla wahin ho sakta hai`);
    return false;
  }
  // Taking the lease makes a runner that was only slow stop its own agent.
  const owner = `recover:${randomUUID()}`;
  const now = new Date();
  const taken = await AgentRun.findOneAndUpdate(
    { _id: run._id, state: "running", "leases.run.until": { $lte: now } },
    { $set: { "leases.run": { owner, until: new Date(now.getTime() + HOLD_MS) } } }, { returnDocument: "after" }
  ).lean();
  if (!taken) return false;

  let gone = !taken.spawned_at;
  try {
    if (taken.pid) gone = await endProcess({ pid: taken.pid, startedAt: taken.pid_started_at, command: taken.command }, deps, waitMs);
  } catch (e) {
    console.error(`[task-bot] run ${taken._id}: ${e.message}`);
    gone = false;
  }
  if (!gone) {
    await attention(taken, `Maloom nahi ke agent ka process band hua ya nahi (PID ${taken.pid ?? "save nahi hua"}). User Task Manager mein dekhe, phir: npm run approve-run -- ${taken._id} --clear`, owner);
    await deps.renewClaims(claimOwner(taken)).catch((e) => console.error(`[task-bot] ${e.message}`)); // the task stays blocked
    return false;
  }
  return close(taken, owner, deps, "RUNNER_DIED");
}

async function close(run, owner, deps, code) {
  let result;
  if (run.spawned_at) {
    try {
      ({ result } = await inspectRun({ dir: run.worktree, git: run.git, head: run.head, before: null }));
    } catch (e) {
      result = { notes: [`Tabdeeliyan check nahi ho sakin: ${e.message}`] };
    }
  }
  const done = await finishRun(run._id, owner, run.stop_requested ? "stopped" : "interrupted", { code, result });
  if (!done) return false;
  await audit("run_finish", done, { ok: false, code, actor: "recovery" });
  await deps.releaseTask(run.task, claimOwner(run)).catch((e) => console.error(`[task-bot] ${e.message}`)); // the claim expires by itself
  return true;
}

// The owner has looked and says that nothing is running any more. Only src/runner/approval.js calls this.
export async function forceClose(run, deps) {
  const owner = `owner:${randomUUID()}`;
  const taken = await AgentRun.findOneAndUpdate(
    { _id: run._id, state: "running", "leases.run.until": { $lte: new Date() } },
    { $set: { "leases.run": { owner, until: new Date(Date.now() + HOLD_MS) } } }, { returnDocument: "after" }
  ).lean();
  return taken ? close(taken, owner, deps, "CLEARED_BY_OWNER") : false;
}

export async function recoverRuns(deps, options) {
  for (const run of await AgentRun.find({ state: "running", "leases.run.until": { $lte: new Date() } }).lean()) await recoverRun(run, deps, options);
}
