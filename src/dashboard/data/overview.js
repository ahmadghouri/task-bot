// Data of the overview page: task counts, what needs attention, and recent activity.
import { z } from "zod";
import { whyBlocked } from "../../discord-bot/queries.js";
import { mergeBlocker } from "../../domain/pull-request.js";
import { Project, Task, TaskEvent, TestRun } from "../../models/index.js";
import { countTasks, iso, narrow, parseParams, projectId, projectRefs, scopeOf, text, webUrl } from "./overview-shared.js";

const DAY = 24 * 3600_000;
const MAX_CHECKED_TASKS = 500; // open tasks looked at for failing checks, newest first
const RUNS_PER_TASK = 20; // newest check runs looked at per task
const RAN_HERE = { source: { $in: ["project", "agent"] } }; // Task Bot ran it itself; what an agent only reports proves nothing
const MAX_ACTIVITY = 10_000;
const STALE_STATUSES = ["planning", "in_progress", "testing", "testing_failed", "blocked", "review"]; // waiting in the backlog is normal
const FIELDS = "project number title status kind priority agent issue issue_url branch pr_url pr_draft review ci team active updated_at";

export const overviewParams = z.strictObject({
  project: projectId.optional(),
  staleDays: z.number().int().min(1).max(365).default(7),
  limit: z.number().int().min(1).max(50).default(10), // items per attention list; totals are always complete
});

export const activityParams = z.strictObject({
  project: projectId.optional(),
  page: z.number().int().min(1).max(MAX_ACTIVITY).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});

const taskItem = (t, refs) => ({
  id: String(t._id), number: t.number, title: text(t.title, 200), project: refs.get(String(t.project)) ?? null,
  status: text(t.status, 40), kind: text(t.kind, 40), priority: text(t.priority, 40), agent: text(t.agent, 100),
  issue: t.issue ?? null, issue_url: webUrl(t.issue_url), branch: text(t.branch, 200),
  pr_url: webUrl(t.pr_url), pr_draft: t.pr_draft ?? null, review: text(t.review, 40), updated_at: iso(t.updated_at),
});

// The longest untouched task first.
async function openTasks(ids, limit, extra) {
  const filter = { project: { $in: ids }, active: true, ...extra };
  const [tasks, total] = await Promise.all([Task.find(filter).select(FIELDS).sort({ updated_at: 1 }).limit(limit).lean(), Task.countDocuments(filter)]);
  return { tasks, total };
}

// The newest run of each check decides. A failure the user allowed is not a problem.
function failingChecks(task) {
  const newest = new Map();
  for (const r of task.runs) if (!newest.has(r.check ?? "test")) newest.set(r.check ?? "test", r);
  const failed = [...newest].filter(([, r]) => !r.passed && !r.exception).map(([check, r]) => ({ check: text(check, 40), at: iso(r.created_at), timed_out: Boolean(r.timed_out) }));
  if (task.ci?.state === "failed") failed.push({ check: "ci", at: null, timed_out: false }); // GitHub checks, when webhooks record them
  return failed;
}

async function checksFailing(ids, limit, refs) {
  const tasks = await Task.aggregate([
    { $match: { project: { $in: ids }, active: true } },
    { $sort: { updated_at: -1 } },
    { $limit: MAX_CHECKED_TASKS + 1 },
    { $project: Object.fromEntries(FIELDS.split(" ").map((f) => [f, 1])) },
    { $lookup: {
      from: TestRun.collection.name, localField: "_id", foreignField: "task", as: "runs",
      pipeline: [{ $match: RAN_HERE }, { $sort: { created_at: -1 } }, { $limit: RUNS_PER_TASK }, { $project: { check: 1, passed: 1, exception: 1, timed_out: 1, created_at: 1 } }],
    } },
  ]);
  const found = tasks.slice(0, MAX_CHECKED_TASKS).map((t) => ({ t, failed: failingChecks(t) })).filter(({ t, failed }) => failed.length || t.status === "testing_failed");
  return {
    items: found.slice(0, limit).map(({ t, failed }) => ({ ...taskItem(t, refs), failing_checks: failed })),
    total: found.length,
    truncated: tasks.length > MAX_CHECKED_TASKS,
  };
}

export async function getOverview(scope, params) {
  const allowed = scopeOf(scope);
  const { project, staleDays, limit } = parseParams(overviewParams, params);
  const ids = narrow(allowed, project);
  const now = new Date();
  const refs = await projectRefs(ids);
  const [counts, blocked, failing, review, stale, needCi] = await Promise.all([
    countTasks(ids),
    openTasks(ids, limit, { status: "blocked" }),
    checksFailing(ids, limit, refs),
    openTasks(ids, limit, { status: "review" }),
    openTasks(ids, limit, { status: { $in: STALE_STATUSES }, updated_at: { $lt: new Date(now - staleDays * DAY) } }),
    Project.find({ _id: { $in: ids }, ci_required: { $exists: true } }).select("ci_required").lean(),
  ]);
  const withCi = new Map(needCi.map((p) => [String(p._id), p]));
  const why = await whyBlocked(blocked.tasks);
  const list = ({ tasks, total }, more = () => ({})) => ({ items: tasks.map((t) => ({ ...taskItem(t, refs), ...more(t) })), total });
  return {
    generated_at: now.toISOString(),
    projects: refs.size,
    tasks: { ...counts.all, truncated: counts.truncated },
    attention: {
      blocked: list(blocked, (t) => { const w = why.get(String(t._id)); return { blocked_since: iso(w?.since), reason: w?.reason || null }; }),
      checks_failing: failing,
      waiting_review: list(review, (t) => ({ ci_waiting: mergeBlocker(t, withCi.get(String(t.project))) })),
      stale: { ...list(stale), days: staleDays },
    },
    token_usage: null, // not recorded
  };
}

// Newest first. Only the newest MAX_ACTIVITY events can be paged through.
export async function listActivity(scope, params) {
  const allowed = scopeOf(scope);
  const { project, page, pageSize } = parseParams(activityParams, params);
  const ids = narrow(allowed, project);
  const filter = { project: { $in: ids } };
  const skip = (page - 1) * pageSize;
  const size = Math.min(pageSize, MAX_ACTIVITY - skip);
  const [events, counted] = await Promise.all([
    size > 0 ? TaskEvent.find(filter).select("project task type from to note created_at").sort({ created_at: -1 }).skip(skip).limit(size).lean() : [],
    TaskEvent.countDocuments(filter, { limit: MAX_ACTIVITY + 1 }),
  ]);
  const [refs, tasks] = await Promise.all([
    projectRefs(ids),
    Task.find({ _id: { $in: events.map((e) => e.task) }, project: { $in: ids } }).select("number title").lean(),
  ]);
  const byId = new Map(tasks.map((t) => [String(t._id), { id: String(t._id), number: t.number, title: text(t.title, 200) }]));
  return {
    items: events.map((e) => ({
      id: String(e._id), at: iso(e.created_at), type: text(e.type, 40), from: text(e.from, 40), to: text(e.to, 40), note: text(e.note, 300),
      task: byId.get(String(e.task)) ?? null, project: refs.get(String(e.project)) ?? null,
    })),
    total: Math.min(counted, MAX_ACTIVITY), page, pageSize, truncated: counted > MAX_ACTIVITY,
  };
}
