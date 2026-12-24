import { taskCard } from "../cards/task-card.js";
import { inTransaction } from "../db/connection.js";
import { withLease } from "../db/lease.js";
import { editCard, send, webhookOf } from "../discord.js";
import { NotificationJob, Project, Task } from "../models/index.js";
import { redact } from "../redact.js";
import { CARD_SEQ, countPending, nextFor, tasksWithDueJobs } from "../repositories/notifications.js";
import { findById } from "../repositories/tasks.js";
import { outdated } from "../version.js";

const MAX_DELAY = 60 * 60_000;
export const retryDelay = (attempts) => Math.round(Math.min(15_000 * 2 ** attempts, MAX_DELAY) * (0.8 + Math.random() * 0.2));

// One card job per task, used again for every change: updates never pile up, the last state is what gets sent.
export async function queueCard(session, task) {
  const key = { task: task._id, seq: CARD_SEQ };
  const waiting = await NotificationJob.updateOne({ ...key, status: "pending" }, { $set: { card_version: task.version } }, { session });
  if (waiting.matchedCount) return; // keeps its backoff
  await NotificationJob.updateOne(
    key,
    { $set: { status: "pending", card_version: task.version, attempts: 0, next_attempt_at: new Date() }, $unset: { last_error: 1 }, $setOnInsert: { project: task.project, kind: "card" } },
    { session, upsert: true }
  );
}

// Messages of one task go out one by one and in order, so they stay in one ticket.
// force: a tool call tries at once; the worker respects the backoff.
export async function deliver(taskId, { force = false, wait = 0 } = {}) {
  try {
    const { project } = await findById(taskId);
    const { name } = await Project.findById(project).select("name").lean();
    const hook = webhookOf(name);
    if (!hook) return "DISCORD_WEBHOOK_URL set nahi (.env), Discord skip";
    if (outdated()) return "queue mein hai (ye bot process purana hai)"; // it may not know this channel or message
    return await withLease(Task, taskId, "deliver", { ttl: 60_000, wait }, () => drain(taskId, force, hook));
  } catch (e) {
    return `queue mein hai (${e.message})`;
  }
}

async function drain(taskId, force, hook) {
  let rejected = "";
  for (;;) {
    const job = await nextFor(taskId);
    if (!job) return rejected || "done";
    if (!force && job.next_attempt_at > new Date()) return "queue mein hai";
    const task = await findById(taskId);
    const r = job.kind === "card" ? await updateCard(hook, task) : await send(hook, task, await payloadOf(job, task));
    if (r.retryLater) {
      await NotificationJob.updateOne({ _id: job._id }, { $inc: { attempts: 1 }, $set: { last_error: r.note, next_attempt_at: new Date(Date.now() + retryDelay(job.attempts)) } });
      const left = await countPending({ task: taskId });
      return `${r.note}. ${left ? `${left} message` : "Card ka update"} queue mein, khud dobara try hoga`;
    }
    if (r.note) rejected = r.note;
    await inTransaction((session) => (job.kind === "card" ? cardDone(session, job, r) : messageDone(session, job, task, r)));
  }
}

async function cardOf(task) {
  const project = await Project.findById(task.project).select("name").lean();
  return redact(taskCard(task, project.name));
}

// The first message carries no card of its own: it is built when it is sent, so a delay never shows an old state.
const payloadOf = async ({ payload }, task) => (payload.card ? { ...payload, embed: await cardOf(task) } : payload);

const updateCard = async (hook, task) => (task.discord?.message_id ? editCard(hook, task, await cardOf(task)) : {});

const outcome = (r) => (r.note ? { status: "failed", last_error: r.note } : { status: "sent", sent_at: new Date() });

async function messageDone(session, job, sentTask, r) {
  await NotificationJob.updateOne({ _id: job._id }, { $inc: { attempts: 1 }, $set: outcome(r) }, { session });
  if (!r.discord) return;
  // The message opened the thread again, so a card that Discord refused while it was archived gets another chance.
  await NotificationJob.updateOne({ task: job.task, seq: CARD_SEQ, status: "failed" }, { $set: { status: "pending", attempts: 0, next_attempt_at: new Date() } }, { session });
  const { message_id, ...ticket } = r.discord;
  const discord = { ...ticket, ...(job.payload.card && message_id && { message_id }) };
  const set = Object.fromEntries(Object.entries(discord).map(([k, v]) => [`discord.${k}`, v]));
  const now = await Task.findOneAndUpdate({ _id: sentTask._id }, { $set: set }, { session, returnDocument: "after", timestamps: false }).lean();
  // A change made while the first card was on its way could not know its id yet.
  if (discord.message_id && now.version !== sentTask.version) await queueCard(session, now);
}

async function cardDone(session, job, r) {
  // A newer version was asked for in the meantime: the job stays pending and runs again.
  await NotificationJob.updateOne({ _id: job._id, card_version: job.card_version }, { $inc: { attempts: 1 }, $set: outcome(r) }, { session });
  if (r.gone) await Task.updateOne({ _id: job.task }, { $unset: { "discord.message_id": 1 } }, { session, timestamps: false });
}

export async function deliverDue() {
  for (const id of await tasksWithDueJobs()) await deliver(id);
}
