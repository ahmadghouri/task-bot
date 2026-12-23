// Shared by the pulls and test-reports pages: who may see what, checked params, bounded pages.
import mongoose from "mongoose";
import { z } from "zod";
import { BotError } from "../../errors.js";
import { Project } from "../../models/index.js";
import { clean } from "../../reports/text.js";

export const MAX_ROWS = 10_000; // a list never counts or skips further than this
export const LIMITS = { maxTimeMS: 15_000 };

export const objectId = z.string().regex(/^[0-9a-f]{24}$/i, "must be an id");
export const paging = {
  page: z.coerce.number().int().min(1).default(1), // coerced: a URL only has text
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};

export function parseParams(schema, params) {
  const r = schema.safeParse(params ?? {});
  if (r.success) return r.data;
  const why = r.error.issues.map((i) => `${i.path.join(".") || "params"}: ${i.message}`).join("; ");
  throw new BotError("PARAMS_INVALID", clean(why));
}

// The allowed projects, narrowed to the asked one. A project the caller may not see gives the same as an unknown one: nothing.
export function scopeOf(projects, wanted) {
  if (!Array.isArray(projects) || projects.some((p) => !mongoose.isObjectIdOrHexString(p)))
    throw new BotError("PROJECTS_REQUIRED", "The list of allowed projects is missing or invalid.");
  const ids = projects.map((p) => new mongoose.Types.ObjectId(String(p)));
  return { $in: wanted ? ids.filter((id) => String(id) === wanted.toLowerCase()) : ids };
}

// -> { items, total, page, pageSize, truncated }. truncated: more than MAX_ROWS match, total and pages stop there.
export async function findPage(Model, filter, { page, pageSize, select, sort }) {
  const skip = (page - 1) * pageSize;
  const limit = Math.min(pageSize, MAX_ROWS - skip);
  const [found, items] = await Promise.all([
    Model.countDocuments(filter, { limit: MAX_ROWS + 1, ...LIMITS }),
    limit > 0 ? Model.find(filter, null, LIMITS).select(select).sort(sort).skip(skip).limit(limit).lean() : [],
  ]);
  return { items, total: Math.min(found, MAX_ROWS), page, pageSize, truncated: found > MAX_ROWS };
}

// -> Map of project id -> { id, name }
export async function projectRefs(ids) {
  const rows = await Project.find({ _id: { $in: ids } }, null, LIMITS).select("name").lean();
  return new Map(rows.map((p) => [String(p._id), { id: String(p._id), name: clean(p.name, 100) }]));
}

export const iso = (date) => (date ? new Date(date).toISOString() : null);
export const text = (value, max) => (typeof value === "string" && value ? clean(value, max) : null);
export const number = (value) => (Number.isFinite(value) ? value : null);
