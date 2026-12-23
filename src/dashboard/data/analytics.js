// Chart series. Merged, completed and duration follow the same rules as the daily and weekly reports.
import { z } from "zod";
import { KIND_NAMES } from "../../domain/kinds.js";
import { STATUSES } from "../../domain/status.js";
import { Task, TaskEvent, TestRun } from "../../models/index.js";
import { statesAt } from "../../repositories/events.js";
import { bucketsOf, dateParam, parseParams, publicRange, QUERY_MS, rangeOf, scopeOf } from "./analytics-range.js";

export const MAX_ROWS = 20_000; // tasks or status changes read for one chart
export const MAX_RUNS = 100_000; // check runs counted for one chart

const params = z.strictObject({
  project: z.string().regex(/^[a-f\d]{24}$/i, "must be a project id").optional(),
  interval: z.enum(["daily", "weekly"]).default("daily"), from: dateParam.optional(), to: dateParam.optional(),
});
export const analyticsSeriesParams = params;
export const taskBreakdownParams = params;

// Narrows the allowed projects, never widens them: a project the caller may not see gives nothing, like an unknown one.
const narrow = (allowed, wanted) => (wanted ? { $in: allowed.$in.filter((id) => String(id) === wanted.toLowerCase()) } : allowed);

const within = ({ start, end }) => ({ $gte: start, $lt: end });
const average = (sum, n) => (n ? Math.round(sum / n) : null);
const rate = (part, all) => (all ? Math.round((part / all) * 10_000) / 10_000 : null);

function finder(buckets) {
  return (at) => {
    let lo = 0, hi = buckets.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (buckets[mid].start <= at) lo = mid;
      else hi = mid - 1;
    }
    return buckets[lo];
  };
}

// started_at and created_at have no index. A task cannot be updated before either, so updated_at narrows the read.
const tasksSince = (project, field, range) =>
  Task.find({ project, active: { $in: [true, false] }, updated_at: { $gte: range.start }, [field]: within(range) })
    .select(`${field} kind status`).sort({ updated_at: -1 }).limit(MAX_ROWS + 1).maxTimeMS(QUERY_MS).lean();

const closings = (project, range) =>
  TaskEvent.find({ project, created_at: within(range), type: "status", to: { $in: ["merged", "completed"] } })
    .select("task to created_at").sort({ created_at: -1 }).limit(MAX_ROWS + 1).maxTimeMS(QUERY_MS).lean();

// Only runs Task Bot did itself. A result an agent merely claims ("reported"), or any new source, is not counted.
const RAN = { $in: ["project", "agent"] };
const checkRuns = (project, range, buckets) => TestRun.aggregate([
  { $match: { project, created_at: within(range), source: RAN } },
  { $sort: { created_at: -1 } },
  { $limit: MAX_RUNS + 1 },
  { $bucket: { groupBy: "$created_at", boundaries: [...buckets.map((b) => b.start), range.end], output: { runs: { $sum: 1 }, passed: { $sum: { $cond: ["$passed", 1, 0] } } } } },
]).option({ maxTimeMS: QUERY_MS });

// Work start to review; to the merge when there was no review. Same as the report.
async function durations(project, merged, end) {
  const ids = [...new Map(merged.map((e) => [String(e.task), e.task])).values()];
  if (!ids.length) return new Map();
  const [tasks, states] = await Promise.all([
    Task.find({ _id: { $in: ids }, project }).select("started_at created_at").maxTimeMS(QUERY_MS).lean(),
    statesAt(ids, end),
  ]);
  const begun = new Map(tasks.map((t) => [String(t._id), t.started_at || t.created_at]));
  return new Map(merged.map((e) => {
    const from = begun.get(String(e.task));
    const until = states.get(String(e.task))?.review_at || e.created_at;
    return [String(e._id), from && until >= from ? until - from : null];
  }));
}

const emptyPoint = () => ({ started: 0, merged: 0, completed: 0, measured: 0, total_ms: 0, runs: 0, passed: 0 });
const present = (p) => ({
  tasks: { started: p.started, merged: p.merged, completed: p.completed },
  development: { tasks: p.measured, average_ms: average(p.total_ms, p.measured) },
  checks: { runs: p.runs, passed: p.passed, failed: p.runs - p.passed, pass_rate: rate(p.passed, p.runs) },
});
const label = (b) => ({ date: b.from, to: b.to, partial: b.partial });

export async function getAnalyticsSeries(caller, input) {
  const allowed = scopeOf(caller);
  const now = new Date();
  const params = parseParams(analyticsSeriesParams, input);
  const project = narrow(allowed, params.project);
  const range = rangeOf(params, now);
  const buckets = bucketsOf(range, now).map((b) => ({ ...b, ...emptyPoint() }));
  const at = finder(buckets);
  const [started, closed, runs] = await Promise.all([tasksSince(project, "started_at", range), closings(project, range), checkRuns(project, range, buckets)]);
  const truncated = started.length > MAX_ROWS || closed.length > MAX_ROWS || runs.reduce((n, r) => n + r.runs, 0) > MAX_RUNS;

  for (const t of started) at(t.started_at).started++;
  const spent = await durations(project, closed.filter((e) => e.to === "merged"), range.end);
  for (const e of closed) {
    const b = at(e.created_at);
    b[e.to]++;
    const ms = spent.get(String(e._id)) ?? null;
    if (ms !== null) { b.measured++; b.total_ms += ms; }
  }
  for (const r of runs) Object.assign(at(r._id), { runs: r.runs, passed: r.passed });

  const totals = emptyPoint();
  for (const b of buckets) for (const k of Object.keys(totals)) totals[k] += b[k];
  return { range: publicRange(range), points: buckets.map((b) => ({ ...label(b), ...present(b) })), totals: present(totals), token_usage: null, truncated };
}

// Tasks created in the range, by type and by the status they have now.
export async function getTaskBreakdown(caller, input) {
  const allowed = scopeOf(caller);
  const now = new Date();
  const params = parseParams(taskBreakdownParams, input);
  const project = narrow(allowed, params.project);
  const range = rangeOf(params, now);
  const tasks = await tasksSince(project, "created_at", range);
  // A type or status added by a newer version still gets its own series.
  const names = (known, field) => [...new Set([...known, ...tasks.map((t) => t[field] ?? "unknown")])];
  const types = names(KIND_NAMES, "kind"), statuses = names(STATUSES, "status");
  const zeros = (keys) => Object.fromEntries(keys.map((k) => [k, 0]));
  const buckets = bucketsOf(range, now).map((b) => ({ ...b, created: 0, by_type: zeros(types), by_status: zeros(statuses) }));
  const at = finder(buckets);
  const totals = { created: tasks.length, by_type: zeros(types), by_status: zeros(statuses) };
  for (const t of tasks) {
    const b = at(t.created_at);
    b.created++;
    for (const x of [b, totals]) { x.by_type[t.kind ?? "unknown"]++; x.by_status[t.status ?? "unknown"]++; }
  }
  return {
    range: publicRange(range), types, statuses,
    points: buckets.map((b) => ({ ...label(b), created: b.created, by_type: b.by_type, by_status: b.by_status })),
    totals, truncated: tasks.length > MAX_ROWS,
  };
}
