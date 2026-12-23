import assert from "node:assert/strict";
import { before, test } from "node:test";
import { getAnalyticsSeries, getTaskBreakdown } from "../src/dashboard/data/analytics.js";
import { routes } from "../src/dashboard/routes/analytics.js";
import { Task, TaskEvent, TestRun } from "../src/models/index.js";
import { collectReport } from "../src/reports/collect.js";
import { periodFor } from "../src/reports/period.js";
import { db } from "./support/harness.mjs";
import { addRun, addTask, newProject } from "./support/history.mjs";

process.env.REPORT_TIMEZONE = "Asia/Karachi"; // UTC+5
before(db);

const scope = (...p) => ({ projects: p.map((x) => x._id) });
const week = { from: "2026-03-09", to: "2026-03-15" };
const HOUR = 3600_000;
const point = (r, date) => r.points.find((p) => p.date === date);
const merged = (p, title, over) => addTask(p, title, [
  ["2026-03-10T05:00:00Z", { to: "in_progress" }],
  ["2026-03-11T09:00:00Z", { to: "review" }],
  ["2026-03-12T18:59:59Z", { to: "merged" }],
  ["2026-03-12T19:00:00Z", { to: "completed" }], // midnight in Karachi: the next day
], over);

test("daily series: local days, zeros for quiet days, null without data", async () => {
  const p = await newProject();
  const t = await merged(p, "A");
  await addTask(p, "B", [["2026-03-10T20:00:00Z", { to: "in_progress" }]]);
  for (const [at, ok] of [["2026-03-10T06:00:00Z", true], ["2026-03-10T07:00:00Z", true], ["2026-03-10T08:00:00Z", false], ["2026-03-10T19:00:00Z", false], ["2026-03-15T19:00:00Z", true]]) await addRun(t, at, "test", ok);
  const r = await getAnalyticsSeries(scope(p), week);
  assert.deepEqual(r.points.map((x) => x.date), ["09", "10", "11", "12", "13", "14", "15"].map((d) => `2026-03-${d}`));
  assert.deepEqual(r.points.map((x) => x.tasks.started), [0, 1, 1, 0, 0, 0, 0]);
  assert.deepEqual([point(r, "2026-03-12").tasks, point(r, "2026-03-13").tasks], [{ started: 0, merged: 1, completed: 0 }, { started: 0, merged: 0, completed: 1 }]);
  assert.deepEqual(point(r, "2026-03-12").development, { tasks: 1, average_ms: 28 * HOUR }, "start to review");
  assert.deepEqual(point(r, "2026-03-10").checks, { runs: 3, passed: 2, failed: 1, pass_rate: 0.6667 });
  assert.equal(point(r, "2026-03-11").checks.pass_rate, 0, "all failed is 0, not null");
  assert.deepEqual(point(r, "2026-03-14"), {
    date: "2026-03-14", to: "2026-03-14", partial: false, tasks: { started: 0, merged: 0, completed: 0 },
    development: { tasks: 0, average_ms: null }, checks: { runs: 0, passed: 0, failed: 0, pass_rate: null },
  });
  assert.deepEqual(r.totals, { tasks: { started: 2, merged: 1, completed: 1 }, development: { tasks: 1, average_ms: 28 * HOUR }, checks: { runs: 4, passed: 2, failed: 2, pass_rate: 0.5 } });
  assert.deepEqual([r.range.zone, r.range.start, r.range.end, r.range.partial, r.truncated, r.token_usage], ["Asia/Karachi", "2026-03-08T19:00:00.000Z", "2026-03-15T19:00:00.000Z", false, false, null]);
  assert.deepEqual(JSON.parse(JSON.stringify(r)), r, "plain JSON");
});
test("results an agent only claims are never counted", async () => {
  const p = await newProject();
  const t = await addTask(p, "A", [["2026-03-10T05:00:00Z", { to: "in_progress" }]]);
  const add = (at, source, passed) => TestRun.collection.insertOne({ project: p._id, task: t._id, check: "test", command: "x", source, passed, duration_ms: 1, created_at: new Date(at) });
  await add("2026-03-10T06:00:00Z", "project", true);
  await add("2026-03-10T06:00:00Z", "agent", false);
  for (const passed of [true, false]) await add("2026-03-10T07:00:00Z", "reported", passed);
  await add("2026-03-11T06:00:00Z", "reported", true);
  const r = await getAnalyticsSeries(scope(p), week);
  assert.deepEqual(point(r, "2026-03-10").checks, { runs: 2, passed: 1, failed: 1, pass_rate: 0.5 });
  assert.deepEqual(point(r, "2026-03-11").checks, { runs: 0, passed: 0, failed: 0, pass_rate: null });
  assert.deepEqual(r.totals.checks, { runs: 2, passed: 1, failed: 1, pass_rate: 0.5 });
});
test("weekly series grows to full weeks and agrees with the weekly report", async () => {
  const p = await newProject();
  await merged(p, "A");
  await merged(p, "B", { started_at: new Date("2026-03-11T05:00:00Z") });
  const r = await getAnalyticsSeries(scope(p), { interval: "weekly", from: "2026-03-04", to: "2026-03-10" });
  assert.deepEqual(r.points.map((x) => [x.date, x.to, x.tasks.merged]), [["2026-03-02", "2026-03-08", 0], ["2026-03-09", "2026-03-15", 2]]);
  const report = await collectReport({ period: periodFor("weekly", { date: "2026-03-10" }), projects: [p._id] });
  assert.equal(r.points[1].development.average_ms, report.projects[0].development.average_ms);
  assert.equal(r.points[1].development.average_ms, 16 * HOUR);
});
test("DST days stay one point each", async () => {
  process.env.REPORT_TIMEZONE = "Europe/London";
  try {
    const p = await newProject();
    const t = await addTask(p, "A", [["2026-03-29T22:59:00Z", { to: "in_progress" }]]); // 23:59 in summer time
    await addRun(t, "2026-03-29T23:00:00Z", "test", true); // 00:00 the next day
    const r = await getAnalyticsSeries(scope(p), { from: "2026-03-28", to: "2026-03-30" });
    assert.deepEqual(r.points.map((x) => [x.date, x.tasks.started, x.checks.runs]), [["2026-03-28", 0, 0], ["2026-03-29", 1, 0], ["2026-03-30", 0, 1]]);
  } finally {
    process.env.REPORT_TIMEZONE = "Asia/Karachi";
  }
});
test("a task that was only planned has not started; an import is not finished work", async () => {
  const p = await newProject();
  await addTask(p, "Plan", [["2026-03-10T05:00:00Z", { to: "planning" }]], { started_at: undefined });
  await addTask(p, "Old", [["2026-03-10T05:00:00Z", { to: "completed", type: "imported" }]], { started_at: new Date("2026-01-01") });
  const r = await getAnalyticsSeries(scope(p), week);
  assert.deepEqual(r.totals.tasks, { started: 0, merged: 0, completed: 0 });
});
test("breakdown by type and current status, unknown values included", async () => {
  const p = await newProject();
  await merged(p, "A", { kind: "fix" });
  await addTask(p, "B", [["2026-03-10T05:00:00Z", { to: "blocked" }]]);
  await addTask(p, "C", [["2026-03-14T05:00:00Z", { to: "planning" }]], { kind: "spike", status: "deploying", started_at: undefined });
  const r = await getTaskBreakdown(scope(p), week);
  assert.deepEqual([point(r, "2026-03-10").created, point(r, "2026-03-10").by_type.fix, point(r, "2026-03-10").by_type.feat], [2, 1, 1]);
  assert.deepEqual([r.totals.created, r.totals.by_status.completed, r.totals.by_status.blocked, r.totals.by_status.deploying, r.totals.by_type.spike], [3, 1, 1, 1, 1]);
  assert.deepEqual([r.types.at(-1), r.statuses.at(-1)], ["spike", "deploying"]);
  assert.deepEqual([point(r, "2026-03-09").created, point(r, "2026-03-09").by_type.docs, point(r, "2026-03-09").by_status.deploying], [0, 0, 0]);
});
test("other projects stay hidden; no projects means nothing; a missing scope throws", async () => {
  const [mine, other] = [await newProject(), await newProject()];
  const t = await merged(other, "Secret");
  await addRun(t, "2026-03-10T06:00:00Z", "test", true);
  for (const s of [scope(mine), scope()]) {
    const r = await getAnalyticsSeries(s, week);
    assert.deepEqual([r.points.length, r.totals.tasks, r.totals.checks.runs, r.totals.development.average_ms], [7, { started: 0, merged: 0, completed: 0 }, 0, null]);
    assert.equal((await getTaskBreakdown(s, week)).totals.created, 0);
  }
  assert.equal((await getAnalyticsSeries(scope(mine, other), week)).totals.tasks.merged, 1);
  for (const fn of [getAnalyticsSeries, getTaskBreakdown]) for (const bad of [undefined, {}, { projects: null }]) await assert.rejects(fn(bad, week), { code: "SCOPE_MISSING" });
});
test("the project param only narrows the allowed projects", async () => {
  const [a, b, hidden] = [await newProject(), await newProject(), await newProject()];
  for (const p of [a, b, hidden]) await addRun(await merged(p, "A"), "2026-03-10T06:00:00Z", "test", true);
  const counts = async (project) => {
    const params = { ...week, ...(project && { project }) };
    const { totals } = await getAnalyticsSeries(scope(a, b), params);
    return [totals.tasks.started, totals.tasks.merged, totals.checks.runs, (await getTaskBreakdown(scope(a, b), params)).totals.created];
  };
  assert.deepEqual(await counts(), [2, 2, 2, 2]);
  assert.deepEqual(await counts(String(a._id)), [1, 1, 1, 1]);
  assert.deepEqual(await counts(String(a._id).toUpperCase()), [1, 1, 1, 1]);
  for (const id of [String(hidden._id), "f".repeat(24)]) assert.deepEqual(await counts(id), [0, 0, 0, 0]);
  for (const project of ["", "x", { $ne: null }, [String(a._id)]])
    for (const fn of [getAnalyticsSeries, getTaskBreakdown]) await assert.rejects(fn(scope(a, b), { ...week, project }), { code: "PARAMS_INVALID" }, JSON.stringify(project));
});
test("bad params are refused, defaults end today", async () => {
  const s = scope(await newProject());
  const cases = [
    [{ interval: "hourly" }, "PARAMS_INVALID"], [{ from: { $gt: "" } }, "PARAMS_INVALID"], [{ x: 1 }, "PARAMS_INVALID"], [{ from: "2026-02-30" }, "DATE_INVALID"],
    [{ from: "2026-03-10", to: "2026-03-09" }, "DATE_RANGE_INVALID"], [{ from: "2025-01-01", to: "2026-03-09" }, "DATE_RANGE_TOO_LONG"], [{ to: "2999-01-01" }, "DATE_IN_FUTURE"],
  ];
  for (const [params, code] of cases) for (const fn of [getAnalyticsSeries, getTaskBreakdown]) await assert.rejects(fn(s, params), { code }, JSON.stringify(params));
  const r = await getAnalyticsSeries(s);
  assert.deepEqual([r.points.length, r.points.at(-1).partial, r.points.at(-2).partial, r.range.partial], [30, true, false, true]);
  assert.equal((await getAnalyticsSeries(s, { interval: "weekly" })).points.at(-1).partial, true);
});
test("the reads use existing indexes", async () => {
  const [a, b] = [await newProject(), await newProject()];
  const project = { $in: [a._id, b._id] };
  await Promise.all([Task.init(), TaskEvent.init(), TestRun.init()]);
  // With an empty collection every index looks equal to the planner: mostly old tasks, a few new ones.
  await Task.collection.insertMany(Array.from({ length: 400 }, (_, i) => {
    const at = new Date(i % 40 ? "2025-01-01" : "2026-03-10");
    return { project: i % 2 ? a._id : b._id, number: i, title: "x", title_key: `x${i}`, kind: "feat", status: "completed", active: false, started_at: at, created_at: at, updated_at: at };
  }));
  const at = { $gte: new Date("2026-03-01"), $lt: new Date("2026-03-20") };
  const plans = await Promise.all([
    Task.find({ project, active: { $in: [true, false] }, updated_at: { $gte: at.$gte }, started_at: at }).sort({ updated_at: -1 }).explain("queryPlanner"),
    TaskEvent.find({ project, created_at: at, type: "status", to: { $in: ["merged"] } }).sort({ created_at: -1 }).explain("queryPlanner"),
    TestRun.find({ project, created_at: at, source: { $in: ["project", "agent"] } }).sort({ created_at: -1 }).explain("queryPlanner"),
  ]);
  const names = ["project_1_active_-1_updated_at_-1", "project_1_created_at_-1", "project_1_created_at_-1"];
  plans.forEach((p, i) => {
    const plan = JSON.stringify(p.queryPlanner.winningPlan);
    assert.ok(plan.includes(names[i]), plan);
    assert.doesNotMatch(plan, /COLLSCAN|"stage":"SORT"/);
  });
});
test("routes: viewer role, handlers take the caller and typed params", async () => {
  const p = await newProject();
  await merged(p, "A");
  const of = (path) => routes.find((r) => r.method === "GET" && r.path === path && r.role === "viewer").handler;
  const caller = { ...scope(p), actor: { role: "viewer" } };
  const params = { ...week, interval: "weekly" };
  assert.equal((await of("/api/analytics/series")(caller, params)).points[0].tasks.merged, 1);
  assert.equal((await of("/api/analytics/breakdown")(caller, params)).totals.created, 1);
  assert.equal(routes.length, 2);
});
