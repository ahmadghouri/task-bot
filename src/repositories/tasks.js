import { Task } from "../models/index.js";

export const findActiveByTitle = (project, title_key) => Task.findOne({ project, title_key, active: true }).lean();
export const findActiveByIssue = (project, issue) => Task.findOne({ project, issue, active: true }).lean();
export const findById = (id) => Task.findById(id).lean();

// A branch or issue can have an old finished task; the running one wins.
export const findByIssue = (project, issue) => Task.findOne({ project, issue }).sort({ active: -1, created_at: -1 }).lean();
export const findByBranch = (project, branch) => Task.findOne({ project, branch }).sort({ active: -1, created_at: -1 }).lean();

export const findToSync = (project) =>
  Task.find({ project, pr_url: { $type: "string" }, status: { $in: ["in_progress", "testing_failed", "blocked", "review", "merged"] } })
    .sort({ updated_at: 1 }).limit(50).lean();

// "testing" without a live finish lease: the agent died during the tests.
export const findStuckTesting = (project) =>
  Task.find({
    ...(project && { project }),
    status: "testing",
    $or: [{ "leases.finish": { $exists: false } }, { "leases.finish.until": { $lte: new Date() } }],
  }).limit(50).lean();

export const PAGE_SIZE = 20;
export async function listTasks(project, page) {
  const [tasks, total] = await Promise.all([
    Task.find({ project }).select("-description -checklist").sort({ active: -1, updated_at: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean(),
    Task.countDocuments({ project }),
  ]);
  return { tasks, total, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}
