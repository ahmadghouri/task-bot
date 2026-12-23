import assert from "node:assert/strict";
import { before, test } from "node:test";
import { checkPassRates, getTestRun, listTestRuns } from "../src/dashboard/data/test-reports.js";
import { routes } from "../src/dashboard/routes/test-reports.js";
import { TestRun } from "../src/models/index.js";
import { db } from "./support/harness.mjs";
import { addRun, addTask, newProject } from "./support/history.mjs";

before(async () => { process.env.REPORT_TIMEZONE = "Asia/Karachi"; await db(); }); // UTC+5

const seen = (...p) => ({ projects: p.map((x) => x._id) });
const newTask = (p, title = "T") => addTask(p, title, [["2026-03-01T05:00:00Z", { to: "in_progress" }]]);
const raw = async (task, over) => (await TestRun.collection.insertOne({
  project: task.project, task: task._id, check: "test", command: "npm test", source: "project", passed: true, duration_ms: 5, created_at: new Date("2026-03-10T05:00:00Z"), ...over,
})).insertedId;

test("filters: check, result, project and whole local days", async () => {
  const p = await newProject();
  const t = await newTask(p);
  await addRun(t, "2026-03-09T18:59:59Z", "test", true); // still 9 March in Karachi
  await addRun(t, "2026-03-09T19:00:00Z", "test", false);
  await addRun(t, "2026-03-10T18:59:59Z", undefined, true); // from before Phase 3
  await addRun(t, "2026-03-10T19:00:00Z", "lint", true);
  const total = async (params) => (await listTestRuns(seen(p), params)).total;
  assert.equal(await total({}), 4);
  assert.equal(await total({ from: "2026-03-10", to: "2026-03-10" }), 2);
  assert.equal(await total({ to: "2026-03-09" }), 1);
  assert.equal(await total({ from: "2026-03-11", to: "2099-01-01" }), 1);
  assert.equal(await total({ check: "test" }), 3, "a run without a check is a test run");
  assert.equal(await total({ result: "failed" }), 1);
  assert.equal(await total({ project: String(p._id), check: "lint", result: "passed" }), 1);
  const r = await listTestRuns(seen(p), { from: "2026-03-10" });
  assert.deepEqual(r.period, { from: "2026-03-10", to: null, zone: "Asia/Karachi" });
  assert.deepEqual(r.items.map((i) => [i.check, i.result]), [["lint", "passed"], ["test", "passed"], ["test", "failed"]], "newest first");
  assert.deepEqual(r.items[0].task, { id: String(t._id), number: t.number, title: "T" });
});

test("only the project's own check is verified; unknown sources and values are tolerated", async () => {
  const p = await newProject();
  const t = await newTask(p);
  await raw(t, {});
  await raw(t, { passed: false });
  await raw(t, { source: "agent" });
  await raw(t, { source: "reported", check: "e2e", duration_ms: undefined, agent: "Codex", note: "ran by hand, token=abcd1234" });
  await raw(t, { source: undefined, passed: null });
  const { items } = await listTestRuns(seen(p), {});
  const kinds = items.map((i) => `${i.origin} ${i.verified} ${i.result}`).sort();
  assert.deepEqual(kinds, ["agent_command false passed", "project_check true failed", "project_check true passed", "reported false passed", "reported false unknown"]);
  const claim = items.find((i) => i.check === "e2e");
  assert.deepEqual([claim.reported_by, claim.note, claim.duration_ms], ["Codex", "ran by hand, token=[REDACTED]", null]);
  assert.equal((await listTestRuns(seen(p), { trust: "verified" })).total, 2);
  assert.equal((await listTestRuns(seen(p), { trust: "unverified" })).total, 3);
  for (const [origin, total] of [["project_check", 2], ["agent_command", 1], ["reported", 2]]) {
    const r = await listTestRuns(seen(p), { origin });
    assert.equal(r.total, total, origin);
    assert.ok(r.items.every((i) => i.origin === origin), origin);
  }
  assert.equal((await listTestRuns(seen(p), { trust: "unverified", origin: "agent_command" })).total, 1);
  assert.equal((await listTestRuns(seen(p), { trust: "verified", origin: "reported" })).total, 0, "both filters apply");
  assert.deepEqual((await checkPassRates(seen(p), {})).checks, [
    { check: "test", project_check: { runs: 2, passed: 1, failed: 1, pass_rate: 0.5 }, agent_command: { runs: 1, passed: 1, failed: 0, pass_rate: 1 }, reported: { runs: 1, passed: 0, failed: 0 } },
    { check: "e2e", project_check: { runs: 0, passed: 0, failed: 0, pass_rate: null }, agent_command: { runs: 0, passed: 0, failed: 0, pass_rate: null }, reported: { runs: 1, passed: 1, failed: 0 } },
  ]);
});

test("pass rate follows the filters and is empty without runs", async () => {
  const p = await newProject();
  const t = await newTask(p);
  await addRun(t, "2026-03-10T05:00:00Z", "build", false);
  await addRun(t, "2026-03-12T05:00:00Z", "build", true);
  await addRun(t, "2026-03-12T05:00:00Z", "lint", true);
  const rate = await checkPassRates(seen(p), { check: "build", from: "2026-03-12" });
  assert.deepEqual(rate.checks.map((c) => [c.check, c.project_check.runs, c.project_check.pass_rate]), [["build", 1, 1]]);
  assert.equal(rate.truncated, false);
  assert.deepEqual((await checkPassRates(seen(await newProject()), {})).checks, []);
});

test("one run: every field, redacted, and it says that no output was stored", async () => {
  const p = await newProject();
  const t = await newTask(p);
  const id = await raw(t, {
    passed: false, command: "API_TOKEN=abcdef123456 node C:\\Users\\someone\\run.js", exception: "known, password=hunter2222", commit: "a".repeat(40),
    exit_code: 1, timed_out: true, duration_ms: 1200, tests_passed: 3, tests_failed: 2, output: "must not appear", secret_field: "x",
  });
  const run = await getTestRun(seen(p), { id: String(id) });
  assert.deepEqual(run, {
    id: String(id), project: { id: String(p._id), name: "demo" }, task: { id: String(t._id), number: t.number, title: "T" },
    check: "test", result: "failed", verified: true, origin: "project_check", allowed_failure: "known, password=[REDACTED]",
    command: "API_TOKEN=[REDACTED] node [local path]", commit: "a".repeat(40), exit_code: 1, timed_out: true, duration_ms: 1200,
    tests_passed: 3, tests_failed: 2, reported_by: null, note: null, created_at: "2026-03-10T05:00:00.000Z", output: null, output_recorded: false,
  });
  assert.doesNotMatch(JSON.stringify(await listTestRuns(seen(p), {})), /abcdef|someone|hunter|must not/);
});

test("pages do not overlap when runs share a moment", async () => {
  const p = await newProject();
  const t = await newTask(p);
  for (let i = 0; i < 5; i++) await raw(t, {});
  const pages = await Promise.all([1, 2, 3, 4].map((page) => listTestRuns(seen(p), { page, pageSize: 2 })));
  assert.deepEqual(pages.map((r) => r.items.length), [2, 2, 1, 0]);
  assert.equal(new Set(pages.flatMap((r) => r.items.map((i) => i.id))).size, 5);
  assert.equal(pages[0].total, 5);
});

test("another project stays hidden, and missing projects never mean all", async () => {
  const [a, b] = [await newProject("a"), await newProject("b")];
  await raw(await newTask(a), {});
  const theirs = String(await raw(await newTask(b), {}));
  assert.equal((await listTestRuns(seen(a), {})).total, 1);
  assert.equal((await listTestRuns(seen(a), { project: String(b._id) })).total, 0);
  assert.deepEqual((await checkPassRates(seen(a), { project: String(b._id) })).checks, []);
  const failure = (ctx, id) => getTestRun(ctx, { id }).then(() => assert.fail("found"), (e) => [e.code, e.message]);
  const unknown = await failure(seen(a), "f".repeat(24));
  assert.equal(unknown[0], "TEST_RUN_NOT_FOUND");
  assert.deepEqual(await failure(seen(a), theirs), unknown);
  assert.deepEqual(await failure({ projects: [] }, theirs), unknown);
  assert.equal((await listTestRuns({ projects: [] }, {})).total, 0);
  for (const ctx of [undefined, {}, { projects: "all" }, { projects: [null] }])
    for (const run of [() => listTestRuns(ctx, {}), () => checkPassRates(ctx, {}), () => getTestRun(ctx, { id: theirs })]) await assert.rejects(run(), { code: "PROJECTS_REQUIRED" });
});

test("bad params are refused", async () => {
  const p = await newProject();
  for (const params of [{ from: "2026-02-30" }, { from: "10-03-2026" }, { from: "2026-03-11", to: "2026-03-10" }, { check: "x" }, { check: { $ne: "x" } }, { extra: 1 }, { project: "x" }]) {
    await assert.rejects(listTestRuns(seen(p), params), { code: "PARAMS_INVALID" }, JSON.stringify(params));
    await assert.rejects(checkPassRates(seen(p), params), { code: "PARAMS_INVALID" }, JSON.stringify(params));
  }
  for (const params of [{ pageSize: 1000 }, { result: "maybe" }, { trust: true }, { origin: "agent" }]) await assert.rejects(listTestRuns(seen(p), params), { code: "PARAMS_INVALID" });
  for (const id of [undefined, "x", { $ne: null }]) await assert.rejects(getTestRun(seen(p), { id }), { code: "PARAMS_INVALID" });
});

test("the project index is used", async () => {
  const [a, b] = [await newProject(), await newProject()];
  const plan = JSON.stringify(await TestRun.find({ project: { $in: [a._id, b._id] } }).sort({ created_at: -1, _id: -1 }).limit(20).explain("queryPlanner"));
  assert.match(plan, /project_1_created_at_-1/);
  assert.doesNotMatch(plan.split("rejectedPlans")[0], /COLLSCAN/);
});

test("routes hand typed params to the data functions", async () => {
  const p = await newProject();
  const id = String(await raw(await newTask(p), {}));
  const call = (path, params, ctx = seen(p)) => routes.find((r) => r.path === path).handler({ ...ctx, actor: "a@example.com" }, params);
  assert.ok(routes.every((r) => r.method === "GET" && r.role === "viewer"));
  const r = await call("/api/test-runs", { page: 1, pageSize: 5, result: "passed" });
  assert.deepEqual([r.total, r.pageSize, r.items[0].id], [1, 5, id]);
  assert.equal((await call("/api/test-runs/:id", { id })).id, id);
  assert.equal((await call("/api/check-rates", { check: "test" })).checks[0].project_check.pass_rate, 1);
  await assert.rejects(call("/api/test-runs/:id", { id }, { projects: [] }), { code: "TEST_RUN_NOT_FOUND" });
  await assert.rejects(call("/api/check-rates", { page: 1 }), { code: "PARAMS_INVALID" });
});
