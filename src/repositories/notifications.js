import { NotificationJob } from "../models/index.js";

export const CARD_SEQ = 0; // messages start at 1
const message = { seq: { $gt: CARD_SEQ } };

// The card goes last: the first message creates the ticket, and a new message opens an archived thread again.
export const nextFor = async (task) =>
  (await NotificationJob.findOne({ task, status: "pending", ...message }).sort({ seq: 1 }).lean()) || NotificationJob.findOne({ task, status: "pending", seq: CARD_SEQ }).lean();
export const countPending = (filter) => NotificationJob.countDocuments({ ...filter, status: "pending", ...message });
export const lastFailed = (project) => NotificationJob.findOne({ project, status: "failed" }).sort({ updated_at: -1 }).lean();

export async function tasksWithDueJobs(limit = 20) {
  const rows = await NotificationJob.aggregate([
    { $match: { status: "pending", next_attempt_at: { $lte: new Date() } } },
    { $sort: { next_attempt_at: 1 } },
    { $limit: 200 },
    { $group: { _id: "$task" } },
    { $limit: limit },
  ]);
  return rows.map((r) => r._id);
}
