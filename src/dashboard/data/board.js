// Data for the read-only Kanban board. The whole board is one grouped query, never one query per card.
import { z } from "zod";
import { KIND_NAMES } from "../../domain/kinds.js";
import { isActive, STATUSES } from "../../domain/status.js";
import { BotError } from "../../errors.js";
import { Project, Task } from "../../models/index.js";
import { clean } from "../../reports/text.js";

const MAX_TASKS = 10_000; // most tasks one call looks at, newest first
const MAX_AGENTS = 200;
const LIMITS = { maxTimeMS: 10_000 };
const DAY = 86_400_000;
const NEWEST = { updated_at: -1, _id: -1 };
const PRIORITIES = ["low", "medium", "high"];
const CARD = Object.fromEntries(["project", "number", "title", "status", "kind", "priority", "agent", "issue", "issue_url", "pr_url", "pr_draft", "review", "ci", "started_at", "updated_at", "merged_at", "completed_at"].map((f) => [f, 1]));

// Numbers may arrive as text from a query string.
const count = (max) => z.coerce.number().int().min(1).max(max);
const filters = {
  project: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  kind: z.enum(KIND_NAMES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  agent: z.string().min(1).max(100).optional(),
  text: z.string().trim().min(1).max(100).regex(/^[^\0]*$/).optional(),
  closedDays: count(365).default(14),
  pageSize: count(100).default(20),
};
export const boardParams = z.strictObject(filters);
export const boardColumnParams = z.strictObject({
  ...filters,
  status: z.string().regex(/^[a-z_]{1,40}$/), // open: a newer Task Bot may have written a status this one does not know
  page: count(MAX_TASKS).default(1),
});
export const boardOptionsParams = z.strictObject({});

function check(schema, params, projects) {
  if (!Array.isArray(projects)) throw new BotError("PROJECTS_REQUIRED", "The list of allowed projects is missing.");
  const r = schema.safeParse(params ?? {});
  if (!r.success) throw new BotError("INVALID_PARAMS", `Invalid parameters: ${r.error.issues.map((i) => i.path.join(".") || i.code).join(", ")}`);
  return r.data;
}

// Closed on: completed, else merged, else (cancelled has no date of its own) last changed.
// updated_at is never older than those dates, so it narrows the index scan without losing a task.
const inScope = (since) => ({
  $or: [
    { active: true },
    { active: false, updated_at: { $gte: since }, $or: [{ completed_at: { $gte: since } }, { completed_at: null, merged_at: { $gte: since } }, { completed_at: null, merged_at: null }] },
  ],
});

// Searches the title as people see it. A match inside a hidden secret does not count: it would let a caller guess it.
async function searchText(match, text) {
  const number = Number(text.match(/^(?:#|TB-)?(\d{1,9})$/i)?.[1] ?? NaN);
  const byNumber = Number.isNaN(number) ? [] : [{ number }, { issue: number }];
  const title = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const rows = await Task.find({ $and: [match, { $or: [{ title }, ...byNumber] }] })
    .select("title number issue").sort(NEWEST).limit(MAX_TASKS + 1).setOptions(LIMITS).lean();
  const seen = rows.slice(0, MAX_TASKS).filter((t) => t.number === number || t.issue === number || title.test(clean(t.title, 200)));
  return { ids: seen.map((t) => t._id), cut: rows.length > MAX_TASKS };
}

async function select(projects, p) {
  const since = new Date(Date.now() - p.closedDays * DAY);
  const allowed = p.project ? projects.filter((id) => String(id) === p.project.toLowerCase()) : projects;
  let match = { project: { $in: allowed }, ...inScope(since) };
  for (const f of ["status", "kind", "priority", "agent"]) if (p[f]) match[f] = p[f];
  let cut = false;
  if (p.text && allowed.length) {
    const found = await searchText(match, p.text);
    cut = found.cut;
    match = { ...match, _id: { $in: found.ids } };
  }
  return { match, since, cut, names: await projectNames(allowed) };
}

async function projectNames(ids) {
  const rows = await Project.find({ _id: { $in: ids } }).select("name").setOptions(LIMITS).lean();
  return new Map(rows.map((r) => [String(r._id), clean(r.name, 100)]));
}

const iso = (d) => d?.toISOString() ?? null;

// Only a plain web link without a user name or password in it.
function webUrl(value) {
  const url = URL.canParse(value ?? "") ? new URL(value) : null;
  return url && /^https?:$/.test(url.protocol) && !url.username && !url.password ? clean(url.href, 500) : null;
}

const card = (t, names) => ({
  id: String(t._id),
  number: t.number,
  title: clean(t.title, 200),
  status: t.status,
  kind: t.kind ?? null,
  priority: t.priority ?? null,
  agent: t.agent ? clean(t.agent, 100) : null,
  project: { id: String(t.project), name: names.get(String(t.project)) ?? null },
  issue: t.issue ?? null,
  issueUrl: webUrl(t.issue_url),
  prUrl: webUrl(t.pr_url),
  prDraft: t.pr_draft ?? null,
  review: t.review ?? null, // none | approved | changes_requested
  ci: t.ci?.state ? { state: t.ci.state, sha: t.ci.sha ?? null } : null,
  startedAt: iso(t.started_at),
  updatedAt: iso(t.updated_at),
  closedAt: isActive(t.status) ? null : iso(t.completed_at ?? t.merged_at ?? t.updated_at),
});

// Every column with its total and its first cards. When `truncated` is true the totals are lower bounds.
export async function getBoard({ projects } = {}, params) {
  const p = check(boardParams, params, projects);
  const { match, since, cut, names } = await select(projects, p);
  const rows = await Task.aggregate([
    { $match: match },
    { $project: CARD },
    { $sort: NEWEST },
    { $limit: MAX_TASKS + 1 },
    { $group: { _id: "$status", total: { $sum: 1 }, items: { $topN: { n: p.pageSize, sortBy: NEWEST, output: "$$ROOT" } } } },
  ]).option(LIMITS);
  const found = new Map(rows.map((r) => [r._id, r]));
  const extra = [...found.keys()].filter((s) => !STATUSES.includes(s)).sort();
  const total = rows.reduce((n, r) => n + r.total, 0);
  return {
    columns: [...STATUSES, ...extra].map((status) => ({
      status,
      closed: !isActive(status),
      items: (found.get(status)?.items ?? []).map((t) => card(t, names)),
      total: found.get(status)?.total ?? 0,
      page: 1,
      pageSize: p.pageSize,
    })),
    total,
    closedSince: iso(since),
    truncated: cut || total > MAX_TASKS,
  };
}

// More cards of one column, in the same order as the board.
export async function getBoardColumn({ projects } = {}, params) {
  const p = check(boardColumnParams, params, projects);
  const { match, since, cut, names } = await select(projects, p);
  const skip = (p.page - 1) * p.pageSize;
  const [tasks, total] = await Promise.all([
    skip >= MAX_TASKS ? [] : Task.aggregate([{ $match: match }, { $project: CARD }, { $sort: NEWEST }, { $skip: skip }, { $limit: Math.min(p.pageSize, MAX_TASKS - skip) }]).option(LIMITS),
    Task.countDocuments(match, { limit: MAX_TASKS + 1, ...LIMITS }),
  ]);
  return {
    status: p.status,
    items: tasks.map((t) => card(t, names)),
    total: Math.min(total, MAX_TASKS),
    page: p.page,
    pageSize: p.pageSize,
    closedSince: iso(since),
    truncated: cut || total > MAX_TASKS,
  };
}

// Choices for the filters. `repo` tells projects with the same name apart; a "local:" key is a folder, so it is never shown.
export async function getBoardOptions({ projects } = {}, params) {
  check(boardOptionsParams, params, projects);
  const [rows, agents] = await Promise.all([
    Project.find({ _id: { $in: projects } }).select("name key").sort({ name: 1, _id: 1 }).setOptions(LIMITS).lean(),
    Task.aggregate([{ $match: { project: { $in: projects } } }, { $group: { _id: "$agent" } }, { $sort: { _id: 1 } }, { $limit: MAX_AGENTS + 1 }]).option(LIMITS),
  ]);
  return {
    projects: rows.map((r) => ({ id: String(r._id), name: clean(r.name, 100), repo: r.key.startsWith("local:") ? null : clean(r.key.split("/").slice(-2).join("/"), 200) })),
    kinds: KIND_NAMES,
    priorities: PRIORITIES,
    // A name that had to be cleaned cannot be used as an exact filter.
    agents: agents.slice(0, MAX_AGENTS).map((a) => a._id).filter((a) => a && clean(a, 100) === a),
    truncated: agents.length > MAX_AGENTS,
  };
}
