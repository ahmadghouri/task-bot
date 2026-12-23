// Records around one task: its Discord messages, and the tasks it is linked to.
import mongoose from "mongoose";
import { NotificationJob, Task } from "../../models/index.js";
import { CARD_SEQ } from "../../repositories/notifications.js";
import { iso, MAX_MS, num, ofTask, text } from "./task-detail-shared.js";

const MAX_JOBS = 1000;
const MAX_LINKS = 50;

const JOB_FIELDS = "status attempts last_error next_attempt_at sent_at updated_at";
const errorOf = (j) => (j?.last_error && j.status !== "sent" ? { status: j.status, attempts: num(j.attempts), error: text(j.last_error, 1000), at: iso(j.updated_at) } : null);

// state and counts are about messages: none, pending (one still waits), or the result of the newest one.
// The card is one job that is used again for every change, so it is shown apart. It goes out after all messages.
export async function notifications(task) {
  const [rows, card] = await Promise.all([
    NotificationJob.find({ ...ofTask(task), seq: { $gt: CARD_SEQ } }).select(JOB_FIELDS).sort({ seq: -1 }).limit(MAX_JOBS + 1).maxTimeMS(MAX_MS).lean(),
    NotificationJob.findOne({ ...ofTask(task), seq: CARD_SEQ }).select(JOB_FIELDS).maxTimeMS(MAX_MS).lean(),
  ]);
  const jobs = rows.slice(0, MAX_JOBS);
  const count = (status) => jobs.filter((j) => j.status === status).length;
  const waiting = jobs.findLast((j) => j.status === "pending"); // the oldest message goes first
  const next = waiting ?? (card?.status === "pending" ? card : null);
  return {
    state: waiting ? "pending" : jobs[0]?.status ?? "none",
    pending: count("pending"), sent: count("sent"), failed: count("failed"),
    last_sent_at: iso(jobs.find((j) => j.sent_at)?.sent_at),
    next_attempt_at: iso(next?.next_attempt_at), // of the job that really goes next, message or card
    last_error: errorOf(jobs.find(errorOf)),
    card: card && { status: text(card.status, 40), last_sent_at: iso(card.sent_at), last_error: errorOf(card) },
    truncated: rows.length > MAX_JOBS,
  };
}

const LINK_FIELDS = "number title status";
const toLink = (t) => ({ id: String(t._id), number: num(t.number), title: text(t.title, 200), status: text(t.status, 40) });

// A linked task outside the allowed projects is left out, as if it did not exist.
export async function linkedTasks(task, projects) {
  const inside = { project: { $in: projects } };
  const isId = (v) => v instanceof mongoose.Types.ObjectId;
  const parent = isId(task.parent) ? String(task.parent) : null;
  const needs = [...new Set((Array.isArray(task.depends_on) ? task.depends_on : []).filter(isId).map(String))];
  const wanted = [...new Set([...needs.slice(0, MAX_LINKS), ...(parent ? [parent] : [])])];
  const [found, children] = await Promise.all([
    wanted.length ? Task.find({ ...inside, _id: { $in: wanted } }).select(LINK_FIELDS).limit(wanted.length).maxTimeMS(MAX_MS).lean() : [],
    Task.find({ ...inside, parent: task._id }).select(LINK_FIELDS).sort({ number: 1, _id: 1 }).limit(MAX_LINKS + 1).maxTimeMS(MAX_MS).lean(),
  ]);
  const byId = new Map(found.map((t) => [String(t._id), toLink(t)]));
  return {
    parent: byId.get(parent) ?? null,
    depends_on: { items: needs.map((id) => byId.get(id)).filter(Boolean).slice(0, MAX_LINKS), truncated: needs.length > MAX_LINKS },
    subtasks: { items: children.slice(0, MAX_LINKS).map(toLink), truncated: children.length > MAX_LINKS },
  };
}
