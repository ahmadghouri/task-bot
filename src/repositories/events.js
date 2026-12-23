import { TaskEvent } from "../models/index.js";

// Status of each task at a moment, replayed from its history. Tasks without history before it are left out.
export async function statesAt(tasks, end) {
  const at = (status) => ({ $max: { $cond: [{ $eq: ["$to", status] }, "$created_at", null] } });
  const rows = await TaskEvent.aggregate([
    { $match: { task: { $in: tasks }, created_at: { $lt: end }, to: { $type: "string" } } },
    { $sort: { task: 1, seq: 1 } },
    { $group: { _id: "$task", status: { $last: "$to" }, seq: { $last: "$seq" }, since: { $last: "$created_at" }, review_at: at("review") } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r]));
}

// resume_task writes this when the folder of a task changes; it says nothing about the work.
const FOLDER_NOTE = /^Kaam ka folder:/;

// The newest note since the task was blocked: the first reason may have been replaced by an update.
export async function blockedReason(task, sinceSeq, end) {
  const event = await TaskEvent.findOne({
    task, seq: { $gte: sinceSeq }, created_at: { $lt: end }, type: { $in: ["status", "progress"] }, note: { $type: "string", $ne: "", $not: FOLDER_NOTE },
  }).sort({ seq: -1 }).select("note").lean();
  return event?.note;
}

// finish_task writes "PR <url>" each time it publishes; only the first one opened the PR.
export const PR_NOTE = /^PR (https?:\/\/\S+?)( \(draft\))?(?:\. |$)/;
export async function isFirstPublish({ task, seq, note }) {
  const start = note.match(PR_NOTE)[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return !(await TaskEvent.exists({ task, seq: { $lt: seq }, note: new RegExp(`^PR ${start}(?:$|[ .])`) }));
}
