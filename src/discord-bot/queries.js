import { isActive, STATUSES } from "../domain/status.js";
import { BotError } from "../errors.js";
import { Project, Task } from "../models/index.js";
import { blockedReason, statesAt } from "../repositories/events.js";
import { countPending } from "../repositories/notifications.js";
import { clean } from "../reports/text.js";

const FIELDS = "project number title status issue issue_url branch pr_url worktree started_at updated_at";

// -> [{ _id, name }]: every project, or the ones with the given name.
export async function findProjects(name) {
  const all = await Project.find().select("name").sort({ name: 1, _id: 1 }).lean();
  if (!name) return all;
  const hit = all.filter((p) => p.name.toLowerCase() === name.trim().toLowerCase());
  if (!hit.length) throw new BotError("PROJECT_NOT_FOUND", `Project '${clean(name, 60)}' nahi mila. Maujood: ${all.slice(0, 20).map((p) => clean(p.name, 60)).join(", ") || "koi nahi"}`);
  return hit;
}

const inProjects = (projects) => ({ project: { $in: projects.map((p) => p._id) } });

export async function pageOfTasks(projects, page, size, status) {
  const filter = { ...inProjects(projects), ...(status && { active: true, status }) };
  const [tasks, total] = await Promise.all([
    Task.find(filter).select(FIELDS).sort({ active: -1, updated_at: -1, _id: 1 }).skip((page - 1) * size).limit(size).lean(),
    Task.countDocuments(filter),
  ]);
  return { tasks, total, pages: Math.max(1, Math.ceil(total / size)) };
}

// Text of the block and the time it began, per task id.
export async function whyBlocked(tasks) {
  const now = new Date();
  const states = await statesAt(tasks.map((t) => t._id), now);
  const reasons = await Promise.all([...states].map(async ([id, s]) => [id, { since: s.since, reason: clean(await blockedReason(s._id, s.seq, now)) }]));
  return new Map(reasons);
}

export async function countByStatus(projects) {
  const rows = await Task.aggregate([
    { $match: { ...inProjects(projects), active: true } },
    { $group: { _id: { project: "$project", status: "$status" }, n: { $sum: 1 } } },
  ]);
  const order = STATUSES.filter(isActive);
  const counts = projects.map((p) => ({
    name: p.name,
    statuses: rows.filter((r) => r._id.project.equals(p._id)).map((r) => [r._id.status, r.n]).sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])),
  }));
  return { counts, queued: await countPending(inProjects(projects)) };
}

export const findByNumber = (projects, number) => Task.find({ ...inProjects(projects), number }).select(FIELDS).limit(20).lean();
