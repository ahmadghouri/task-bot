import { inTransaction, isDuplicateKey } from "../db/connection.js";
import { canMove, isActive } from "../domain/status.js";
import { setting } from "../env.js";
import { BotError } from "../errors.js";
import { NotificationJob, Project, Task, TaskEvent } from "../models/index.js";
import { redact } from "../redact.js";
import { titleKey } from "../util.js";

const duplicate = () => new BotError("DUPLICATE_TASK", "Isi title, issue ya branch ka task pehle se chal raha hai. resume_task chalao.");

// The task, its history and its Discord message are saved together or not at all.
async function saveChange(session, task, { type, from, to, note, notify }) {
  const ids = { project: task.project, task: task._id, seq: task.version };
  await TaskEvent.create([{ ...ids, type, from, to, note: note && redact(note).slice(0, 5000) }], { session });
  if (notify && setting("DISCORD_WEBHOOK_URL")) await NotificationJob.create([{ ...ids, payload: redact(notify) }], { session });
}

export async function createTask(project, fields, { type = "created", note } = {}) {
  try {
    return await inTransaction(async (session) => {
      const p = await Project.findByIdAndUpdate(project._id, { $inc: { task_seq: 1 } }, { returnDocument: "after", session }).lean();
      const [doc] = await Task.create([{
        ...fields, project: project._id, number: p.task_seq, title_key: titleKey(fields.title), active: isActive(fields.status), version: 1,
      }], { session });
      const task = doc.toObject();
      await saveChange(session, task, { type, to: task.status, note });
      return task;
    });
  } catch (e) {
    throw isDuplicateKey(e) ? duplicate() : e;
  }
}

async function change(task, filter, update, event) {
  try {
    return await inTransaction(async (session) => {
      const next = await Task.findOneAndUpdate({ _id: task._id, ...filter }, { ...update, $inc: { version: 1, ...update.$inc } }, { returnDocument: "after", runValidators: true, session }).lean();
      if (!next) throw new BotError("STALE_TASK", "Task ka status is dauran kisi aur ne badal diya. task_status dekh kar dobara try karo.");
      await saveChange(session, next, event);
      return next;
    });
  } catch (e) {
    throw isDuplicateKey(e) ? duplicate() : e;
  }
}

// Compare-and-set: succeeds only if the status is still the one the caller saw.
export function transition(task, to, { set, unset, inc, note, notify } = {}) {
  if (!canMove(task.status, to)) throw new BotError("INVALID_TRANSITION", `TB-${task.number} '${task.status}' se '${to}' nahi ho sakta.`);
  const update = { $set: { ...set, status: to, active: isActive(to) }, ...(unset && { $unset: unset }), ...(inc && { $inc: inc }) };
  return change(task, { status: task.status }, update, { type: "status", from: task.status, to, note, notify });
}

// when: extra condition on the stored task; STALE_TASK if it no longer holds.
export const record = (task, { type = "progress", set = {}, unset, note, notify, when = {} } = {}) => change(task, when, { $set: set, ...(unset && { $unset: unset }) }, { type, note, notify });

export const advance = (task, to, options) => (task.status === to ? record(task, options) : transition(task, to, options));
