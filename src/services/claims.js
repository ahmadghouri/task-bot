// One live agent per task. A claim belongs to an owner (MCP session or run id), is renewed while that process lives,
// and expires by itself after a crash. withLease (db/lease.js) covers one tool call, a claim covers all work on a task.
import { inTransaction } from "../db/connection.js";
import { isStartable } from "../domain/ready.js";
import { setting } from "../env.js";
import { BotError } from "../errors.js";
import { AgentSession, Project, Task, TaskEvent } from "../models/index.js";
import { redact } from "../redact.js";
import { CONFIG_FILE, projectConfig } from "../repo.js";
import { humanDuration } from "../util.js";

const DEFAULT_LIMIT = 3;
const claimants = new Set(); // owners of this process that have claimed something
const ended = new Set(); // owners that are shutting down

export const claimMs = () => {
  const seconds = Number(setting("TASKBOT_CLAIM_SECONDS"));
  return (seconds >= 3 ? seconds : 600) * 1000;
};
export const hasClaimed = (owner) => claimants.has(owner);
const isLive = (lease) => Boolean(lease && lease.until > new Date());
export const liveClaim = (task) => (isLive(task.leases?.work) ? task.leases.work : null);

export function claimLimit(repo) {
  const { max_agents: max = DEFAULT_LIMIT } = projectConfig(repo);
  if (!Number.isInteger(max) || max < 1) throw new BotError("CONFIG_INVALID", `${CONFIG_FILE} mein max_agents 1 ya us se bara number hona chahiye.`);
  return max;
}

// The session record is written after a session's first tool call, so it can be missing.
async function describeOwner(owner) {
  const s = await AgentSession.findById(owner).lean();
  return { name: s?.client || "doosra agent", seen: s?.last_seen_at };
}

async function claimedError(task, { owner, until }) {
  const { name, seen } = await describeOwner(owner);
  const left = until - Date.now();
  const time = humanDuration(Math.max(1, Math.ceil(left / 60_000)) * 60_000);
  // A living process renews every fifth of the time, so its claim is never far from full.
  const alive = left > claimMs() * 0.6;
  return new BotError("CLAIMED", [
    `TB-${task.number} "${task.title}" par ${name} kaam kar raha hai${seen ? ` (us ki aakhri tool call: ${humanDuration(Date.now() - seen)} pehle)` : ""}.`,
    alive
      ? `Us ka session abhi khula lagta hai, is liye claim khud barhta rahega. Wo session band ho ya release_task chalaye to task foran khali ho jayega; crash ho jaye to ${time} ke andar.`
      : `Us session se ab koi signal nahi aa raha. Claim ${time} mein khud khatam ho jayega, phir dobara try karo.`,
    "Intezar na karna ho to user se poocho. Sirf user ke saaf kehne par: resume_task (ya claim_task) ko takeover: true ke saath chalao.",
  ].join("\n"));
}

// Counts agents, not tasks: one agent alone is never limited.
export async function checkRoom(project, owner, limit = DEFAULT_LIMIT, { except, session } = {}) {
  if (limit === Infinity) return;
  const others = await Task.distinct("leases.work.owner", {
    project, active: true, ...(except && { _id: { $ne: except } }), "leases.work.owner": { $ne: owner }, "leases.work.until": { $gt: new Date() },
  }).session(session || null);
  if (others.length >= limit)
    throw new BotError("AGENT_LIMIT", `Is project mein ${others.length} doosre agent pehle se kaam kar rahe hain (had: ${limit}). Kisi ka kaam khatam hone do, ya us se release_task chalwao. Had user badal sakta hai: ${CONFIG_FILE} mein "max_agents".`);
}

// Throws when `owner` may not have the task. Returns the live claim that a takeover would end, if any.
// next: the task must be free and ready to start; the owner's own claim counts as taken (subagents can share one session).
export async function checkClaim(task, owner, { limit, takeover = false, next = false } = {}, session) {
  const held = liveClaim(task);
  if (next && !isStartable(task)) throw new BotError("NOT_READY", `TB-${task.number} ab '${task.status}' hai.`);
  if (held?.owner === owner && !next) return null;
  if (held && !takeover) throw await claimedError(task, held);
  if (held && isLive(task.leases.finish)) throw new BotError("LOCKED", `TB-${task.number} par finish_task abhi chal raha hai. Us ke khatam hone par dobara try karo.`);
  await checkRoom(task.project, owner, limit, { except: task._id, session });
  return held;
}

// Options: limit, takeover, next (see checkClaim), client = name for the history. Returns the task.
export async function claimTask(taskId, owner, { client, ...options } = {}) {
  const closing = () => new BotError("SHUTTING_DOWN", "Bot band ho raha hai, naya claim nahi liya.");
  if (ended.has(owner)) throw closing();
  claimants.add(owner);
  const claimed = await inTransaction(async (session) => {
    const task = await Task.findById(taskId).session(session).lean();
    if (!task?.active) throw new BotError("TASK_NOT_OPEN", task ? `Task TB-${task.number} '${task.status}' hai, is par kaam nahi ho sakta.` : "Ye task record mein nahi.");
    const previous = await checkClaim(task, owner, options, session);
    // Claims of one project write the same document, so two at once cannot both pass the limit: MongoDB repeats one of them.
    if (liveClaim(task)?.owner !== owner) await Project.updateOne({ _id: task.project }, { $inc: { claim_seq: 1 } }, { session });
    const next = await Task.findOneAndUpdate(
      { _id: task._id },
      { $set: { "leases.work": { owner, until: new Date(Date.now() + claimMs()) } }, ...(previous && { $inc: { version: 1 } }) },
      { returnDocument: "after", session, timestamps: Boolean(previous) }
    ).lean();
    if (previous) {
      const note = redact(`Takeover (user ke kehne par): ${(await describeOwner(previous.owner)).name} → ${client || "doosra agent"}`);
      await TaskEvent.create([{ project: task.project, task: task._id, seq: next.version, type: "takeover", note }], { session });
    }
    return next;
  });
  if (ended.has(owner)) { // shutdown began meanwhile
    await releaseTask(taskId, owner);
    throw closing();
  }
  return claimed;
}

// True when `owner` had the claim.
export async function releaseTask(taskId, owner) {
  const r = await Task.updateOne({ _id: taskId, "leases.work.owner": owner }, { $unset: { "leases.work": 1 } }, { timestamps: false });
  return r.modifiedCount > 0;
}

// Returns how many open tasks the owner still has. A claim that someone else took over is not renewed.
// An expired one is, as long as nobody took it: the PC may have been asleep.
export async function renewClaims(owner) {
  const r = await Task.updateMany(
    { "leases.work.owner": owner, active: true }, { $set: { "leases.work.until": new Date(Date.now() + claimMs()) } }, { timestamps: false }
  );
  return r.matchedCount;
}

// For shutdown: gives everything back and refuses new claims.
export async function releaseAll(owner) {
  ended.add(owner);
  if (!claimants.has(owner)) return;
  await Task.updateMany({ "leases.work.owner": owner }, { $unset: { "leases.work": 1 } }, { timestamps: false })
    .catch((e) => console.error(`[task-bot] claims release fail: ${redact(e.message)}`)); // then they expire
}
