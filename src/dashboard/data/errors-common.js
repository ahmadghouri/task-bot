// Shared by the "errors" page queries: scope, params, paging and safe text.
import { z } from "zod";
import { setting } from "../../env.js";
import { BotError } from "../../errors.js";
import { Project, Task } from "../../models/index.js";
import { clean } from "../../reports/text.js";

export const MAX_ROWS = 10_000; // a list never counts or pages further than this
export const MAX_MS = 5000; // per query

// Numbers may arrive as text from a query string.
export const paging = {
  page: z.coerce.number().int().min(1).max(MAX_ROWS).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};
export const projectFilter = { project: z.string().regex(/^[a-f\d]{24}$/i).optional() };

// The message names the wrong fields, never their values.
export function parse(schema, params) {
  const r = schema.safeParse(params ?? {});
  if (r.success) return r.data;
  const names = r.error.issues.flatMap((i) => (i.path.length ? [i.path.join(".")] : i.keys || []));
  throw new BotError("PARAMS_INVALID", `Ghalat parameter: ${clean([...new Set(names)].join(", "), 100) || "?"}`);
}

// The project ids to search. A project the caller may not see gives an empty list, like one that does not exist.
export function scope(ctx, project) {
  if (!Array.isArray(ctx?.projects)) throw new BotError("PROJECTS_REQUIRED", "projects ki list lazmi hai.");
  return project ? ctx.projects.filter((p) => String(p) === project.toLowerCase()) : ctx.projects;
}

export const iso = (date) => date?.toISOString() ?? null;

const URI = /\b(?:mongodb(?:\+srv)?:\/\/|[a-z][a-z0-9+.-]*:\/\/[^\s/@]*@)\S+/gi;
const SECRETS = ["MONGO_URI", "DISCORD_WEBHOOK_URL", "DISCORD_BOT_TOKEN", "GITHUB_WEBHOOK_SECRET"];

// redact() only knows secrets from real env vars; this also covers the ones in .env. Newlines become spaces.
export function errorCleaner() {
  const secrets = SECRETS.map((n) => setting(n).trim()).filter((v) => v.length >= 8);
  return (text) => {
    if (!text) return null;
    let s = String(text);
    for (const secret of secrets) s = s.split(secret).join("[REDACTED]");
    return clean(s.replace(URI, "[REDACTED]"), 500) || null;
  };
}

// One page of documents, plus the total up to MAX_ROWS.
export async function pageOf(Model, filter, { page, pageSize }, { sort, select }) {
  const skip = (page - 1) * pageSize;
  const [rows, count] = await Promise.all([
    skip >= MAX_ROWS ? [] : Model.find(filter).select(select).sort({ ...sort, _id: -1 }).skip(skip).limit(Math.min(pageSize, MAX_ROWS - skip)).maxTimeMS(MAX_MS).lean(),
    Model.countDocuments(filter).limit(MAX_ROWS + 1).maxTimeMS(MAX_MS),
  ]);
  return { rows, total: Math.min(count, MAX_ROWS), page, pageSize, truncated: count > MAX_ROWS };
}

export const emptyPage = ({ page, pageSize }) => ({ items: [], total: 0, page, pageSize, truncated: false });

// Names for the project and task of each row. Tasks are looked up inside the scope too.
export async function describe(rows, projects) {
  const ids = (key) => [...new Set(rows.map((r) => r[key]).filter(Boolean).map(String))];
  const [names, tasks] = await Promise.all([
    Project.find({ _id: { $in: ids("project") } }).select("name").lean(),
    Task.find({ _id: { $in: ids("task") }, project: { $in: projects } }).select("number title status").lean(),
  ]);
  const name = new Map(names.map((p) => [String(p._id), clean(p.name, 100)]));
  const task = new Map(tasks.map((t) => [String(t._id), { id: String(t._id), number: t.number ?? null, title: clean(t.title, 200), status: t.status ?? null }]));
  return (row) => ({
    project: { id: String(row.project), name: name.get(String(row.project)) ?? null },
    task: task.get(String(row.task)) ?? null,
  });
}
