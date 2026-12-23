import assert from "node:assert/strict";
import { before, test } from "node:test";
import { getOverview, listActivity } from "../src/dashboard/data/overview.js";
import { routes } from "../src/dashboard/routes/overview.js";
import { Task, TaskEvent, TestRun } from "../src/models/index.js";
import { db } from "./support/harness.mjs";
import { addRun, addTask, newProject } from "./support/history.mjs";

before(db);

const ago = (days) => new Date(Date.now() - days * 24 * 3600_000).toISOString();
const see = (...projects) => ({ projects: projects.map((p) => p._id) });
const titles = (list) => list.items.map((t) => t.title);
const stages = (plan) => JSON.stringify(plan).match(/"stage":"(\w+)"/g).map((s) => s.slice(9, -1));

test("counts, and every attention list", async () => {
  const p = await newProject();
  await addTask(p, "Stuck", [[ago(3), { to: "in_progress" }], [ago(2), { to: "blocked", note: "first" }], [ago(1), { note: "API key ka intezar" }]]);
  await addTask(p, "In review", [[ago(1), { to: "review" }]], { pr_url: "https://github.com/x/demo/pull/7", pr_draft: false, review: "approved" });
  await addTask(p, "Old work", [[ago(30), { to: "in_progress" }]]);
  await addTask(p, "Old backlog", [[ago(30), { to: "backlog" }]]);
  await addTask(p, "Done", [[ago(40), { to: "completed" }]]);
  await addTask(p, "Future", [[ago(1), { to: "from_the_future" }]]);
  const o = await getOverview(see(p));
  const { statuses, ...sums } = o.tasks;
  assert.deepEqual(sums, { total: 6, active: 4, truncated: false });
  assert.deepEqual(Object.entries(statuses).filter(([, n]) => n), [["backlog", 1], ["in_progress", 1], ["blocked", 1], ["review", 1], ["completed", 1], ["other", 1]].sort((a, b) => Object.keys(statuses).indexOf(a[0]) - Object.keys(statuses).indexOf(b[0])));
  const { blocked, waiting_review, stale } = o.attention;
  assert.deepEqual([titles(blocked), blocked.items[0].reason, blocked.items[0].blocked_since.slice(0, 16)], [["Stuck"], "API key ka intezar", ago(2).slice(0, 16)]);
  assert.deepEqual([titles(waiting_review), waiting_review.items[0].review, waiting_review.items[0].pr_url], [["In review"], "approved", "https://github.com/x/demo/pull/7"]);
  assert.deepEqual([titles(stale), stale.total, stale.days], [["Old work"], 1, 7]);
  assert.equal((await getOverview(see(p), { staleDays: 60 })).attention.stale.total, 0);
  assert.equal(o.token_usage, null);
  assert.deepEqual(JSON.parse(JSON.stringify(o)), o, "plain JSON");
});

test("checks failing: the newest run of a check decides, allowed failures do not count", async () => {
  const p = await newProject();
  const add = (title, to = "in_progress", extra) => addTask(p, title, [[ago(1), { to }]], extra);
  const fixed = await add("Fixed");
  await addRun(fixed, ago(0.5), "test", false);
  await addRun(fixed, ago(0.4), "test", true);
  const broken = await add("Broken");
  await addRun(broken, ago(0.5), "lint", true);
  await addRun(broken, ago(0.5), undefined, true); // old run without a check name
  await addRun(broken, ago(0.4), "test", false);
  const allowed = await add("Allowed");
  await TestRun.collection.insertOne({ project: p._id, task: allowed._id, check: "lint", source: "project", passed: false, exception: "known", created_at: new Date() });
  await add("Status only", "testing_failed");
  await add("CI", "review", { ci: { state: "failed", sha: "abc" } });
  await addRun(await add("Closed", "cancelled"), ago(0.4), "test", false);
  const { checks_failing: f } = (await getOverview(see(p))).attention;
  assert.deepEqual(titles(f).sort(), ["Broken", "CI", "Status only"]);
  const names = Object.fromEntries(f.items.map((t) => [t.title, t.failing_checks.map((c) => c.check)]));
  assert.deepEqual(names, { Broken: ["test"], CI: ["ci"], "Status only": [] });
  assert.deepEqual([f.total, f.truncated], [3, false]);
  const short = (await getOverview(see(p), { limit: 1 })).attention.checks_failing;
  assert.deepEqual([short.items.length, short.total], [1, 3]);
});

test("results an agent only reports never count and do not fill the window", async () => {
  const p = await newProject();
  const reported = (t, passed, n) => TestRun.collection.insertMany(Array.from({ length: n }, () => ({ project: p._id, task: t._id, check: "test", source: "reported", passed, created_at: new Date() })));
  const good = await addTask(p, "Good", [[ago(1), { to: "in_progress" }]]);
  await addRun(good, ago(0.5), "test", true);
  await reported(good, false, 1);
  const bad = await addTask(p, "Bad", [[ago(1), { to: "in_progress" }]]);
  await addRun(bad, ago(0.5), "test", false);
  await reported(bad, true, 25);
  await reported(await addTask(p, "Only claims", [[ago(1), { to: "in_progress" }]]), false, 1);
  assert.deepEqual(titles((await getOverview(see(p))).attention.checks_failing), ["Bad"]);
});

test("activity: newest first, pages do not overlap", async () => {
  const p = await newProject();
  await addTask(p, "Busy", Array.from({ length: 5 }, (_, i) => [ago(5 - i), i ? { note: `step ${i}` } : { to: "in_progress" }]));
  const first = await listActivity(see(p), { pageSize: 2 });
  assert.deepEqual([first.items.map((e) => e.note), first.total, first.page, first.pageSize, first.truncated], [["step 4", "step 3"], 5, 1, 2, false]);
  assert.deepEqual([first.items[0].task.title, first.items[0].project.id], ["Busy", String(p._id)]);
  const last = await listActivity(see(p), { page: 3, pageSize: 2 });
  assert.deepEqual([last.items.length, last.items[0].to, last.items[0].from], [1, "in_progress", null]);
  assert.deepEqual((await listActivity(see(p), { page: 9 })).items, []);
  assert.deepEqual((await listActivity(see(p), { page: 10_000, pageSize: 100 })).items, [], "past the cap");
});

test("another project stays hidden, an empty scope sees nothing, a missing scope is an error", async () => {
  const [mine, other] = [await newProject("mine"), await newProject("other")];
  await addTask(other, "Private", [[ago(20), { to: "blocked", note: "private note" }]]);
  for (const scope of [see(mine), { projects: [] }]) {
    const o = await getOverview(scope);
    const a = await listActivity(scope);
    assert.deepEqual([o.tasks.total, a.total, a.items, o.projects], [0, 0, [], scope.projects.length]);
    for (const list of Object.values(o.attention)) assert.deepEqual([list.items, list.total], [[], 0]);
    assert.doesNotMatch(JSON.stringify([o, a]), /rivate/);
  }
  for (const fn of [getOverview, listActivity])
    for (const scope of [undefined, {}, { projects: null }, { projects: [String(mine._id)] }, { projects: [undefined] }]) await assert.rejects(fn(scope), { code: "SCOPE_REQUIRED" });
});

test("the project filter only narrows what the caller may see", async () => {
  const [a, b, hidden] = [await newProject("a"), await newProject("b"), await newProject("hidden")];
  for (const p of [a, b, hidden]) await addTask(p, `Task ${p.name}`, [[ago(1), { to: "blocked" }]]);
  const read = async (project) => {
    const { generated_at, ...o } = await getOverview(see(a, b), { project });
    return { o, activity: await listActivity(see(a, b), { project }) };
  };
  const both = await read(undefined);
  assert.deepEqual([both.o.projects, both.o.tasks.total, both.activity.total], [2, 2, 2]);
  const one = await read(String(a._id).toUpperCase());
  assert.deepEqual([one.o.projects, one.o.tasks.total, titles(one.o.attention.blocked), one.activity.items.map((e) => e.task.title)], [1, 1, ["Task a"], ["Task a"]]);
  const other = await read(String(hidden._id));
  assert.deepEqual([other.o.projects, other.o.tasks.total, other.activity.total], [0, 0, 0]);
  assert.deepEqual(other, await read("0".repeat(24)), "same as an unknown project");
  for (const fn of [getOverview, listActivity]) for (const project of ["x", "", { $ne: null }]) await assert.rejects(fn(see(a), { project }), { code: "BAD_PARAMS" });
});

test("bad params are refused", async () => {
  const p = await newProject();
  for (const bad of [{ staleDays: 0 }, { limit: 51 }, { limit: "5" }, { nope: 1 }, { staleDays: { $gt: 0 } }, null]) await assert.rejects(getOverview(see(p), bad), { code: "BAD_PARAMS" });
  for (const bad of [{ page: 0 }, { page: 1.5 }, { pageSize: 101 }, { page: { $gt: 0 } }]) await assert.rejects(listActivity(see(p), bad), { code: "BAD_PARAMS" });
});

test("secrets and local folders do not leave the data layer", async () => {
  const p = await newProject();
  await addTask(p, "Fix API_TOKEN=abcdef123", [[ago(20), { to: "blocked", note: "see C:\\Users\\Some One\\a.log\npassword: hunter22" }]], {
    worktree: "C:/Users/someone/demo", pr_url: "https://user:pw12345@github.com/x/demo/pull/1", description: "hidden text",
  });
  const out = JSON.stringify([await getOverview(see(p)), await listActivity(see(p))]);
  assert.doesNotMatch(out, /abcdef123|hunter22|Some One|someone|pw12345|worktree|hidden text/);
  assert.match(out, /REDACTED/);
});

test("the queries use indexes", async () => {
  const p = await newProject();
  const q = { project: { $in: [p._id, (await newProject())._id] } };
  await Promise.all([Task.init(), TaskEvent.init(), TestRun.init()]);
  const plans = [
    await Task.find({ ...q, active: true, status: "blocked" }).sort({ updated_at: 1 }).explain("queryPlanner"),
    await TaskEvent.find(q).sort({ created_at: -1 }).explain("queryPlanner"),
  ];
  for (const { queryPlanner } of plans) {
    const s = stages(queryPlanner.winningPlan);
    assert.ok(s.includes("IXSCAN") && !s.includes("COLLSCAN") && !s.includes("SORT"), s.join());
  }
  const t = await addTask(p, "T", [[ago(1), { to: "in_progress" }]]);
  await addRun(t, ago(1), "test", true);
  const counts = await Task.aggregate([{ $match: q }, { $group: { _id: "$status" } }]).explain("queryPlanner");
  assert.ok(!stages(counts).includes("COLLSCAN"));
});

test("routes: viewers can read, typed params reach the data", async () => {
  const p = await newProject();
  await addTask(p, "Routed", [[ago(20), { to: "in_progress" }]]);
  const context = { ...see(p), actor: "dashboard:test" };
  const [overview, activity] = routes;
  assert.deepEqual(routes.map((r) => [r.method, r.path, r.role]), [["GET", "/api/overview", "viewer"], ["GET", "/api/activity", "viewer"]]);
  assert.deepEqual(titles((await overview.handler(context, { staleDays: 10, limit: 5 })).attention.stale), ["Routed"]);
  assert.deepEqual((await activity.handler(context, { page: 1, pageSize: 5 })).items.map((e) => e.task.title), ["Routed"]);
  await assert.rejects(activity.handler(context, { projects: "x" }), { code: "BAD_PARAMS" });
});
