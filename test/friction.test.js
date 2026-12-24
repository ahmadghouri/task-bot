// Outdated processes, "no change without a task", mentions and reminders.
import { edit, read } from "./support/in-process.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { db, git, hook, makeRepo } from "./support/harness.mjs";
import { NotificationJob, Task } from "../src/models/index.js";
import { routes } from "../src/dashboard/routes/discord-mention.js";
import { deliverDue } from "../src/services/notifications.js";
import { isDue, nextStep, queueReminders } from "../src/services/reminders.js";
import { startDashboard } from "./support/dashboard.mjs";
import { newProject } from "./support/history.mjs";

const ME = "123456789012345678";
const HOUR = 3_600_000;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "taskbot-friction-"));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test("a process whose code was updated leaves messages to a new one and says so", async (t) => {
  const file = path.join(dir, "package.json"), env = { TASKBOT_PACKAGE_FILE: file };
  const write = (version) => fs.writeFileSync(file, JSON.stringify({ version }));
  write("1.0.0");
  const x = makeRepo(t), old = await x.server(env);
  assert.doesNotMatch((await old.start()).text, /update ho chuka/);
  fs.writeFileSync(file, "{half");
  assert.match((await old.call("update_task", { note: "a" })).text, /Discord: done/, "a half-written file changes nothing");
  write("1.1.0");
  const r = await old.call("update_task", { note: "b" });
  assert.match(r.text, /purana[\s\S]*1\.0\.0 → 1\.1\.0[\s\S]*Reload Window/);
  assert.equal(await x.queued(), 1);
  const [task] = await x.tasks();
  const due = (at) => NotificationJob.updateMany({ task: task._id, status: "pending" }, { next_attempt_at: at });
  await due(new Date(Date.now() + HOUR));
  await x.server({ ...env, TASKBOT_WORKER_SECONDS: "1" }); // started on 1.1.0
  write("1.2.0");
  await due(new Date(0));
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(await x.queued(), 1, "its worker stopped as well");
  await (await x.server({ ...env, TASKBOT_WORKER_SECONDS: "1" })).client.listTools();
  for (let i = 0; i < 50 && (await x.queued()); i++) await new Promise((r) => setTimeout(r, 200));
  assert.equal(x.db().discord.sent.length, 3);
});

test("require_task: no change on a branch without a task", async (t) => {
  const x = makeRepo(t), s = await x.server();
  const write = (more = {}) => hook(x.dir, "Write", { file_path: path.join(x.dir, "x.js"), ...more });
  git(x.dir, "switch", "-qc", "feat/own-idea");
  assert.equal(write().status, 0, "projects that did not ask for it are left alone");
  x.configure({ base_branch: "main", require_task: true });
  const r = write();
  assert.ok(r.blocked);
  assert.match(r.message, /start_task[\s\S]*reload/);
  assert.ok(hook(x.dir, "Bash", { command: "git commit -m x" }).blocked);
  assert.ok(hook(x.dir, "Bash", { command: "echo hi > a.txt" }).blocked);
  for (const command of ["git status", "npm test", "git switch main"]) assert.equal(hook(x.dir, "Bash", { command }).status, 0, command);
  assert.equal(hook(x.dir, "Write", { file_path: path.join(x.box, "outside.txt") }).status, 0);

  git(x.dir, "switch", "-q", "main");
  await s.start();
  assert.equal(write().status, 0, "the branch of a task");
  assert.equal(git(x.dir, "status", "--porcelain"), "");

  // remembered: the database is not asked again for a while, and not needed when it is down
  const note = path.join(x.dir, ".git", "task-bot", encodeURIComponent("feat/1-add-login"));
  const uri = process.env.MONGO_URI;
  const down = (fn) => { process.env.MONGO_URI = "mongodb://127.0.0.1:9/x?serverSelectionTimeoutMS=200"; try { return fn(); } finally { process.env.MONGO_URI = uri; } };
  assert.equal(down(write).status, 0);
  const old = new Date(Date.now() - HOUR);
  fs.utimesSync(note, old, old);
  assert.equal(down(write).status, 0, "known from before");
  await Task.updateOne({ _id: (await x.tasks())[0]._id }, { status: "completed", active: false });
  assert.ok(write().blocked, "a finished task is no permission for new work");
  fs.rmSync(note);
  assert.match(down(write).message, /MongoDB/);

  git(x.dir, "switch", "-q", "--detach");
  assert.equal(write().status, 0, "a rebase is under way");
});

test("setup_project asks for tasks, unless the user switched it off", async (t) => {
  const x = makeRepo(t), s = await x.server();
  const saved = () => JSON.parse(fs.readFileSync(path.join(x.dir, ".taskbot.json"), "utf8")).require_task;
  await s.call("setup_project");
  assert.equal(saved(), true);
  x.configure({ base_branch: "main", require_task: false });
  await s.call("setup_project");
  assert.equal(saved(), false);
});

test("the user is mentioned only when needed; the rest is silent", async (t) => {
  const x = makeRepo(t, { env: { DISCORD_MENTION_USER: ME } }), s = await x.server();
  x.configure({ test_command: "exit 1" });
  await s.start();
  await s.call("update_task", { note: "fine @everyone" });
  await s.call("update_task", { note: "stuck", status: "blocked" });
  await s.call("update_task", { note: "on", status: "in_progress" });
  x.commit();
  await s.call("finish_task", { summary: "s" });
  x.configure({ test_command: "exit 0" });
  await s.call("finish_task", { summary: "s" });
  const { sent } = x.db().discord;
  const called = sent.map((m) => m.content?.includes(`<@${ME}>`) ?? false);
  assert.deepEqual(called, [false, false, true, false, true, true]);
  for (const [i, m] of sent.entries()) {
    assert.deepEqual(m.allowed_mentions, called[i] ? { parse: [], users: [ME] } : { parse: [] });
    assert.equal(m.flags, called[i] ? undefined : 4096);
  }
  const y = makeRepo(t, { env: { DISCORD_MENTION_USER: "ahmad" } }), z = await y.server();
  await z.start();
  assert.deepEqual([y.db().discord.sent[0].flags, y.db().discord.sent[0].content], [undefined, "New development task"], "no valid ID: as before");
});

const NOON = new Date("2026-05-10T12:00:00Z");
const quietTask = async (project, hours, more = {}) => {
  const at = new Date(NOON - hours * HOUR), number = more.number ?? 1;
  const doc = { project: project._id, number, issue: number, title: `t${number}`, title_key: `t${number}`, kind: "feat", priority: "low", agent: "a", branch: `feat/${number}`, status: "in_progress", active: true, version: 3, created_at: at, updated_at: at, started_at: at, ...more };
  return (await Task.collection.insertOne(doc)).insertedId;
};

// switched off by the harness; servers started before this line keep that
const switchOn = () => { for (const name of ["TASKBOT_POLL_SECONDS", "TASKBOT_REMIND_HOURS", "TASKBOT_SUMMARY_HOUR"]) delete process.env[name]; };

test("reminders: once when a task goes quiet, then daily, three times at most, by day", async () => {
  switchOn();
  await db();
  process.env.REPORT_TIMEZONE = "UTC";
  edit((d) => { d.issues = [1, 2, 3, 4].map((number) => ({ number, state: "OPEN" })); });
  const project = await newProject("quiet");
  const id = await quietTask(project, 13, { checklist: ["a"], checklist_done: ["a"] });
  const fresh = await quietTask(project, 5, { number: 2 });
  const merged = await quietTask(project, 40, { number: 3, status: "review", pr_url: "https://github.com/x/quiet/pull/9" });
  await quietTask(project, 99, { number: 4, status: "completed", active: false });
  edit((d) => { d.prs = [{ url: "https://github.com/x/quiet/pull/9", state: "MERGED", mergedAt: "2026-05-09T00:00:00Z" }]; d.issues[2].state = "CLOSED"; });
  const jobs = (task) => NotificationJob.find({ task, "payload.embed.title": /⏰/ }).sort({ seq: 1 }).lean();

  await queueReminders(new Date("2026-05-10T23:00:00Z"));
  assert.equal((await jobs(id)).length, 0, "nobody is woken up");
  await Promise.all([queueReminders(NOON), queueReminders(NOON)]);
  assert.equal((await jobs(id)).length, 1);
  assert.match((await jobs(id))[0].payload.embed.title, /Task #1 — 13h/);
  assert.match((await jobs(id))[0].payload.embed.description, /finish_task/);
  assert.equal((await jobs(fresh)).length, 0);
  assert.equal((await jobs(merged)).length, 0);
  assert.equal((await Task.findById(merged)).status, "completed", "merged on GitHub: announced as that instead");

  await deliverDue(); // sending must not look like progress
  assert.ok(read().discord.sent.some((m) => /⏰/.test(m.embeds?.[0].title)));
  for (const hours of [1, 24, 48, 72, 96]) await queueReminders(new Date(+NOON + hours * HOUR));
  assert.equal((await jobs(id)).length, 3);

  await Task.collection.updateOne({ _id: id }, { $set: { updated_at: new Date(+NOON + 100 * HOUR) } });
  await queueReminders(new Date(+NOON + 120 * HOUR));
  assert.equal((await jobs(id)).length, 4, "after new work it counts from the start");

  process.env.TASKBOT_REMIND_HOURS = "0";
  await queueReminders(new Date(+NOON + 1000 * HOUR + 0));
  assert.equal((await jobs(id)).length, 4);
  delete process.env.TASKBOT_REMIND_HOURS;
});

test("reminders: GitHub out of reach means no reminder yet", async () => {
  const project = await newProject("offline");
  const id = await quietTask(project, 20);
  edit((d) => { d.fail = { "issue view": "no network" }; });
  await queueReminders(NOON);
  assert.equal(await NotificationJob.countDocuments({ task: id }), 0);
  edit((d) => { d.fail = {}; });
  await queueReminders(NOON);
  assert.equal(await NotificationJob.countDocuments({ task: id }), 1);
});

test("reminders: a PR opened and merged without the bot completes the task", async () => {
  const project = await newProject("by-hand");
  edit((d) => {
    d.issues = [7, 8].map((number) => ({ number, state: "CLOSED", closedAt: "2026-05-10T01:00:00Z" }));
    d.prs = [{ url: "https://github.com/x/by-hand/pull/8", head: "feat/7", state: "MERGED", mergedAt: "2026-05-10T01:00:00Z" }];
  });
  const id = await quietTask(project, 20, { number: 7 }), closed = await quietTask(project, 20, { number: 8 });
  await queueReminders(NOON);
  const task = await Task.findById(id).lean();
  assert.deepEqual([task.status, task.pr_url], ["completed", "https://github.com/x/by-hand/pull/8"]);
  assert.equal((await Task.findById(closed)).status, "cancelled", "closed without any PR");
});

test("the reminder names the next step", () => {
  const step = (t) => nextStep({ status: "in_progress", ...t });
  assert.match(step({ checklist: ["a", "b"], checklist_done: ["a"] }), /1 step baqi/);
  assert.match(step({ status: "review" }), /merge/);
  assert.match(step({ status: "review", review: "changes_requested" }), /changes/);
  assert.match(step({ status: "blocked" }), /ruka/);
  assert.match(step({ status: "testing_failed" }), /fail/);
  assert.match(step({ pr_url: "x" }), /draft/);
  assert.ok(!isDue({ updated_at: NOON }, new Date(+NOON + HOUR), 2 * HOUR));
});

test("dashboard: an owner sets and removes the mention", async (t) => {
  const file = path.join(dir, ".env"), before = process.env.TASKBOT_ENV_FILE;
  process.env.TASKBOT_ENV_FILE = file;
  t.after(() => { process.env.TASKBOT_ENV_FILE = before; });
  const d = await startDashboard(t, { routes }), b = await d.signedIn("owner");
  const put = async (user, who = b) => { const r = await who.send("PATCH", "/api/discord-mention", { user }); return [r.status, r.json.error?.code]; };
  assert.deepEqual(await put("ahmad"), [400, "MENTION_INVALID"]);
  assert.deepEqual(await put(` ${ME} `), [200, undefined]);
  assert.deepEqual((await b.get("/api/discord-mention")).json, { user: ME });
  assert.deepEqual(await put(null), [200, undefined]);
  assert.deepEqual((await b.get("/api/discord-mention")).json, { user: null });
  assert.deepEqual(await put(ME, await d.signedIn("member")), [403, "FORBIDDEN"]);
});
