import assert from "node:assert/strict";
import fs from "node:fs";
import { before, describe, test } from "node:test";
import { readySubtasks, waitsFor } from "../src/domain/ready.js";
import { AgentSession, Project, Task, TaskEvent } from "../src/models/index.js";
import { claimTask, releaseAll, releaseTask, renewClaims } from "../src/services/claims.js";
import { projectKey } from "../src/services/projects.js";
import { createTask, record, transition } from "../src/services/tasks.js";
import { sleep } from "../src/util.js";
import { db, git, makeRepo } from "./support/harness.mjs";
import { allTasks, commitIn, slash, wtDir } from "./support/tasks.mjs";

let n = 0;
const newProject = () => Project.create({ key: `claims/${++n}`, name: "demo" });
const add = (p, i, over = {}) => createTask(p, { title: "Task " + i, kind: "feat", status: "in_progress", branch: `feat/${i}-t`, base: "main", issue: i, started_at: new Date(), ...over });
const work = async (t) => (await Task.findById(t._id).lean()).leases?.work;
const expire = (t) => Task.updateOne({ _id: t._id }, { $set: { "leases.work.until": new Date(0) } });
const outcome = async (promises) => (await Promise.allSettled(promises)).map((r) => r.reason?.code || (r.reason ? String(r.reason.stack) : "ok")).sort();

// A repo whose project has a parent task and `count` subtasks with real branches. over(i, made) adds fields.
async function family(t, count, over = () => ({}), repo = {}) {
  const x = makeRepo(t, repo);
  await db();
  const p = await Project.create({ key: projectKey(git(x.dir, "remote", "get-url", "origin")), name: "demo" });
  const parent = await add(p, 1, { title: "Parent" });
  const subs = [];
  for (let i = 2; i < count + 2; i++) {
    git(x.dir, "branch", "--no-track", `feat/${i}-t`, "main");
    subs.push(await add(p, i, { parent: parent._id, ...over(i, subs) }));
  }
  return { x, p, parent, subs };
}
const taken = (r) => Number(r.text.match(/TB-(\d+)/)?.[1]);

before(db);

describe("claims", { concurrency: 2 }, () => {
test("ready: only merged or completed dependencies count; cycles, missing ones and open children never do", () => {
  const T = (id, status = "in_progress", more = {}) => ({ _id: id, number: id, status, active: !["merged", "completed", "cancelled"].includes(status), parent: 99, ...more });
  const ready = (...tasks) => readySubtasks(tasks).map((t) => t.number);
  for (const [status, ok] of [["review", false], ["in_progress", false], ["cancelled", false], ["merged", true], ["completed", true]])
    assert.equal(ready(T(1, status), T(2, "in_progress", { depends_on: [1] })).includes(2), ok, status);
  assert.deepEqual(ready(T(1, "in_progress", { depends_on: [2] }), T(2, "in_progress", { depends_on: [1] }), T(3, "in_progress", { depends_on: [3] })), []);
  assert.deepEqual(waitsFor(T(1, "in_progress", { depends_on: [7] }), []), [{ missing: true }]);
  assert.deepEqual(ready(T(1), T(2, "in_progress", { parent: 1 })), [2], "a subtask waits for its own subtasks");
  assert.deepEqual(ready(T(1, "planning"), T(2, "blocked"), T(3, "review"), T(4, "in_progress", { parent: undefined }), T(5, "in_progress", { pr_url: "u" })), []);
  assert.deepEqual(ready(T(1, "in_progress", { priority: "low" }), T(3, "in_progress", { priority: "medium" }), T(2, "in_progress", { priority: "medium" }), T(4, "in_progress", { priority: "high" })), [4, 2, 3, 1]);
});
test("one owner per task; it can claim again, others wait until it is released", async () => {
  const task = await add(await newProject(), 1);
  assert.deepEqual(await outcome(Array.from({ length: 8 }, (_, i) => claimTask(task._id, "o" + i, { limit: 99 }))), [...Array(7).fill("CLAIMED"), "ok"]);
  const { owner } = await work(task);
  const again = await claimTask(task._id, owner);
  assert.deepEqual([again.version, String(again.updated_at)], [task.version, String(task.updated_at)], "a claim is not a change of the task");
  assert.equal(await releaseTask(task._id, "someone"), false);
  assert.equal(await releaseTask(task._id, owner), true);
  await claimTask(task._id, "next");
  assert.equal((await work(task)).owner, "next");
});
test("the limit holds when agents claim different tasks at once, and never stops one agent alone", async () => {
  const p = await newProject();
  const tasks = [];
  for (let i = 1; i <= 8; i++) tasks.push(await add(p, i));
  assert.deepEqual(await outcome(tasks.map((t, i) => claimTask(t._id, "o" + i))), [...Array(5).fill("AGENT_LIMIT"), "ok", "ok", "ok"]);
  const free = await Task.findOne({ project: p._id, "leases.work": { $exists: false } }).lean();
  await expire((await Task.findOne({ project: p._id, "leases.work": { $exists: true } }).lean()));
  await claimTask(free._id, "late"); // an expired claim does not count
  const q = await newProject();
  for (let i = 1; i <= 5; i++) await claimTask((await add(q, i))._id, "alone");
});
test("an expired claim is free: one of several wins, the old owner cannot renew it back", async () => {
  const task = await add(await newProject(), 1);
  await claimTask(task._id, "old");
  await expire(task);
  assert.equal(await renewClaims("old"), 1, "after sleep, nobody took it");
  assert.ok((await work(task)).until > new Date());
  await expire(task);
  assert.deepEqual(await outcome(["a", "b", "c", "d"].map((o) => claimTask(task._id, o))), ["CLAIMED", "CLAIMED", "CLAIMED", "ok"]);
  assert.equal(await renewClaims("old"), 0);
  assert.equal(await releaseTask(task._id, "old"), false);
  assert.equal(await TaskEvent.countDocuments({ task: task._id, type: "takeover" }), 0, "expiry is not a takeover");
});
test("takeover: only when asked, in history with both names, never during finish_task", async () => {
  const task = await add(await newProject(), 1);
  await AgentSession.create({ _id: "s-old", client: "claude-code", last_seen_at: new Date(Date.now() - 5 * 60_000) });
  await claimTask(task._id, "s-old");
  await assert.rejects(claimTask(task._id, "s-new"), (e) => e.code === "CLAIMED" && /claude-code[\s\S]*5m pehle[\s\S]*abhi khula[\s\S]*10m ke andar[\s\S]*takeover: true/.test(e.message));
  await Task.updateOne({ _id: task._id }, { $set: { "leases.work.until": new Date(Date.now() + 100_000) } });
  await assert.rejects(claimTask(task._id, "s-new"), (e) => /koi signal nahi[\s\S]*2m mein khud khatam/.test(e.message));
  await Task.updateOne({ _id: task._id }, { $set: { "leases.finish": { owner: "f", until: new Date(Date.now() + 60_000) } } });
  await assert.rejects(claimTask(task._id, "s-new", { takeover: true }), { code: "LOCKED" });
  await Task.updateOne({ _id: task._id }, { $unset: { "leases.finish": 1 } });
  await claimTask(task._id, "s-new", { takeover: true, client: "codex" });
  await claimTask(task._id, "s-new", { takeover: true, client: "codex" }); // already ours
  const events = await TaskEvent.find({ task: task._id, type: "takeover" }).lean();
  assert.equal(events.length, 1);
  assert.match(events[0].note, /claude-code → codex/);
  assert.equal(events[0].seq, (await Task.findById(task._id)).version);
  await record(await Task.findById(task._id).lean(), { note: "history goes on" });
  await assert.rejects(claimTask(task._id, "s-old"), { code: "CLAIMED" });
});
test("closed tasks cannot be claimed and do not count; after shutdown began nothing is claimed", async () => {
  const p = await newProject(), [a, b, c] = [await add(p, 1), await add(p, 2), await add(p, 3)];
  await claimTask(a._id, "c1");
  await transition(a, "cancelled");
  assert.equal(await renewClaims("c1"), 0);
  await assert.rejects(claimTask(a._id, "c1"), { code: "TASK_NOT_OPEN" });
  await claimTask(b._id, "c2", { limit: 1 });
  await releaseAll("c2");
  assert.equal(await work(b), undefined);
  await assert.rejects(claimTask(c._id, "c2"), { code: "SHUTTING_DOWN" });
});

test("four servers ask for the next subtask at once: four different tasks and folders, main tree untouched", async (t) => {
  const { x, subs } = await family(t, 4);
  x.configure({ max_agents: 4 });
  fs.writeFileSync(`${x.dir}/a.txt`, "half done");
  const servers = await Promise.all([1, 2, 3, 4].map(() => x.server()));
  const r = await Promise.all(servers.map((s) => s.call("claim_task")));
  for (const y of r) assert.ok(!y.isError, y.text);
  assert.deepEqual(r.map(taken).sort(), subs.map((s) => s.number));
  const tasks = (await allTasks(x)).filter((k) => k.parent);
  assert.deepEqual(tasks.map((k) => k.worktree), subs.map((s) => slash(wtDir(x, `${s.issue}-t`))));
  for (const k of tasks) assert.equal(git(k.worktree, "branch", "--show-current"), k.branch);
  assert.equal(new Set(tasks.map((k) => k.leases.work.owner)).size, 4);
  assert.deepEqual([git(x.dir, "branch", "--show-current"), git(x.dir, "status", "--porcelain")], ["main", "M a.txt"]);
  const none = await servers[0].call("claim_task");
  assert.equal(none.code, "NOTHING_READY");
  assert.deepEqual([none.text.match(/isi session ke paas/g).length, none.text.match(/doosre agent ke paas/g).length], [1, 3]);
});
test("servers race for one given task: one wins; the default limit stops the fourth agent", async (t) => {
  const { x, subs } = await family(t, 4);
  const servers = await Promise.all([1, 2, 3, 4].map(() => x.server()));
  const race = await Promise.all(servers.slice(0, 3).map((s) => s.call("claim_task", { task: 2 })));
  assert.deepEqual(race.map((r) => r.code).sort(), ["CLAIMED", "CLAIMED", undefined]);
  const losers = servers.slice(0, 3).filter((_, i) => race[i].isError);
  for (const s of losers) assert.ok(!(await s.call("claim_task")).isError);
  assert.equal((await servers[3].call("claim_task")).code, "AGENT_LIMIT");
  assert.equal((await servers[3].start("Something else", { worktree: true })).code, "AGENT_LIMIT");
  assert.equal(x.db().issues.length, 0, "refused before an issue is made");
  const winner = servers[race.findIndex((r) => !r.isError)];
  assert.match((await winner.call("release_task", { task: 2 })).text, /chhor diya/);
  assert.equal((await winner.call("release_task", { task: 3 })).code, "CLAIMED");
  const r = await servers[3].call("claim_task");
  assert.equal(taken(r), subs[0].number, r.text);
});
test("a dependency opens the next subtask only once it is merged, and the stale branch is reported", async (t) => {
  const { x, p, subs } = await family(t, 2, (i, made) => (i === 3 ? { depends_on: [made[0]._id], priority: "high" } : {}));
  const s = await x.server();
  assert.equal(taken(await s.call("claim_task", { parent: 1 })), 2, "the high priority one still waits");
  const waiting = await s.call("claim_task");
  assert.equal(waiting.code, "NOTHING_READY");
  assert.match(waiting.text, /TB-3 .*intezar: TB-2 \[in_progress\]/);
  assert.equal((await s.call("claim_task", { task: 3 })).code, "NOT_READY");
  await transition(await transition(subs[0], "review"), "merged");
  commitIn(x.dir, "dep.txt");
  git(x.dir, "push", "-q", "origin", "main");
  const r = await s.call("claim_task");
  assert.equal(taken(r), 3, r.text);
  assert.match(r.text, /1 commit peeche[\s\S]*git merge origin\/main/);
  assert.equal((await s.call("claim_task", { takeover: true })).code, "INPUT_INVALID");
  assert.equal((await s.call("claim_task", { task: 77 })).code, "NO_TASK");
  assert.equal((await s.call("claim_task", { parent: 3 })).code, "NOTHING_READY");
  await createTask(p, { title: "Elsewhere", kind: "feat", status: "in_progress", branch: "feat/9-gone", base: "main", issue: 9 });
  assert.equal((await s.call("claim_task", { task: 4 })).code, "BRANCH_NOT_FOUND");
  assert.equal((await allTasks(x))[3].leases?.work, undefined, "a failed claim is given back");
});
test("create_subtask leaves the subtask free, also at the limit; another agent takes it with claim_task", async (t) => {
  const x = makeRepo(t);
  x.configure({ max_agents: 1 });
  const [a, b] = [await x.server(), await x.server()];
  assert.equal((await a.start("Parent work", { worktree: true })).code, undefined);
  const parent = await Task.findOne({ title: "Parent work", worktree: { $regex: slash(x.box) } }).lean();
  const made = await b.call("create_subtask", { parent: parent.number, title: "Child part", description: "part", checklist: ["one"] });
  assert.equal(made.isError, false, made.text);
  const child = await Task.findOne({ parent: parent._id }).lean();
  assert.equal(child.leases?.work, undefined);
  assert.equal((await b.call("claim_task")).code, "AGENT_LIMIT");
  x.configure({ max_agents: 2 });
  const got = await b.call("claim_task");
  assert.equal(taken(got), child.number, got.text);
  assert.notEqual((await work(child)).owner, (await work(parent)).owner);
});
test("Claude to Codex: blocked while open, takeover when asked, the old agent cannot finish", async (t) => {
  const x = makeRepo(t), [claude, codex] = await Promise.all([x.server(), x.server()]);
  x.configure({ test_command: "exit 0" });
  await claude.start("Add login", { worktree: true });
  const [task] = await allTasks(x), at = { project_dir: task.worktree };
  commitIn(task.worktree, "work.txt");
  const no = await codex.call("resume_task", { branch: task.branch });
  assert.equal(no.code, "CLAIMED");
  assert.match(no.text, /10m[\s\S]*takeover: true/);
  assert.equal((await codex.call("finish_task", { ...at, summary: "s" })).code, "CLAIMED");
  assert.equal(x.db().prs.length, 0);
  const yes = await codex.call("resume_task", { branch: task.branch, takeover: true });
  assert.match(yes.text, /doosre agent se le liya/);
  assert.equal(await TaskEvent.countDocuments({ task: task._id, type: "takeover" }), 1);
  assert.equal((await claude.call("finish_task", { ...at, summary: "s" })).code, "CLAIMED");
  assert.match((await codex.call("finish_task", { ...at, summary: "s" })).text, /review ke liye ready/);
  assert.equal((await allTasks(x))[0].leases.work, undefined, "free again once it is in review");
  assert.ok(!(await claude.call("resume_task", at)).isError);
});
test("a closed session frees its task at once; a killed one after expiry; a living one keeps it", async (t) => {
  const env = { TASKBOT_CLAIM_SECONDS: "10" };
  const x = makeRepo(t, { env }), a = await x.server();
  await a.start();
  const [task] = await x.tasks();
  await a.client.close();
  assert.equal(await work(task), undefined);

  const b = await x.server();
  assert.ok(!(await b.call("resume_task")).isError);
  const first = await work(task);
  await sleep(12_000); // longer than the claim lasts: only renewal keeps it
  const later = await work(task);
  assert.equal(later.owner, first.owner);
  assert.ok(later.until > new Date(), "renewed while the process lives");
  const c = await x.server();
  assert.equal((await c.call("resume_task")).code, "CLAIMED");

  process.kill(b.client.transport.pid, "SIGKILL");
  assert.equal((await c.call("resume_task")).code, "CLAIMED", "a crash cannot release");
  for (const end = Date.now() + 60_000; (await work(task)).until > new Date() && Date.now() < end; ) await sleep(500);
  const r = await c.call("resume_task");
  assert.ok(!r.isError, r.text);
  assert.equal(await TaskEvent.countDocuments({ task: task._id, type: "takeover" }), 0);
});
test("a failed start keeps nothing, so another agent can finish it; one agent may hold many tasks", async (t) => {
  const x = makeRepo(t), [a, b] = await Promise.all([x.server(), x.server()]);
  fs.mkdirSync(wtDir(x, "1-add-login"), { recursive: true });
  fs.writeFileSync(`${wtDir(x, "1-add-login")}/mine`, "keep");
  assert.equal((await a.start("Add login", { worktree: true })).code, "WORKTREE_FAILED");
  assert.equal((await allTasks(x))[0].leases.work, undefined);
  fs.rmSync(wtDir(x, "1-add-login"), { recursive: true });
  assert.ok(!(await b.start("Add login", { worktree: true })).isError);
  for (const title of ["Two", "Three", "Four", "Five"]) assert.ok(!(await a.start(title)).isError);
  const { _id, project } = (await allTasks(x))[0];
  await createTask({ _id: project }, { title: "Sub", kind: "feat", status: "planning", parent: _id });
  assert.match((await a.start("Sub", { worktree: true })).text, /abhi kisi agent ke paas nahi/);
  assert.equal((await allTasks(x)).find((k) => k.title === "Sub").leases.work, undefined, "a new subtask is free for claim_task");
  x.configure({ max_agents: 0 });
  assert.equal((await a.start("Six")).code, "CONFIG_INVALID");
});
});
