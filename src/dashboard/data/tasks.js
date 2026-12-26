// Data for the task table: one page of tasks, filtered and sorted by the database.
import { z } from "zod";
import { KIND_NAMES } from "../../domain/kinds.js";
import { waitsForCi } from "../../domain/pull-request.js";
import { STATUSES } from "../../domain/status.js";
import { BotError } from "../../errors.js";
import { Project, Task } from "../../models/index.js";
import { clean } from "../../reports/text.js";

const MAX_ROWS = 10_000; // a list never counts or skips further than this
const LIMITS = { maxTimeMS: 10_000 };
const FIELDS = "project number title status kind priority agent issue issue_url branch pr_url pr_draft tests_verified review ci active started_at updated_at";

// Names that stand for several statuses. needs_you, working and done are also counted on the home page (home-data.ts).
const GROUPS = {
  active: { active: true },
  closed: { active: false },
  needs_you: { status: { $in: ["review", "blocked", "testing_failed"] } },
  working: { status: { $in: ["planning", "in_progress", "testing"] } },
  done: { status: { $in: ["merged", "completed"] } },
};
// Each order is exactly an index, also over several projects. One more key would make MongoDB sort in memory.
export const SORTS = { recent: { active: -1, updated_at: -1 }, newest: { number: -1 }, oldest: { number: 1 } };

export const listTasksParams = z.strictObject({
  project: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  status: z.enum([...Object.keys(GROUPS), ...STATUSES]).optional(),
  kind: z.enum(KIND_NAMES).optional(),
  priority: z.enum(["low", "medium", "high"]).optional(),
  q: z.string().trim().min(1).max(100).regex(/^[^\0]*$/).optional(), // part of the title, or a task or issue number
  sort: z.enum(Object.keys(SORTS)).default("recent"),
  page: z.number().int().min(1).max(MAX_ROWS).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});

function search(q) {
  const title = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const number = Number(q.match(/^(?:#|TB-)?(\d{1,9})$/i)?.[1] ?? NaN);
  return { $or: [{ title }, ...(Number.isNaN(number) ? [] : [{ number }, { issue: number }])] };
}

const iso = (d) => d?.toISOString() ?? null;
const text = (value, max) => (typeof value === "string" && clean(value, max)) || null;

// Only a plain web link without a user name or password in it.
function webUrl(value) {
  const url = URL.canParse(value ?? "") ? new URL(value) : null;
  return url && /^https?:$/.test(url.protocol) && !url.username && !url.password ? text(url.href, 500) : null;
}

const row = (t, names, withCi) => ({
  id: String(t._id),
  number: t.number,
  title: clean(t.title, 200),
  status: t.status,
  kind: t.kind ?? null,
  priority: t.priority ?? null,
  agent: text(t.agent, 100),
  project: { id: String(t.project), name: names.get(String(t.project)) ?? null },
  issue: t.issue ?? null,
  issueUrl: webUrl(t.issue_url),
  branch: text(t.branch, 200),
  prUrl: webUrl(t.pr_url),
  prDraft: t.pr_draft ?? null,
  testsVerified: t.tests_verified ?? null,
  review: text(t.review, 40),
  ci: text(t.ci?.state, 40),
  ciWaiting: waitsForCi(t, withCi.get(String(t.project))), // only with require_ci
  startedAt: iso(t.started_at),
  updatedAt: iso(t.updated_at),
});

export async function listTasks({ projects } = {}, params) {
  if (!Array.isArray(projects)) throw new BotError("PROJECTS_REQUIRED", "The list of allowed projects is missing.");
  const parsed = listTasksParams.safeParse(params ?? {});
  if (!parsed.success) throw new BotError("INVALID_PARAMS", `Invalid parameters: ${parsed.error.issues.map((i) => i.path.join(".") || i.code).join(", ")}`);
  const p = parsed.data;

  const allowed = p.project ? projects.filter((id) => String(id) === p.project.toLowerCase()) : projects;
  const filter = { project: { $in: allowed }, ...(p.q && search(p.q)) };
  if (p.status) Object.assign(filter, Object.hasOwn(GROUPS, p.status) ? GROUPS[p.status] : { status: p.status });
  for (const name of ["kind", "priority"]) if (p[name]) filter[name] = p[name];

  const skip = (p.page - 1) * p.pageSize;
  const [tasks, found, named] = await Promise.all([
    skip >= MAX_ROWS ? [] : Task.find(filter).select(FIELDS).sort(SORTS[p.sort]).skip(skip).limit(Math.min(p.pageSize, MAX_ROWS - skip)).setOptions(LIMITS).lean(),
    Task.countDocuments(filter, { limit: MAX_ROWS + 1, ...LIMITS }),
    Project.find({ _id: { $in: allowed } }).select("name ci_required").lean(),
  ]);
  const names = new Map(named.map((n) => [String(n._id), clean(n.name, 100)]));
  const withCi = new Map(named.map((n) => [String(n._id), n]));
  return { items: tasks.map((t) => row(t, names, withCi)), total: Math.min(found, MAX_ROWS), page: p.page, pageSize: p.pageSize, truncated: found > MAX_ROWS };
}
