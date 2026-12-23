// State machine of a run. Every change is one compare-and-set, so two processes can never both win.
//
//   awaiting_approval -> approved -> running -> needs_review | failed | stopped | timed_out | interrupted
//   awaiting_approval, approved -> stopped | expired
import mongoose from "mongoose";
import { isDuplicateKey } from "../db/connection.js";
import { BotError } from "../errors.js";
import { AgentRun, AuditLog } from "../models/index.js";
import { sleep } from "../util.js";

const REQUEST_MS = 24 * 3600_000;
export const APPROVAL_MS = 30 * 60_000;
export const SLOT = 1; // one run at a time

const WAITING = { $in: ["awaiting_approval", "approved"] };
const after = { returnDocument: "after", runValidators: true };
const ended = (state, code) => ({ live: false, state, finished_at: new Date(), ...(code && { code }) });

// Bookkeeping never blocks a stop or a result. Tool calls are logged by index.js already.
export const audit = (action, run, { ok = true, code, actor, ms } = {}) =>
  AuditLog.create({ action, ok, code, actor, duration_ms: ms, project: run.project, task: run.task }).catch((e) => console.error(`[task-bot] activity log fail: ${e.message}`));

export async function findRun(id) {
  const run = mongoose.isValidObjectId(id) && (await AgentRun.findById(id).lean());
  if (!run) throw new BotError("RUN_NOT_FOUND", `Run '${id}' nahi mila. run_status se list dekho.`);
  return run;
}
export const listRuns = (project) => AgentRun.find({ project }).sort({ created_at: -1 }).limit(10).lean();
export const liveRuns = (filter) => AgentRun.find({ ...filter, live: true }).lean();

export const expireRuns = () =>
  AgentRun.updateMany({ state: WAITING, expires_at: { $lte: new Date() } }, { $set: ended("expired", "EXPIRED") });

export async function requestRun(task) {
  await expireRuns();
  try {
    return (await AgentRun.create({ project: task.project, task: task._id, expires_at: new Date(Date.now() + REQUEST_MS) })).toObject();
  } catch (e) {
    throw isDuplicateKey(e) ? new BotError("RUN_EXISTS", "Is task ka ek run pehle se chal raha ya manzoori ke intezar mein hai. run_status dekho, ya stop_run se band karo.") : e;
  }
}

// Only src/runner/approval.js calls this, after the owner typed the code.
export async function saveApproval(run, plan, { approver, host }) {
  const now = Date.now();
  const saved = await AgentRun.findOneAndUpdate(
    { _id: run._id, state: "awaiting_approval", expires_at: { $gt: new Date(now) } },
    { $set: {
      state: "approved", approved_at: new Date(now), expires_at: new Date(now + APPROVAL_MS), approved_by: approver, host,
      hash: plan.hash, task_version: plan.task_version, worktree: plan.worktree, head: plan.head, prompt: plan.prompt, command: plan.command, args: plan.args, limits: plan.limits,
    } }, after
  ).lean();
  if (!saved) throw new BotError("RUN_NOT_WAITING", "Ye run ab manzoori ke intezar mein nahi (band, expire ya pehle se manzoor ho chuka).");
  return saved;
}

export const approvedRuns = (host) => AgentRun.find({ state: "approved", host, expires_at: { $gt: new Date() } }).sort({ approved_at: 1 }).lean();
export const noteWaiting = (run, code) => AgentRun.updateOne({ _id: run._id, state: "approved" }, { $set: { waiting: code } });
export const invalidate = (run, code) => AgentRun.updateOne({ _id: run._id, state: "approved" }, { $set: ended("expired", code) });

// Uses the approval up: it works once, only for this hash, and only while the slot is free. null = not ours.
export async function consumeApproval(run, plan, owner, leaseMs) {
  const now = Date.now();
  try {
    return await AgentRun.findOneAndUpdate(
      { _id: run._id, state: "approved", hash: plan.hash, expires_at: { $gt: new Date(now) } },
      { $set: { state: "running", slot: SLOT, started_at: new Date(now), git: plan.git, leases: { run: { owner, until: new Date(now + leaseMs) } } }, $unset: { waiting: 1 } }, after
    ).lean();
  } catch (e) {
    if (isDuplicateKey(e)) return null; // another run has the slot
    throw e;
  }
}

const mine = (id, owner) => ({ _id: id, state: "running", "leases.run.owner": owner });
// The last look before the process starts. null = stopped or taken over in the meantime.
export const markSpawned = (id, owner) => AgentRun.findOneAndUpdate({ ...mine(id, owner), stop_requested: { $ne: true } }, { $set: { spawned_at: new Date() } }, after).lean();
export const savePid = (id, owner, { pid, startedAt }) => AgentRun.findOneAndUpdate(mine(id, owner), { $set: { pid, pid_started_at: startedAt } }, after).lean();
export const renewRun = (id, owner, leaseMs) => AgentRun.findOneAndUpdate(mine(id, owner), { $set: { "leases.run.until": new Date(Date.now() + leaseMs) } }, after).lean();
export const finishRun = (id, owner, state, { code, result } = {}) =>
  AgentRun.findOneAndUpdate(mine(id, owner), { $set: { ...ended(state, code), ...(result && { result }) }, $unset: { slot: 1, leases: 1, attention: 1 } }, after).lean();

// Always allowed: needs no approval, no config and no running runner. `recover` ends a run whose runner is gone.
export async function stopRun(id, { actor, recover, waitMs = 10_000 } = {}) {
  let run = await findRun(id);
  if (!run.live) return run;
  const stopped = await AgentRun.findOneAndUpdate({ _id: id, state: WAITING }, { $set: ended("stopped", "STOP_REQUESTED") }, after).lean();
  run = stopped || (await AgentRun.findOneAndUpdate({ _id: id, state: "running" }, { $set: { stop_requested: true } }, after).lean()) || (await findRun(id));
  await audit("run_stop", run, { actor });
  const end = Date.now() + waitMs;
  while (run.live) {
    if (run.leases?.run && run.leases.run.until <= new Date()) await recover?.(run);
    run = await findRun(id);
    if (!run.live || run.attention || Date.now() >= end) break;
    await sleep(250);
  }
  return run;
}
