// Collects one report as plain data. The Markdown formatter, the Discord bot and (Phase 6) the dashboard use it.
// Everything comes from history and timestamps, never from today's status, so a past report stays the same.
// One exception: a merge counts on the day it happened on GitHub, even when Task Bot noticed it later.
import { AgentSession, AuditLog, Project, Task, TaskEvent, TestRun } from "../models/index.js";
import { blockedReason, isFirstPublish, PR_NOTE, statesAt } from "../repositories/events.js";
import { clean } from "./text.js";

const MAX_TASKS = 2000;
const MAX_EVENTS = 5000;
const GROUPS = { in_progress: "in_progress", testing: "in_progress", testing_failed: "in_progress", review: "in_progress", backlog: "pending", planning: "pending", blocked: "blocked" };

// A closed task that was not touched since the period began was closed before it, so it cannot matter.
function findTasks(project, { start, end }) {
  const created_at = { $lt: end };
  return Task.find({ $or: [{ project, active: true, created_at }, { project, active: false, updated_at: { $gte: start }, created_at }] })
    .select("project number title issue issue_url pr_url started_at created_at merged_at").sort({ updated_at: -1 }).limit(MAX_TASKS + 1).lean();
}

const findChanges = (project, created_at) =>
  TaskEvent.find({ project, created_at, $or: [{ type: "status", to: { $in: ["merged", "completed", "cancelled"] } }, { note: PR_NOTE }] })
    .select("task seq type to note created_at").sort({ created_at: 1 }).limit(MAX_EVENTS + 1).lean();

const countEvents = (project, created_at) => TaskEvent.aggregate([
  { $match: { project, created_at, type: { $in: ["status", "progress"] } } },
  { $group: { _id: { project: "$project", type: "$type" }, n: { $sum: 1 } } },
]);

const countTests = (project, created_at) => TestRun.aggregate([
  { $match: { project, created_at, source: { $ne: "reported" } } }, // only what the bot ran itself
  { $group: { _id: { project: "$project", check: { $ifNull: ["$check", "test"] } }, runs: { $sum: 1 }, passed: { $sum: { $cond: ["$passed", 1, 0] } } } },
  { $sort: { "_id.check": 1 } },
]);

// Only agents have a session; dashboard, webhook and Discord entries do not.
async function countCalls(project, created_at) {
  const rows = await AuditLog.aggregate([
    { $match: { project, created_at, session: { $type: "string" } } },
    { $group: { _id: { project: "$project", session: "$session" }, calls: { $sum: 1 }, failed: { $sum: { $cond: ["$ok", 0, 1] } } } },
  ]);
  const sessions = await AgentSession.find({ _id: { $in: [...new Set(rows.map((r) => r._id.session))] } }).select("client").lean();
  const client = new Map(sessions.map((s) => [s._id, s.client]));
  return rows.map((r) => ({ project: r._id.project, client: clean(client.get(r._id.session) || "unknown", 60), calls: r.calls, failed: r.failed }));
}

function byClient(rows) {
  const out = new Map();
  for (const r of rows) {
    const c = out.get(r.client) || { client: r.client, sessions: 0, calls: 0, failed_calls: 0 };
    c.sessions++;
    c.calls += r.calls;
    c.failed_calls += r.failed;
    out.set(r.client, c);
  }
  return [...out.values()].sort((a, b) => b.calls - a.calls);
}

const span = (from, to) => (from && to && to >= from ? to - from : null);
const newProject = (p) => ({
  id: String(p._id), name: clean(p.name, 100),
  completed: [], merged: [], prs_opened: [], in_progress: [], pending: [], blocked: [], cancelled: [],
  tests: { runs: 0, passed: 0, failed: 0, checks: [] },
  development: { tasks: 0, total_ms: 0, average_ms: null },
  activity: { status_changes: 0, progress_updates: 0, agents: [] },
});

// Two repositories can share a name. A "local:" key is a folder, so it is never shown.
function nameApart(projects, reports) {
  for (const [i, r] of reports.entries())
    if (projects.some((p, j) => j !== i && p.name === projects[i].name) && !projects[i].key.startsWith("local:")) r.name = clean(projects[i].key.split("/").slice(-2).join("/"), 100);
}

// projects: list of project ids; all projects when it is missing.
export async function collectReport({ period, projects: ids, now = new Date() }) {
  const { start, end } = period;
  const created_at = { $gte: start, $lt: end };
  const projects = await Project.find(ids ? { _id: { $in: ids } } : {}).select("name key").sort({ name: 1, _id: 1 }).lean();
  const project = { $in: projects.map((p) => p._id) };
  const reports = projects.map(newProject);
  nameApart(projects, reports);
  const of = new Map(reports.map((r) => [r.id, r]));

  const [tasks, changes, counts, tests, calls] = await Promise.all([
    findTasks(project, period), findChanges(project, created_at), countEvents(project, created_at), countTests(project, created_at), countCalls(project, created_at),
  ]);
  const truncated = tasks.length > MAX_TASKS || changes.length > MAX_EVENTS;
  const states = await statesAt(tasks.map((t) => t._id), end);
  const known = new Map(tasks.map((t) => [String(t._id), t]));
  const asOf = now < end ? now : end;
  const item = (t) => ({ id: String(t._id), number: t.number, title: clean(t.title, 200), issue: t.issue ?? null, issue_url: t.issue_url ?? null });
  const begun = (t) => t.started_at || t.created_at;

  const addMerged = (r, t, at) => {
    const elapsed_ms = span(begun(t), states.get(String(t._id))?.review_at || at);
    r.merged.push({ ...item(t), at, pr_url: t.pr_url ?? null, elapsed_ms });
    if (elapsed_ms !== null) { r.development.tasks++; r.development.total_ms += elapsed_ms; }
  };

  for (const t of tasks) {
    const s = states.get(String(t._id));
    if (t.merged_at >= start && t.merged_at < end) addMerged(of.get(String(t.project)), t, t.merged_at);
    const group = GROUPS[s?.status];
    if (!group || (t.merged_at && t.merged_at < end)) continue;
    of.get(String(t.project))[group].push({
      ...item(t), status: s.status, since: s.since,
      ...(group === "in_progress" && { elapsed_ms: span(begun(t), asOf) }),
      ...(group === "blocked" && { reason: clean(await blockedReason(t._id, s.seq, end)) || null }),
    });
  }

  for (const e of changes) {
    const t = known.get(String(e.task));
    if (!t) continue;
    const r = of.get(String(t.project));
    if (e.type === "status" && e.to === "completed") r.completed.push({ ...item(t), at: e.created_at });
    if (e.type === "status" && e.to === "merged" && !t.merged_at) addMerged(r, t, e.created_at); // records without the real time
    // A cancelled task can be reopened; only the last cancellation counts, and only if it still held at the end.
    const last = states.get(String(t._id));
    if (e.to === "cancelled" && last?.status === "cancelled" && last.seq === e.seq) r.cancelled.push({ ...item(t), at: e.created_at });
    const pr = e.note?.match(PR_NOTE);
    if (pr && (await isFirstPublish(e))) r.prs_opened.push({ ...item(t), at: e.created_at, pr_url: pr[1], draft: Boolean(pr[2]) });
  }

  for (const c of counts) of.get(String(c._id.project)).activity[c._id.type === "status" ? "status_changes" : "progress_updates"] = c.n;
  for (const c of tests) {
    const all = of.get(String(c._id.project)).tests;
    const failed = c.runs - c.passed;
    all.checks.push({ check: c._id.check, runs: c.runs, passed: c.passed, failed });
    all.runs += c.runs; all.passed += c.passed; all.failed += failed;
  }
  for (const r of reports) {
    r.merged.sort((a, b) => a.at - b.at);
    r.activity.agents = byClient(calls.filter((c) => String(c.project) === r.id));
    if (r.development.tasks) r.development.average_ms = Math.round(r.development.total_ms / r.development.tasks);
  }

  return {
    period: { ...period, partial: now < end }, generated_at: now, scope: ids ? "selected" : "all",
    projects: reports,
    token_usage: null, // Task Bot does not record it
    truncated,
  };
}
