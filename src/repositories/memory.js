import { TaskEvent, TaskMemory, TestRun } from "../models/index.js";

export const entriesOf = (task) => TaskMemory.find({ task }).sort({ seq: 1 }).lean(); // the number per task is capped

// Newest run of each check. Only what the bot itself ran.
export async function latestRuns(task) {
  const rows = await TestRun.aggregate([
    { $match: { task, source: { $ne: "reported" } } },
    { $sort: { created_at: -1 } },
    { $group: { _id: { check: { $ifNull: ["$check", "test"] }, source: "$source" }, run: { $first: "$$ROOT" } } },
    { $sort: { "_id.check": 1, "_id.source": -1 } },
  ]);
  return rows.map((r) => ({ ...r.run, check: r._id.check }));
}

export const latestReports = (task, limit) => TestRun.find({ task, source: "reported" }).sort({ created_at: -1, _id: -1 }).limit(limit).lean();
export const countReports = (task) => TestRun.countDocuments({ task, source: "reported" });
export const handoversOf = (task, limit) => TaskEvent.find({ task, type: "handover" }).sort({ seq: -1 }).limit(limit).select("note created_at").lean();
