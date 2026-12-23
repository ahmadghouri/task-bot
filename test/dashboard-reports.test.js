import assert from "node:assert/strict";
import { before, test } from "node:test";
import mongoose from "mongoose";
import { getReport, reportParams } from "../src/dashboard/data/reports.js";
import { routes } from "../src/dashboard/routes/reports.js";
import { Project, TaskEvent } from "../src/models/index.js";
import { db } from "./support/harness.mjs";
import { addCalls, addRun, addTask, newProject } from "./support/history.mjs";

process.env.REPORT_TIMEZONE = "Asia/Karachi"; // UTC+5
before(db);

const now = new Date("2026-03-20T12:00:00Z"); // a Friday
const date = "2026-03-10";
const get = (projects, params = { date }) => getReport({ projects: projects.map((p) => p._id), now }, params);
const PR = "https://github.com/x/demo/pull/7";

// A project with something in every section of the report. `word` marks all its text.
async function fullProject(word) {
  const p = await newProject(`${word}-shop`);
  const at = (h) => `2026-03-10T0${h}:00:00Z`;
  const t = await addTask(p, `${word} merged`, [[at(1), { to: "in_progress" }], [at(3), { to: "review", note: `PR https://github.com/x/${word}/pull/7` }], [at(4), { to: "merged" }], [at(5), { to: "completed" }]],
    { pr_url: `https://github.com/x/${word}/pull/7`, issue_url: `https://github.com/x/${word}/issues/1` });
  await addTask(p, `${word} running`, [[at(1), { to: "in_progress" }]]);
  await addTask(p, `${word} waiting`, [[at(1), { to: "planning" }]]);
  await addTask(p, `${word} stuck`, [[at(1), { to: "blocked", note: `${word} reason` }]]);
  await addTask(p, `${word} dropped`, [[at(1), { to: "in_progress" }], [at(2), { to: "cancelled" }]]);
  await addRun(t, at(3), "test", true);
  await addCalls(p, `${word}-client`, `${word}-session`, [[at(3), true]]);
  return p;
}

test("a full day: structured report, Markdown and plain JSON", async () => {
  const p = await fullProject("alpha");
  const r = await get([p]);
  const [x] = r.report.projects;
  const lists = ["completed", "merged", "prs_opened", "in_progress", "pending", "blocked", "cancelled"];
  assert.deepEqual(lists.map((k) => x[k].length), [1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual([x.id, x.name], [String(p._id), "alpha-shop"]);
  assert.deepEqual([x.merged[0].pr_url, x.merged[0].elapsed_ms, x.merged[0].at], ["https://github.com/x/alpha/pull/7", 2 * 3600_000, "2026-03-10T04:00:00.000Z"]);
  assert.equal(x.blocked[0].reason, "alpha reason");
  assert.deepEqual(x.tests, { runs: 1, passed: 1, failed: 0, checks: [{ check: "test", runs: 1, passed: 1, failed: 0 }] });
  assert.deepEqual(x.activity.agents, [{ client: "alpha-client", sessions: 1, calls: 1, failed_calls: 0 }]);
  assert.deepEqual(r.report.period, { kind: "daily", zone: "Asia/Karachi", from: date, to: date, start: "2026-03-09T19:00:00.000Z", end: "2026-03-10T19:00:00.000Z", partial: false });
  assert.deepEqual([r.report.token_usage, r.report.truncated, r.report.scope], [null, false, "selected"]);
  assert.match(r.markdown, /^# Daily report: alpha-shop\n[\s\S]*alpha merged[\s\S]*\[PR #7\]\(https:\/\/github\.com\/x\/alpha\/pull\/7\)/);
  assert.deepEqual(JSON.parse(JSON.stringify(r)), r);
});

test("a missing or wrong project list throws and never means all projects", async () => {
  await fullProject("beta");
  const id = new mongoose.Types.ObjectId();
  for (const ctx of [undefined, {}, { projects: undefined }, { projects: null }, { projects: false }, { projects: "" }, { projects: {} }, { projects: { length: 0 } }, { projects: String(id) }, { projects: id },
    { projects: [undefined] }, { projects: [null] }, { projects: [id, undefined] }, { projects: [{ $ne: null }] }, { projects: [[]] }])
    await assert.rejects(getReport(ctx, { date }), { code: "PROJECTS_REQUIRED" });
});
test("an empty list gives an empty report, also when projects with data exist", async () => {
  await fullProject("gamma");
  for (const params of [{ date }, { kind: "weekly", date }, undefined]) {
    const r = await get([], params);
    assert.deepEqual([r.report.projects, r.report.scope, r.report.truncated], [[], "selected", false]);
    assert.doesNotMatch(JSON.stringify(r), /gamma|all projects/);
  }
});
test("params cannot widen access", async () => {
  const [mine, other] = [await fullProject("delta"), await fullProject("hidden")];
  for (const extra of [{ projects: [String(other._id)] }, { projects: undefined }, { all_projects: true }, { scope: "all" }, { now: "2030-01-01" }])
    await assert.rejects(get([mine], { date, ...extra }), { code: "PARAMS_INVALID" });
  const code = (list, project) => get(list, { date, project }).then(() => null, (e) => [e.code, e.message]);
  const missing = await code([mine], String(new mongoose.Types.ObjectId()));
  assert.equal(missing[0], "PROJECT_NOT_FOUND");
  assert.deepEqual(await code([mine], String(other._id)), missing, "hidden looks the same as missing");
  assert.deepEqual(await code([], String(mine._id)), missing, "an empty list stays empty");
});
test("nothing of another project is in the output", async () => {
  const [mine, other] = [await fullProject("epsilon"), await fullProject("zulu")];
  // One agent session worked in both projects; a stray event of mine points at a task of the other one.
  await addCalls(other, "epsilon-client", "epsilon-session", [["2026-03-10T03:00:00Z", false]]);
  const foreign = await addTask(other, "zulu target", [["2026-03-10T01:00:00Z", { to: "in_progress" }]]);
  await TaskEvent.collection.insertOne({ project: mine._id, task: foreign._id, seq: 99, type: "status", to: "completed", created_at: new Date("2026-03-10T06:00:00Z") });
  for (const params of [{ date }, { kind: "weekly", date }, { date, project: String(mine._id) }]) {
    const r = await get([mine], params);
    const text = JSON.stringify(r);
    assert.match(text, /epsilon/);
    assert.doesNotMatch(text, /zulu/);
    assert.ok(!text.includes(String(other._id)) && !text.includes(String(foreign._id)));
    assert.deepEqual(r.report.projects[0].activity.agents, [{ client: "epsilon-client", sessions: 1, calls: 1, failed_calls: 0 }]);
    assert.equal(r.report.projects[0].completed.length, 1);
  }
});
test("a hidden project with the same name does not change the shown name", async () => {
  const [mine, twin] = [await newProject("same"), await newProject("same")];
  assert.equal((await get([mine])).report.projects[0].name, "same");
  const both = (await get([mine, twin])).report.projects.map((p) => p.name);
  assert.ok(both.every((n) => /^\d+\/same$/.test(n)) && both[0] !== both[1]);
});
test("one of several visible projects can be chosen", async () => {
  const [a, b] = [await fullProject("eta"), await fullProject("theta")];
  const all = await get([a, b]);
  assert.deepEqual(all.report.projects.map((p) => p.name), ["eta-shop", "theta-shop"]);
  assert.match(all.markdown, /^# Daily report: selected projects/);
  const only = await get([a, b], { date, project: String(b._id).toUpperCase() });
  assert.deepEqual(only.report.projects.map((p) => p.name), ["theta-shop"]);
  assert.match(only.markdown, /^# Daily report: theta-shop/);
});

test("previous and next period, none in the future", async () => {
  const p = await newProject();
  const dates = async (params, at = now) => { const r = await getReport({ projects: [p._id], now: at }, params); return [r.report.period.from, r.previous_date, r.next_date, r.report.period.partial]; };
  assert.deepEqual(await dates(undefined), ["2026-03-20", "2026-03-19", null, true]);
  assert.deepEqual(await dates({ date: "2026-03-19" }), ["2026-03-19", "2026-03-18", "2026-03-20", false]);
  assert.deepEqual(await dates({ date: "2026-03-01" }), ["2026-03-01", "2026-02-28", "2026-03-02", false]);
  assert.deepEqual(await dates({ kind: "weekly" }), ["2026-03-16", "2026-03-09", null, true]);
  assert.deepEqual(await dates({ kind: "weekly", date: "2026-03-11" }), ["2026-03-09", "2026-03-02", "2026-03-16", false]);
  // 19:30 UTC is already the next day in Karachi
  assert.deepEqual(await dates({ date: "2026-03-20" }, new Date("2026-03-20T19:30:00Z")), ["2026-03-20", "2026-03-19", "2026-03-21", false]);
  assert.equal((await dates({ date: "1000-01-01" }))[1], null);
  for (const kind of ["daily", "weekly"]) { // every offered date works
    const r = await get([p], { kind, date });
    for (const d of [r.previous_date, r.next_date]) assert.equal((await get([p], { kind, date: d })).report.period.from, d);
  }
});
test("bad params are refused without repeating them", async () => {
  const p = await newProject();
  for (const params of [null, "x", [], { kind: "monthly" }, { date: "2026-02-30" }, { date: "" }, { date: { $gt: "" } }, { date: ["2026-03-10"] }, { project: "zz<script>" }, { project: { $ne: null } }, { project: "" }])
    await assert.rejects(get([p], params), (e) => e.code === "PARAMS_INVALID" && !/script|2026-02-30/.test(e.message));
  await assert.rejects(get([p], { date: "2026-03-21" }), { code: "DATE_IN_FUTURE" });
  await assert.rejects(get([p], { date: "0999-01-01" }), { code: "DATE_INVALID" });
  assert.deepEqual(reportParams.parse({}), { kind: "daily" });
});

test("secrets, folders and unsafe links reach neither the report nor the Markdown", async () => {
  const p = await Project.create({ key: "local:C:/Users/Some One/private-place/demo", name: "local-demo", paths: ["C:/Users/Some One/private-place/demo"] });
  const twin = await Project.create({ key: "local:C:/Users/Some One/other-place/demo", name: "local-demo" });
  const note = "see C:\\Users\\Some One\\app\\a.log\nand /home/someone/x password: hunter22";
  const at = "2026-03-10T05:00:00Z";
  await addTask(p, "Fix API_TOKEN=abcdef123", [[at, { to: "blocked", note }]], { issue_url: "javascript:alert(1)", worktree: "C:/Users/Some One/wt", description: "private description", branch: "feat/private-branch" });
  await addTask(p, "Link one", [[at, { to: "in_progress", note: "PR https://tokenabc123@github.com/x/demo/pull/7" }], ["2026-03-10T06:00:00Z", { to: "merged" }]], { pr_url: "https://user:pass9876@github.com/x/demo/pull/7?sig=qwerty99#frag", issue_url: "file:///C:/Users/Some One/x" });
  await addTask(p, "Link two", [[at, { to: "in_progress" }]], { issue_url: "https://discord.com/api/webhooks/123/hookhookhook" });
  await addCalls(p, "agent /home/someone/bin", "leaky", [[at, true]]);
  const r = await get([p, twin]);
  assert.doesNotMatch(JSON.stringify(r), /abcdef123|hunter22|Some One|someone|private-|tokenabc123|pass9876|qwerty99|hookhook|javascript|file:|other-place|leaky/);
  const x = r.report.projects.find((q) => q.id === String(p._id));
  assert.deepEqual([x.merged[0].pr_url, x.prs_opened[0].pr_url, x.blocked[0].issue_url, x.in_progress[0].issue_url], [PR, PR, null, null]);
  assert.ok(r.markdown.includes(`(${PR})`));
});
test("a project without data, and tasks with missing or unknown values", async () => {
  const empty = await get([await newProject("empty")]);
  const [x] = empty.report.projects;
  assert.deepEqual([x.completed, x.blocked, x.development.average_ms, x.tests.runs], [[], [], null, 0]);
  assert.match(empty.markdown, /No tasks were completed/);
  const p = await newProject();
  const t = await addTask(p, "Bare", [["2026-03-10T05:00:00Z", { to: "in_progress" }]], { issue: undefined, started_at: undefined, review: { state: "new-kind" }, ci: { url: "x" }, parent: null });
  await addTask(p, "Future status", [["2026-03-10T05:00:00Z", { to: "teleported" }]]);
  await addRun(t, "2026-03-10T06:00:00Z", undefined, false);
  const r = await get([p]);
  const [y] = r.report.projects;
  assert.deepEqual([y.in_progress.length, y.in_progress[0].issue, y.in_progress[0].issue_url, y.tests.failed], [1, null, null, 1]);
  assert.doesNotMatch(JSON.stringify(r), /undefined|NaN|new-kind/);
});

test("the queries of a report use an index", async () => {
  const p = await fullProject("iota");
  const seen = [];
  const profile = mongoose.connection.db;
  await profile.command({ profile: 2 });
  try {
    await get([p], { kind: "weekly", date });
  } finally {
    await profile.command({ profile: 0 });
  }
  for (const op of await profile.collection("system.profile").find({ op: { $in: ["query", "command"] }, planSummary: { $exists: true } }).toArray()) seen.push(`${op.ns.split(".")[1]} ${op.planSummary}`);
  for (const name of ["projects", "tasks", "task_events", "test_runs", "audit_logs", "agent_sessions"]) assert.ok(seen.some((s) => s.startsWith(name + " ")), `${name} was queried`);
  assert.deepEqual(seen.filter((s) => s.includes("COLLSCAN")), []);
});

test("the route gives the report and takes neither projects nor the time from params", async () => {
  const [mine, other] = [await fullProject("kappa"), await fullProject("lambda")];
  assert.deepEqual(routes.map((r) => [r.method, r.path, r.role]), [["GET", "/api/reports", "viewer"]]);
  const call = (params, ctx = { projects: [mine._id] }) => routes[0].handler({ actor: { role: "viewer" }, ...ctx }, params);
  const r = await call({ kind: "weekly", date });
  assert.deepEqual([r.report.projects.map((p) => p.name), r.report.period.from], [["kappa-shop"], "2026-03-09"]);
  assert.doesNotMatch(JSON.stringify(r), /lambda/);
  for (const extra of [{ now: "2030-01-01" }, { projects: [String(other._id)] }, { projects: String(other._id) }]) await assert.rejects(call({ date, ...extra }), { code: "PARAMS_INVALID" });
  await assert.rejects(call({ date: "2999-01-01" }, { projects: [mine._id], now: new Date("2999-06-01") }), { code: "DATE_IN_FUTURE" });
  await assert.rejects(call({ date }, { projects: undefined }), { code: "PROJECTS_REQUIRED" });
});
