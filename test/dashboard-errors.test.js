import assert from "node:assert/strict";
import { before, test } from "node:test";
import mongoose from "mongoose";
import { AuditLog, NotificationJob, Operation, WebhookEvent } from "../src/models/index.js";
import { listFailedCalls, listFailedOperations, listFailedWebhookEvents, listFailureCodes, listNotificationProblems } from "../src/dashboard/data/errors.js";
import { routes } from "../src/dashboard/routes/errors.js";
import { db } from "./support/harness.mjs";
import { addCalls, addTask, newProject } from "./support/history.mjs";

before(db);

const ago = (minutes) => new Date(Date.now() - minutes * 60_000);
const see = (...projects) => ({ projects: projects.map((p) => p._id) });
const setup = async (title = "Add login") => {
  const p = await newProject();
  return { p, t: await addTask(p, title, [[ago(600), { to: "in_progress", type: "created" }]]) };
};
const refs = (t) => ({ project: t.project, task: t._id });
let n = 0;
const addOp = (t, status, minutes, more = {}) =>
  Operation.collection.insertOne({ key: `k${++n}`, type: "pr_create", ...refs(t), status, attempts: 1, created_at: ago(minutes), updated_at: ago(minutes), ...more });
const addJob = (t, seq, status, minutes, more = {}) =>
  NotificationJob.collection.insertOne({ ...refs(t), seq, payload: { content: "PAYLOAD" }, status, attempts: 0, next_attempt_at: ago(minutes), created_at: ago(minutes), updated_at: ago(minutes), ...more });
const all = [listFailedOperations, listNotificationProblems, listFailureCodes, listFailedCalls, listFailedWebhookEvents];

// The secrets are built from parts, so scanners do not take this file for a leak.
const TOKEN = "ghp_" + "a1B2".repeat(9);
const DIRTY = `push failed\n${TOKEN} at C:\\Users\\someone\\demo mongodb+srv://bob:hunter22@db.example.net/x https://bob:pw12345@git.example.net/r password=hunter22`;
const assertClean = (value) => assert.doesNotMatch(JSON.stringify(value), /ghp_|someone|hunter22|bob|example\.net|pw12345|PAYLOAD|\\n/);

test("operations: failed and stuck ones, not the running or finished ones", async () => {
  const { p, t } = await setup();
  const lease = (minutes) => ({ leases: { run: { owner: "x", until: ago(minutes) } } });
  await addOp(t, "failed", 50, { last_error: DIRTY });
  await addOp(t, "failed", 40, lease(-5));
  await addOp(t, "pending", 30, lease(29));
  await addOp(t, "pending", 20);
  await addOp(t, "pending", 10, lease(-5)); // running
  await addOp(t, "pending", 0); // just begun
  await addOp(t, "succeeded", 5);
  const r = await listFailedOperations(see(p), {});
  assert.deepEqual(r.items.map((o) => [o.state, o.retrying]), [["stuck", false], ["stuck", false], ["failed", true], ["failed", false]]);
  assert.deepEqual([r.total, r.page, r.pageSize, r.truncated], [4, 1, 20, false]);
  const o = r.items[3];
  assert.deepEqual([o.task.id, o.task.title, o.project, o.type, o.attempts], [String(t._id), "Add login", { id: String(p._id), name: "demo" }, "pr_create", 1]);
  assert.match(o.error, /^push failed \[REDACTED\]/);
  assertClean(r);
  assert.deepEqual(r, JSON.parse(JSON.stringify(r)), "plain JSON");
});

test("notifications: attempts, next retry and the queue order", async () => {
  const { p, t } = await setup();
  const retry = ago(-30);
  await addJob(t, 1, "failed", 60, { attempts: 1, last_error: DIRTY });
  await addJob(t, 2, "pending", 50, { attempts: 3, next_attempt_at: retry, last_error: "Discord error 401" });
  await addJob(t, 3, "pending", 40);
  await addJob(t, 4, "sent", 30);
  const { items, total } = await listNotificationProblems(see(p), {});
  assert.equal(total, 3);
  assert.deepEqual(items.map((i) => [i.state, i.attempts, i.next_retry_at, i.behind_earlier]), [
    ["waiting", 0, retry.toISOString(), true], ["waiting", 3, retry.toISOString(), false], ["failed", 1, null, false],
  ]);
  assert.equal(items[1].error, "Discord error 401");
  assertClean(items);
  assert.equal((await listNotificationProblems(see(p), { state: "failed" })).total, 1);
  assert.equal((await listNotificationProblems(see(p), { state: "waiting" })).total, 2);
});

test("notifications: the card waits for every message", async () => {
  const { p, t } = await setup();
  const alone = await addTask(p, "Only a card", [[ago(600), { to: "in_progress", type: "created" }]]);
  const retry = ago(-30), cardRetry = ago(-10);
  await addJob(t, 0, "pending", 10, { kind: "card", next_attempt_at: cardRetry });
  await addJob(t, 1, "pending", 20, { kind: "message", next_attempt_at: retry });
  await addJob(t, 2, "pending", 30); // from before kinds existed
  await addJob(alone, 0, "pending", 40, { kind: "card", next_attempt_at: cardRetry });
  const { items } = await listNotificationProblems(see(p), {});
  assert.deepEqual(items.map((i) => [i.kind, i.next_retry_at, i.behind_earlier]), [
    ["card", retry.toISOString(), true], ["message", retry.toISOString(), false], ["message", retry.toISOString(), true], ["card", cardRetry.toISOString(), false],
  ]);
});

test("tool calls: grouped by code, and the calls behind a code", async () => {
  const { p, t } = await setup();
  const add = (code, action, minutes, more = {}) => AuditLog.collection.insertOne({ ...refs(t), action, ok: false, code, session: `s-${p._id}`, created_at: ago(minutes), ...more });
  await addCalls(p, "codex", `s-${p._id}`, [[ago(5), true]]);
  await add("TESTS_FAILED", "finish_task", 30, { duration_ms: 12 });
  await add("TESTS_FAILED", "finish_task", 20);
  await add("TESTS_FAILED", "run_task_checks", 10);
  await add("LOCKED", "start_task", 5);
  await add(undefined, "start_task", 4);
  await add("LOCKED", "start_task", 60 * 24 * 40); // older than 30 days
  await add("LOCKED", "discord:/tasks", 3, { session: null });
  const r = await listFailureCodes(see(p), {});
  assert.deepEqual(r.items.map((c) => [c.code, c.calls]), [["TESTS_FAILED", 3], [null, 1], ["LOCKED", 1]]);
  assert.deepEqual(r.items[0].tools, [{ tool: "finish_task", calls: 2 }, { tool: "run_task_checks", calls: 1 }]);
  assert.deepEqual([r.total, r.calls, r.days, r.truncated], [3, 5, 30, false]);
  assert.equal((await listFailureCodes(see(p), { days: "90" })).calls, 6);
  assert.deepEqual((await listFailureCodes(see(p), { page: 2, pageSize: 2 })).items.map((c) => c.code), ["LOCKED"]);
  const calls = await listFailedCalls(see(p), { code: "TESTS_FAILED" });
  assert.deepEqual(calls.items.map((c) => c.tool), ["run_task_checks", "finish_task", "finish_task"]);
  assert.deepEqual([calls.items[2].client, calls.items[2].duration_ms, calls.items[2].task.id], ["codex", 12, String(t._id)]);
});

test("webhook events: only for an owner", async () => {
  const p = await newProject();
  const add = (status, minutes, more) => WebhookEvent.collection.insertOne({ delivery_id: `d-${++n}`, event: "pull_request", status, created_at: ago(minutes), ...more });
  await add("failed", 9, { last_error: DIRTY, processed_at: ago(8) });
  await add("failed", 5, { attempts: 20, repo: "github.com/x/demo" });
  await add("processed", 1);
  for (const params of [undefined, {}, { isOwner: false }]) {
    const r = await listFailedWebhookEvents(see(p), params);
    assert.deepEqual([r.items, r.total, r.restricted], [[], 0, true]);
  }
  await assert.rejects(listFailedWebhookEvents(see(p), { isOwner: "true" }), { code: "PARAMS_INVALID" }, "text from a query string is refused");
  const r = await listFailedWebhookEvents(see(p), { isOwner: true });
  assert.deepEqual(r.items.map((e) => [e.attempts, e.repo]), [[20, "github.com/x/demo"], [null, null]]);
  assert.deepEqual([r.total, r.restricted], [2, false]);
  assertClean(r);
  assert.deepEqual((await listFailedWebhookEvents(see(), { isOwner: true })).items, []);
});

test("pages do not overlap", async () => {
  const { p, t } = await setup();
  const same = ago(9);
  for (let i = 1; i <= 5; i++) await addJob(t, i, "failed", 9, { updated_at: same });
  const pages = [];
  for (const page of [1, "2", 3, 4]) pages.push(await listNotificationProblems(see(p), { page, pageSize: 2 }));
  assert.deepEqual(pages.map((r) => [r.items.length, r.total]), [[2, 5], [2, 5], [1, 5], [0, 5]]);
  assert.equal(new Set(pages.flatMap((r) => r.items.map((i) => i.id))).size, 5);
});

test("another project stays hidden", async () => {
  const mine = await setup("mine");
  const other = await setup("other");
  for (const { p, t } of [mine, other]) {
    await addOp(t, "failed", 5);
    await addJob(t, 1, "failed", 5);
    await addCalls(p, "codex", `h-${p._id}`, [[ago(5), false]]);
  }
  const nobody = String(new mongoose.Types.ObjectId());
  for (const list of all.slice(0, 4)) {
    assert.equal((await list(see(mine.p), {})).total, 1, list.name);
    assert.doesNotMatch(JSON.stringify(await list(see(mine.p), {})), new RegExp(String(other.p._id)));
    assert.equal((await list(see(mine.p, other.p), { project: String(other.p._id) })).total, 1, list.name);
    const hidden = await list(see(mine.p), { project: String(other.p._id) });
    assert.deepEqual(hidden, await list(see(mine.p), { project: nobody }), "same as one that does not exist");
    assert.equal(hidden.total, 0);
  }
  // A row whose task belongs to another project does not reveal that task.
  await addOp({ project: mine.p._id, _id: other.t._id }, "failed", 1);
  assert.equal((await listFailedOperations(see(mine.p), {})).items[0].task, null);
});

test("no projects, no data, bad params", async () => {
  const p = await newProject();
  for (const list of all) {
    for (const ctx of [undefined, {}, { projects: null }, { projects: "all" }]) await assert.rejects(list(ctx, {}), { code: "PROJECTS_REQUIRED" }, list.name);
    assert.deepEqual((await list({ projects: [] }, {})).items, []);
    for (const bad of [{ page: 0 }, { page: 1.5 }, { page: { $gt: 0 } }, { pageSize: 101 }, { pageSize: "x" }, { extra: 1 }, { project: { $ne: null } }])
      await assert.rejects(list(see(p), bad), { code: "PARAMS_INVALID" }, `${list.name} ${JSON.stringify(bad)}`);
  }
  for (const list of all.slice(0, 4)) assert.deepEqual((await list(see(p))).items, []);
  await assert.rejects(listNotificationProblems(see(p), { state: "sent" }), { code: "PARAMS_INVALID" });
  for (const code of [{ $ne: "" }, "a.*", "x".repeat(61)]) await assert.rejects(listFailedCalls(see(p), { code }), { code: "PARAMS_INVALID" });
  await assert.rejects(listFailureCodes(see(p), { days: 91 }), { code: "PARAMS_INVALID" });
});

test("every query uses an index", async () => {
  const { p } = await setup();
  const explain = (coll, filter, sort) => mongoose.connection.db.collection(coll).find(filter).sort(sort).explain("queryPlanner");
  const project = { $in: [p._id] };
  const found = await Promise.all([
    explain("operations", { project, status: { $in: ["failed", "pending"] } }, { updated_at: -1, _id: -1 }),
    explain("notification_jobs", { project, status: { $in: ["failed", "pending"] } }, { updated_at: -1, _id: -1 }),
    explain("audit_logs", { project, ok: false, created_at: { $gte: ago(60) }, session: { $type: "string" } }, { created_at: -1, _id: -1 }),
    explain("webhook_events", { status: "failed" }, { created_at: -1, _id: -1 }),
  ]);
  const used = found.map((e) => JSON.stringify(e.queryPlanner.winningPlan).match(/"indexName":"([^"]+)"/)?.[1]);
  assert.deepEqual(used.slice(0, 3), ["project_1_status_1", "status_1_next_attempt_at_1", "project_1_created_at_-1"]);
  assert.match(used[3], /^status_1_/); // the second field differs between branches
  assert.ok(found.every((e) => !JSON.stringify(e.queryPlanner.winningPlan).includes("COLLSCAN")));
});

test("routes: roles, typed params, and isOwner only from the session", async () => {
  const { p, t } = await setup();
  await addOp(t, "failed", 5);
  await addJob(t, 1, "failed", 5);
  await addCalls(p, "codex", `r-${p._id}`, [[ago(5), false]]);
  await WebhookEvent.collection.insertOne({ delivery_id: `d-${++n}`, event: "issues", status: "failed", created_at: ago(1) });
  assert.deepEqual(routes.map((r) => [r.method, r.path.replace("/api/errors/", ""), r.role]), [
    ["GET", "operations", "viewer"], ["GET", "notifications", "viewer"], ["GET", "codes", "viewer"], ["GET", "calls", "viewer"], ["GET", "webhooks", "owner"],
  ]);
  const call = (name, role, params) => routes.find((r) => r.path === `/api/errors/${name}`).handler({ ...see(p), actor: { id: "x", role } }, params);
  for (const name of ["operations", "notifications", "codes", "calls"]) {
    const r = await call(name, "viewer", { page: 1, pageSize: 5, project: String(p._id) });
    assert.deepEqual([r.total, r.pageSize], [1, 5], name);
    await assert.rejects(call(name, "viewer", { isOwner: true }), { code: "PARAMS_INVALID" }, name);
  }
  assert.equal((await call("codes", "viewer", { days: 7 })).days, 7);
  for (const isOwner of [true, "true"]) {
    const r = await call("webhooks", "member", { isOwner });
    assert.deepEqual([r.items, r.total, r.restricted], [[], 0, true]);
  }
  const owner = await call("webhooks", "owner", { page: 1, pageSize: 5, isOwner: false });
  assert.equal(owner.restricted, false);
  assert.ok(owner.total >= 1);
});
