// Helpers shared by the overview and the projects pages.
import mongoose from "mongoose";
import { z } from "zod";
import { isActive, STATUSES } from "../../domain/status.js";
import { BotError } from "../../errors.js";
import { Project, Task } from "../../models/index.js";
import { clean } from "../../reports/text.js";

const MAX_COUNTED_TASKS = 50_000;
const REPO = /^[a-z0-9.-]+(?:\/[\w.~-]+)+$/i;

// The caller must always say which projects may be seen. Aggregations do not cast, so only real ObjectIds pass.
export function scopeOf(scope) {
  const ids = scope?.projects;
  if (!Array.isArray(ids) || !ids.every((id) => id instanceof mongoose.Types.ObjectId)) throw new BotError("SCOPE_REQUIRED", "projects must be a list of project ObjectIds.");
  return ids;
}

// Only ever narrows the allowed list: an id outside it gives nothing, like one that does not exist.
export const projectId = z.string().regex(/^[0-9a-f]{24}$/i, "must be a project id");
export const narrow = (ids, wanted) => (wanted ? ids.filter((id) => String(id) === wanted.toLowerCase()) : ids);

export function parseParams(schema, params = {}) {
  const r = schema.safeParse(params);
  if (r.success) return r.data;
  throw new BotError("BAD_PARAMS", clean(r.error.issues.map((i) => `${i.path.join(".") || "params"}: ${i.message}`).join("; ")));
}

export const text = (value, max) => clean(value, max) || null;
export const iso = (date) => date?.toISOString() ?? null;
export const webUrl = (url) => (/^https?:\/\/[^\s@]+$/.test(url || "") ? text(url, 500) : null);

// A "local:" key is a folder on somebody's PC, so it is never shown.
export const repoOf = (key) => (REPO.test(key) ? text(key, 500) : null);
export const projectRef = (p) => ({ id: String(p._id), name: clean(p.name, 100), repo: repoOf(p.key) });

export async function projectRefs(ids) {
  const rows = await Project.find({ _id: { $in: ids } }).select("name key").lean();
  return new Map(rows.map((p) => [String(p._id), projectRef(p)]));
}

const noTasks = () => ({ total: 0, active: 0, statuses: Object.fromEntries([...STATUSES, "other"].map((s) => [s, 0])) });

// -> { all, byProject, truncated }. A status this version does not know is counted under "other".
export async function countTasks(ids) {
  const rows = await Task.aggregate([
    { $match: { project: { $in: ids } } },
    { $limit: MAX_COUNTED_TASKS + 1 },
    { $group: { _id: { project: "$project", status: "$status" }, n: { $sum: 1 } } },
  ]);
  const all = noTasks();
  const byProject = new Map(ids.map((id) => [String(id), noTasks()]));
  for (const { _id, n } of rows)
    for (const c of [all, byProject.get(String(_id.project))]) {
      const known = STATUSES.includes(_id.status);
      c.total += n;
      c.statuses[known ? _id.status : "other"] += n;
      if (known && isActive(_id.status)) c.active += n;
    }
  return { all, byProject, truncated: all.total > MAX_COUNTED_TASKS };
}
