// Shared by the queries of one task's page: params, access check and safe text.
import { z } from "zod";
import { BotError } from "../../errors.js";
import { Task } from "../../models/index.js";
import { redact } from "../../redact.js";
import { clean } from "../../reports/text.js";

export const MAX_MS = 5000; // longest time one query may run

export const idParam = z.string().regex(/^[0-9a-f]{24}$/i);
export const pageParams = {
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};

const notFound = () => new BotError("TASK_NOT_FOUND", "Task nahi mila.");

// Checks the params and finds the task inside the allowed projects.
// A malformed id, an unknown id and another project's id all give the same error.
export async function openTask({ projects } = {}, schema, params, fields = "_id project") {
  if (!Array.isArray(projects)) throw new BotError("PROJECTS_REQUIRED", "projects ki list lazmi hai.");
  const parsed = schema.safeParse(params ?? {});
  if (!parsed.success) {
    const wrong = parsed.error.issues.filter((i) => i.path[0] !== "id");
    if (!wrong.length) throw notFound();
    const names = wrong.map((i) => i.path[0]).filter(Boolean);
    throw new BotError("PARAMS_INVALID", names.length ? `Ghalat params: ${names.join(", ")}` : "Ghalat params.");
  }
  const task = await Task.findOne({ _id: parsed.data.id, project: { $in: projects } }).select(fields).maxTimeMS(MAX_MS).lean();
  if (!task) throw notFound();
  return { task, params: parsed.data };
}

// Filter for records of a task that was already checked.
export const ofTask = (task) => ({ task: task._id, project: task.project });

export async function pageOf(model, filter, sort, fields, { page, pageSize }, toItem) {
  const [rows, total] = await Promise.all([
    model.find(filter).select(fields).sort(sort).skip((page - 1) * pageSize).limit(pageSize).maxTimeMS(MAX_MS).lean(),
    model.countDocuments(filter).maxTimeMS(MAX_MS),
  ]);
  return { items: rows.map(toItem), total, page, pageSize };
}

export const text = (v, max) => (typeof v === "string" && clean(v, max)) || null;
export const num = (v) => (Number.isFinite(v) ? v : null);
export const bool = (v) => (typeof v === "boolean" ? v : null);
export const iso = (v) => (v instanceof Date && !isNaN(v) ? v.toISOString() : null);
export const span = (from, to) => (from && to && to >= from ? to - from : null);

// Like clean(), but keeps line breaks and indentation. Secrets go first: a key can span several lines.
// Each break becomes a marker for one clean() call, because a call per line is slow. "<" also ends a path.
export function multiline(v, max) {
  if (typeof v !== "string") return { text: null, truncated: false };
  const safe = redact(v).replace(/\uE000/g, "").replace(/\r\n?/g, "\n");
  const marked = safe.slice(0, max).replace(/\n([ \t]*)/g, (_, indent) => ` <\uE000${indent.length}> `);
  const text = clean(marked, Infinity).replace(/ ?<\uE000(\d+)> ?/g, (_, n) => "\n" + " ".repeat(n)).trim();
  return { text: text || null, truncated: safe.length > max };
}

// Only plain web links. One that holds a login or a secret is dropped, not repaired.
export function webUrl(v) {
  if (typeof v !== "string" || !URL.canParse(v)) return null;
  const u = new URL(v);
  return /^https?:$/.test(u.protocol) && !u.username && !u.password && redact(u.href) === u.href ? u.href : null;
}
