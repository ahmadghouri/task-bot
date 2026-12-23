import { NotificationJob } from "../models/index.js";

export const nextFor = (task) => NotificationJob.findOne({ task, status: "pending" }).sort({ seq: 1 }).lean();
export const countPending = (filter) => NotificationJob.countDocuments({ ...filter, status: "pending" });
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
