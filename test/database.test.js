import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { before, describe, test } from "node:test";
import mongoose from "mongoose";
import { withLease } from "../src/db/lease.js";
import { AgentSession, AuditLog, models, NotificationJob, Operation, Project, Task, TaskEvent, TestRun } from "../src/models/index.js";
import { retryDelay } from "../src/services/notifications.js";
import { runOnce } from "../src/services/operations.js";
import { projectKey } from "../src/services/projects.js";
import { recoverStuckTasks } from "../src/services/recovery.js";
import { createTask, record, transition } from "../src/services/tasks.js";
import { sleep } from "../src/util.js";
import { BOT, db, git, makeRepo } from "./support/harness.mjs";

let n = 0;
const newProject = () => Project.create({ key: `test/${++n}`, name: "demo" });
const fields = (over) => ({ title: "Add login", kind: "feat", status: "in_progress", branch: "feat/1-x", issue: 1, started_at: new Date(), ...over });
const settled = (list, code) => { const bad = list.filter((r) => r.status === "rejected"); for (const r of bad) assert.equal(r.reason.code, code, r.reason.stack); return list.length - bad.length; };

before(db);

describe("database", { concurrency: 2 }, () => {
test("all required collections exist with their indexes", async () => {
  const names = ["agent_runs", "agent_sessions", "audit_logs", "dashboard_sessions", "incident_events", "incident_states", "incidents", "lesson_evidence", "lessons", "notification_jobs", "operations", "previews", "projects", "runners", "task_events", "task_memory", "task_reviews", "tasks", "teams", "test_runs", "users", "webhook_events"];
  assert.deepEqual(models.map((m) => m.collection.name).sort(), names);
  for (const m of models) assert.equal((await m.collection.indexes()).length, m.schema.indexes().length + 1, m.modelName);
});
test("concurrent creates: one task per title, issue and branch", async () => {
  const p = await newProject();
  assert.equal(settled(await Promise.allSettled(Array.from({ length: 8 }, () => createTask(p, fields()))), "DUPLICATE_TASK"), 1);
  await assert.rejects(createTask(p, fields({ title: "Other", branch: "b" })), { code: "DUPLICATE_TASK" });
  await assert.rejects(createTask(p, fields({ title: "Other", issue: 2 })), { code: "DUPLICATE_TASK" });
  await createTask(await newProject(), fields()); // another project is independent
  const t = await Task.findOne({ project: p._id }).lean();
  await transition(t, "cancelled");
  assert.equal((await createTask(p, fields())).number > 1, true, "allowed again once the first is closed");
});
test("parallel creates get different task numbers", async () => {
  const p = await newProject();
  const made = await Promise.all([1, 2, 3, 4, 5].map((i) => createTask(p, fields({ title: "t" + i, issue: i, branch: "b" + i }))));
  assert.equal(new Set(made.map((t) => t.number)).size, 5);
});
test("transitions: invalid ones are refused, a race has one winner, history matches", async () => {
  const t = await createTask(await newProject(), fields());
  assert.throws(() => transition(t, "completed"), { code: "INVALID_TRANSITION" });
  assert.equal(settled(await Promise.allSettled(Array.from({ length: 6 }, () => transition(t, "testing"))), "STALE_TASK"), 1);
  const events = await TaskEvent.find({ task: t._id }).sort({ seq: 1 }).lean();
  assert.deepEqual(events.map((e) => [e.from, e.to]), [[undefined, "in_progress"], ["in_progress", "testing"]]);
});
test("parallel progress notes are all kept, in one order", async () => {
  const t = await createTask(await newProject(), fields());
  await Promise.all(Array.from({ length: 10 }, (_, i) => record(t, { note: "n" + i, notify: { content: "n" + i } })));
  assert.equal(await NotificationJob.countDocuments({ task: t._id }), 10);
  assert.equal((await Task.findById(t._id)).version, 11);
});
test("a failed write rolls back the whole change", async () => {
  const t = await createTask(await newProject(), fields());
  await NotificationJob.create({ project: t.project, task: t._id, seq: 2, payload: { content: "taken" } });
  await assert.rejects(transition(t, "testing", { notify: { content: "x" } }));
  assert.equal((await Task.findById(t._id)).status, "in_progress");
  assert.equal(await TaskEvent.countDocuments({ task: t._id }), 1);
});
test("lease: one holder at a time, expired ones are taken over", async () => {
  const p = await newProject();
  let inside = 0, max = 0;
  await Promise.all([1, 2, 3, 4].map(() => withLease(Project, p._id, "start", { wait: 5000 }, async () => { max = Math.max(max, ++inside); await sleep(30); inside--; })));
  assert.equal(max, 1);
  await Project.updateOne({ _id: p._id }, { $set: { "leases.start": { owner: "live", until: new Date(Date.now() + 60_000) } } });
  await assert.rejects(withLease(Project, p._id, "start", {}, () => {}), { code: "LOCKED" });
  await Project.updateOne({ _id: p._id }, { $set: { "leases.start.until": new Date(0) } });
  assert.equal(await withLease(Project, p._id, "start", {}, () => "ok"), "ok");
});
test("lease is renewed during long work", async () => {
  const p = await newProject();
  await withLease(Project, p._id, "start", { ttl: 1500 }, async () => { // long enough that a busy computer renews in time
    await sleep(4000);
    await assert.rejects(withLease(Project, p._id, "start", {}, () => {}), { code: "LOCKED" });
  });
});
test("an external create runs once, even in parallel or after a crash", async () => {
  const task = await createTask(await newProject(), fields());
  const made = [];
  const op = (key) => ({ key: key + task._id, type: "issue_create", task, find: async () => made.find((m) => m.key === key), create: async () => { await sleep(20); const r = { key, id: made.length }; made.push(r); return r; } });
  const results = await Promise.all([1, 2, 3].map(() => runOnce(op("a"))));
  assert.equal(made.length, 1);
  assert.deepEqual(results.map((r) => r.id), [0, 0, 0]);
  await assert.rejects(runOnce({ ...op("b"), create: async () => { made.push({ key: "b", id: 9 }); throw new Error("crash TOKEN=abcdef"); } }));
  assert.equal((await runOnce(op("b"))).id, 9, "found, not created again");
  const saved = await Operation.findOne({ key: "b" + task._id }).lean();
  assert.deepEqual([saved.status, saved.attempts], ["succeeded", 2]);
});
test("backoff grows and is capped", () => {
  assert.ok(retryDelay(0) <= 15_000 && retryDelay(4) > 150_000 && retryDelay(50) <= 3_600_000);
});
test("a task stuck in testing is freed, a live one is not", async () => {
  const p = await newProject();
  const stuck = await transition(await createTask(p, fields()), "testing");
  const live = await transition(await createTask(p, fields({ title: "b", issue: 2, branch: "b" })), "testing");
  await Task.updateOne({ _id: live._id }, { $set: { "leases.finish": { owner: "x", until: new Date(Date.now() + 60_000) } } });
  await Promise.all([recoverStuckTasks(p._id), recoverStuckTasks(p._id)]);
  assert.equal((await Task.findById(stuck._id)).status, "in_progress");
  assert.equal((await Task.findById(live._id)).status, "testing");
});
test("project key: same repo for https and ssh, no credentials", () => {
  for (const u of ["https://github.com/Own/Repo.git", "git@github.com:own/repo.git", "https://user:tok3n@github.com/own/repo", "ssh://git@github.com/own/repo.git"]) assert.equal(projectKey(u), "github.com/own/repo");
  assert.match(projectKey("C:\\x\\o.git"), /^local:C:\/x/);
});

test("agent dies right after the issue is created: start again finishes the same task", async (t) => {
  const x = makeRepo(t, { hangAfterCreate: true }), s = await x.server();
  s.start().catch(() => {});
  while (!x.db().issues.length) await sleep(50);
  await s.client.close();
  assert.equal((await x.tasks())[0].status, "planning");
  x.edit((d) => { d.hangAfterCreate = false; });
  await Project.updateMany({ _id: (await x.tasks())[0].project }, { $set: { "leases.start.until": new Date(0) } }); // skip the 30s wait
  await Operation.updateMany({ task: (await x.tasks())[0]._id }, { $set: { "leases.run.until": new Date(0) } });
  const r = await (await x.server()).start();
  assert.ok(!r.isError, r.text);
  assert.equal(x.db().issues.length, 1);
  assert.deepEqual((await x.tasks()).map((y) => y.status), ["in_progress"]);
  assert.equal(git(x.dir, "branch", "--show-current"), "feat/1-add-login");
});
test("five agents start the same task: one issue, one task, one ticket", async (t) => {
  const x = makeRepo(t), servers = await Promise.all([1, 2, 3, 4, 5].map(() => x.server()));
  const r = await Promise.all(servers.map((s) => s.start()));
  assert.equal(r.filter((y) => !y.isError).length, 1);
  assert.ok(r.filter((y) => y.isError).every((y) => y.code === "DUPLICATE_TASK"), r.map((y) => y.text).join("\n"));
  assert.deepEqual([x.db().issues.length, x.db().discord.sent.length, (await x.tasks()).length], [1, 1, 1]);
});
test("blocked tasks cannot finish until unblocked; history, tests and audit are stored without secrets", async (t) => {
  const x = makeRepo(t), s = await x.server();
  x.configure({ test_command: "echo API_KEY=topsecret1 && exit 0" });
  await s.start();
  x.commit();
  await s.call("update_task", { note: "waiting, PASSWORD=topsecret1", status: "blocked" });
  assert.equal((await s.call("finish_task", { summary: "s" })).code, "TASK_BLOCKED");
  await s.call("update_task", { note: "go", status: "in_progress" });
  assert.ok(!(await s.call("finish_task", { summary: "s" })).isError);
  const [task] = await x.tasks();
  const events = await TaskEvent.find({ task: task._id }).sort({ seq: 1 }).lean();
  assert.deepEqual(events.filter((e) => e.type === "status").map((e) => e.to), ["in_progress", "blocked", "in_progress", "testing", "review"]);
  assert.deepEqual((await TestRun.find({ task: task._id }).lean()).map((r) => [r.passed, r.exit_code, r.source]), [[true, 0, "project"]]);
  assert.equal(await AuditLog.countDocuments({ task: task._id, ok: false, code: "TASK_BLOCKED" }), 1);
  const dump = JSON.stringify(await Promise.all(models.map((m) => m.find({ $or: [{ project: task.project }, { _id: task.project }] }).setOptions({ strictQuery: false }).lean())));
  assert.ok(!dump.includes("topsecret1"));
  await s.client.close();
  assert.ok((await AgentSession.findOne({ task: task._id }).lean()).ended_at, "graceful shutdown recorded");
});
test("task_status is paginated", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.call("task_status");
  const p = await Project.findOne({ key: projectKey(git(x.dir, "remote", "get-url", "origin")) });
  for (let i = 1; i <= 23; i++) await createTask(p, fields({ title: "t" + i, issue: i, branch: "b" + i }));
  const [one, two] = [(await s.call("task_status")).text, (await s.call("task_status", { page: 2 })).text];
  assert.deepEqual([one.match(/TB-/g).length, two.match(/TB-/g).length], [20, 3]);
});
test("no database: clear error, nothing created, no password shown", async (t) => {
  const x = makeRepo(t), s = await x.server({ MONGO_URI: "mongodb://me:hunter2@127.0.0.1:9/x" });
  const r = await s.start();
  assert.equal(r.code, "DB_UNAVAILABLE");
  assert.ok(!r.text.includes("hunter2"));
  assert.equal(x.db().issues.length, 0);
});
test("migration: required, dry run changes nothing, apply is repeatable", async (t) => {
  const x = makeRepo(t), s = await x.server();
  const task = (issue, status, more) => ({ issue, title: "Old " + issue, status, kind: "fix", base: "main", started: "2026-01-01T00:00:00Z", ...more });
  const old = JSON.stringify({ tasks: { "fix/1-a": task(1, "in_progress", { discord_thread_id: "T9" }), "fix/2-b": task(2, "done"), "fix/3-c": task(3, "review", { draft: true, pr_url: "u" }), "x": {} }, discord_queue: [{ branch: "fix/1-a", payload: { content: "late TOKEN=abcdef" } }] });
  fs.writeFileSync(x.legacy, old);
  assert.equal((await s.call("task_status")).code, "MIGRATION_NEEDED");
  const run = (...a) => spawnSync(process.execPath, [path.join(BOT, "scripts/migrate.js"), x.dir, ...a]).stdout.toString();
  assert.match(run(), /DRY RUN/);
  assert.equal((await x.tasks()).length, 0);
  assert.match(run("--apply"), /Import mukammal/);
  assert.match(run("--apply"), /Pehle se import/);
  assert.deepEqual((await x.tasks()).map((y) => y.status), ["in_progress", "completed", "in_progress"]);
  assert.equal(await x.queued(), 1);
  assert.equal(fs.readFileSync(x.legacy, "utf8"), old);
  assert.ok(fs.readdirSync(path.dirname(x.legacy)).some((f) => f.includes(".backup-")));
  git(x.dir, "switch", "-qc", "fix/1-a");
  assert.match((await s.call("update_task", { note: "after" })).text, /Discord: done/);
  assert.deepEqual(x.db().discord.sent.map((m) => m.thread), ["T9", "T9"]);
  assert.ok(!JSON.stringify(x.db().discord).includes("abcdef"));
});
});
