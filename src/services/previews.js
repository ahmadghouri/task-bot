// State machine of a preview. Every change is one compare-and-set, so two processes can never both win.
//
//   requested -> starting -> running -> stopped | failed
//   requested, starting -> stopped | failed
import os from "node:os";
import { isDuplicateKey } from "../db/connection.js";
import { BotError } from "../errors.js";
import { Preview, Task } from "../models/index.js";
import { redact } from "../redact.js";
import { findById } from "../repositories/tasks.js";
import { record } from "./tasks.js";

export const MAX_PREVIEWS = 3; // on one PC
const REQUEST_MS = 60_000;
const KEEP_MS = 7 * 24 * 3600_000;

const after = { returnDocument: "after", runValidators: true };
const ended = (state, code, message) => ({
  live: false, state, code, finished_at: new Date(), delete_at: new Date(Date.now() + KEEP_MS),
  ...(message && { message: redact(message).slice(0, 1000) }),
});
const FREE = { slot: 1, leases: 1, attention: 1, phase: 1, urls: 1 };

export const livePreview = (task) => Preview.findOne({ task, live: true }).lean();
export const lastPreview = (task) => Preview.findOne({ task }).sort({ created_at: -1 }).lean();
export const hasLive = (host = os.hostname()) => Preview.exists({ live: true, host });
export const requested = (host) => Preview.find({ live: true, host, state: "requested", stop_requested: { $ne: true }, expires_at: { $gt: new Date() } }).sort({ created_at: 1 }).lean();
export const abandoned = (host) => Preview.find({ live: true, host, state: { $in: ["starting", "running"] }, "leases.run.until": { $lte: new Date() } }).lean();

export const expireRequests = (host) =>
  Preview.updateMany({ live: true, host, state: "requested", expires_at: { $lte: new Date() } }, { $set: ended("failed", "NOT_PICKED_UP", "Preview chalane wala process waqt par nahi aaya. Dashboard ka terminal dekhein."), $unset: FREE });

// A free slot is found by trying: the unique index decides, also between two dashboards.
export async function requestPreview(task, plan, { actor, phone, isPublic, host = os.hostname() }) {
  await expireRequests(host);
  for (let slot = 1; slot <= MAX_PREVIEWS; slot++) {
    try {
      return (await Preview.create({
        project: task.project, task: task._id, host, slot, requested_by: actor, expires_at: new Date(Date.now() + REQUEST_MS),
        hash: plan.hash, config_hash: plan.config_hash, worktree: plan.dir, head: plan.head, phone, public: isPublic,
      })).toObject();
    } catch (e) {
      if (!isDuplicateKey(e)) throw e;
      if (await livePreview(task._id)) throw new BotError("PREVIEW_EXISTS", "Is task ka preview pehle se chal raha hai.");
    }
  }
  throw new BotError("PREVIEW_LIMIT", `Is PC par pehle se ${MAX_PREVIEWS} previews hain. Pehle koi ek band karein.`);
}

export async function takePreview(id, owner, leaseMs) {
  const now = Date.now();
  return Preview.findOneAndUpdate(
    { _id: id, live: true, state: "requested", stop_requested: { $ne: true }, expires_at: { $gt: new Date(now) } },
    { $set: { state: "starting", started_at: new Date(now), leases: { run: { owner, until: new Date(now + leaseMs) } } } }, after
  ).lean();
}

const mine = (id, owner) => ({ _id: id, live: true, "leases.run.owner": owner });
// null = it is no longer ours: another supervisor took it over.
export const updatePreview = (id, owner, set) => Preview.findOneAndUpdate(mine(id, owner), { $set: set }, after).lean();
export const renewPreview = (id, owner, leaseMs, set = {}) => updatePreview(id, owner, { ...set, "leases.run.until": new Date(Date.now() + leaseMs) });
export const finishPreview = (id, owner, state, { code, message, services }) =>
  Preview.findOneAndUpdate(mine(id, owner), { $set: { ...ended(state, code, message), ...(services && { services }) }, $unset: FREE }, after).lean();

// Taking over makes a supervisor that was only slow stop its own processes.
export const takeOver = (id, owner, leaseMs) => Preview.findOneAndUpdate(
  { _id: id, live: true, "leases.run.until": { $lte: new Date() } },
  { $set: { leases: { run: { owner, until: new Date(Date.now() + leaseMs) } } } }, after
).lean();
// The next supervisor round after a short while tries again.
export const needAttention = (id, owner, text, set = {}) => updatePreview(id, owner, { ...set, attention: text.slice(0, 500), "leases.run.until": new Date(Date.now() + 15_000) });

// Always allowed. A request nobody has taken yet ends at once; a running one is ended by its supervisor.
export async function stopPreview(task) {
  const waiting = await Preview.findOneAndUpdate({ task, live: true, state: "requested" }, { $set: ended("stopped", "STOP_REQUESTED"), $unset: FREE }, after).lean();
  return waiting ?? Preview.findOneAndUpdate({ task, live: true }, { $set: { stop_requested: true } }, after).lean();
}

// Shows it on the task's history and Discord card. preview: null when it has ended.
export async function announce(taskId, preview, note) {
  const task = await findById(taskId);
  if (!preview && !task.preview) return;
  await record(task, { type: "preview", ...(preview ? { set: { preview } } : { unset: { preview: 1 } }), note });
}

export const taskOf = (id) => Task.findById(id).lean();
