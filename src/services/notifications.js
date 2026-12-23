import { inTransaction } from "../db/connection.js";
import { withLease } from "../db/lease.js";
import { send } from "../discord.js";
import { setting } from "../env.js";
import { NotificationJob, Task } from "../models/index.js";
import { countPending, nextFor, tasksWithDueJobs } from "../repositories/notifications.js";
import { findById } from "../repositories/tasks.js";

const MAX_DELAY = 60 * 60_000;
export const retryDelay = (attempts) => Math.round(Math.min(15_000 * 2 ** attempts, MAX_DELAY) * (0.8 + Math.random() * 0.2));

// Messages of one task go out one by one and in order, so they stay in one ticket.
// force: a tool call tries at once; the worker respects the backoff.
export async function deliver(taskId, { force = false, wait = 0 } = {}) {
  if (!setting("DISCORD_WEBHOOK_URL")) return "DISCORD_WEBHOOK_URL set nahi (.env), Discord skip";
  try {
    return await withLease(Task, taskId, "deliver", { ttl: 60_000, wait }, () => drain(taskId, force));
  } catch (e) {
    return `queue mein hai (${e.message})`;
  }
}

async function drain(taskId, force) {
  let rejected = "";
  for (;;) {
    const job = await nextFor(taskId);
    if (!job) return rejected || "done";
    if (!force && job.next_attempt_at > new Date()) return "queue mein hai";
    const r = await send(await findById(taskId), job.payload);
    if (r.retryLater) {
      await NotificationJob.updateOne({ _id: job._id }, { $inc: { attempts: 1 }, $set: { last_error: r.note, next_attempt_at: new Date(Date.now() + retryDelay(job.attempts)) } });
      return `${r.note}. ${await countPending({ task: taskId })} message queue mein, khud dobara try hoga`;
    }
    if (r.note) rejected = r.note;
    await inTransaction(async (session) => {
      const result = r.note ? { status: "failed", last_error: r.note } : { status: "sent", sent_at: new Date() };
      await NotificationJob.updateOne({ _id: job._id }, { $inc: { attempts: 1 }, $set: result }, { session });
      if (r.discord) await Task.updateOne({ _id: taskId }, { $set: { discord: r.discord } }, { session });
    });
  }
}

export async function deliverDue() {
  for (const id of await tasksWithDueJobs()) await deliver(id);
}
