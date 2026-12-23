import assert from "node:assert/strict";
import { before, test } from "node:test";
import { db } from "./support/harness.mjs";
import { addTask, newProject } from "./support/history.mjs";
import { listTasks, SORTS } from "../src/dashboard/data/tasks.js";
import { routes } from "../src/dashboard/routes/tasks.js";
import { Task } from "../src/models/index.js";

const at = (minute) => new Date(Date.UTC(2026, 0, 5, 10, minute)).toISOString();
const run = (to, minute) => [[at(0), { to: "planning" }], [at(minute), { to }]];
const titles = (list) => list.items.map((t) => t.title);

let mine, other;
before(async () => {
  await db();
  mine = await newProject("mine");
  other = await newProject("other");
  await addTask(mine, "Add login", run("in_progress", 10), { priority: "high", kind: "feat" });
  await addTask(mine, "Fix (login) [bug]", run("review", 20), { priority: "low", kind: "fix", issue: 777, pr_url: "https://github.com/x/demo/pull/9", tests_verified: true });
  await addTask(mine, "Old work", run("cancelled", 30), { kind: "docs" });
  await addTask(other, "Hidden login", run("in_progress", 40));
});

const list = (params, projects = [mine._id]) => listTasks({ projects }, params);

test("the list has active tasks first, then the newest change", async () => {
  const r = await list();
  assert.deepEqual(titles(r), ["Fix (login) [bug]", "Add login", "Old work"]);
  assert.deepEqual([r.total, r.page, r.pageSize, r.truncated], [3, 1, 20, false]);
  const [task] = r.items;
  assert.deepEqual([task.status, task.kind, task.priority, task.issue, task.testsVerified, task.review, task.ci], ["review", "fix", "low", 777, true, null, null]);
  assert.deepEqual(task.project, { id: String(mine._id), name: "mine" });
  assert.equal(task.updatedAt, at(20));
});

test("filters, search and order", async () => {
  assert.deepEqual(titles(await list({ status: "active" })), ["Fix (login) [bug]", "Add login"]);
  assert.deepEqual(titles(await list({ status: "closed" })), ["Old work"]);
  const all = await list({ pageSize: 100 });
  const groups = { needs_you: ["review", "blocked", "testing_failed"], working: ["planning", "in_progress", "testing"], done: ["merged", "completed"] };
  for (const [status, members] of Object.entries(groups))
    assert.deepEqual(titles(await list({ status, pageSize: 100 })), titles({ items: all.items.filter((t) => members.includes(t.status)) }), status);
  assert.deepEqual(titles(await list({ status: "in_progress" })), ["Add login"]);
  assert.deepEqual(titles(await list({ kind: "fix", priority: "low" })), ["Fix (login) [bug]"]);
  assert.deepEqual(titles(await list({ q: "LOGIN", sort: "oldest" })), ["Add login", "Fix (login) [bug]"]);
  assert.deepEqual(titles(await list({ q: "(login) [" })), ["Fix (login) [bug]"], "the text is not a pattern");
  assert.deepEqual(titles(await list({ q: "#777" })), ["Fix (login) [bug]"]);
  assert.deepEqual((await list({ q: "nothing" })).items, []);
});

test("pages", async () => {
  const first = await list({ pageSize: 2, sort: "newest" });
  const second = await list({ pageSize: 2, page: 2, sort: "newest" });
  assert.deepEqual([...titles(first), ...titles(second)], ["Old work", "Fix (login) [bug]", "Add login"]);
  assert.equal(second.total, 3);
  assert.deepEqual((await list({ page: 50 })).items, []);
});

test("tasks of other projects stay hidden", async () => {
  assert.deepEqual((await list({ project: String(other._id) })).items, []);
  assert.deepEqual((await list({ q: "Hidden" })).items, []);
  assert.deepEqual(await list({}, []), { items: [], total: 0, page: 1, pageSize: 20, truncated: false });
  assert.equal((await list({}, [mine._id, other._id])).total, 4);
  await assert.rejects(listTasks({}, {}), { code: "PROJECTS_REQUIRED" });
});

test("wrong parameters are refused", async () => {
  for (const p of [{ page: 0 }, { page: "1" }, { pageSize: 101 }, { status: "nope" }, { sort: "title" }, { q: { $gt: "" } }, { project: "x" }, { extra: 1 }])
    await assert.rejects(list(p), { code: "INVALID_PARAMS" }, JSON.stringify(p));
});

test("no paths, secrets or unlisted fields leave the server; newer fields may be there", async () => {
  const project = await newProject("private");
  const token = `ghp_${"a".repeat(36)}`;
  const task = await addTask(project, `Copy C:\\Users\\someone\\app with ${token}`, run("in_progress", 5), {
    worktree: "C:/Users/someone/app", description: "private text", branch: "feat/1-x", issue_url: `https://me:${token}@github.com/x/y/issues/1`,
  });
  await Task.collection.updateOne({ _id: task._id }, { $set: { review: "approved", ci: { state: "failed", sha: "abc" } } });
  const r = await list({}, [project._id]);
  const json = JSON.stringify(r);
  for (const secret of ["someone", token, "private text", "worktree"]) assert.ok(!json.includes(secret), secret);
  assert.deepEqual([r.items[0].issueUrl, r.items[0].review, r.items[0].ci], [null, "approved", "failed"]);
});

test("every order comes from an index, not from a sort in memory", async () => {
  for (const [name, sort] of Object.entries(SORTS)) {
    const { queryPlanner } = await Task.find({ project: { $in: [mine._id, other._id] } }).sort(sort).explain("queryPlanner");
    const plan = JSON.stringify(queryPlanner.winningPlan);
    assert.match(plan, /IXSCAN/, name);
    assert.doesNotMatch(plan, /"stage":"SORT"/, name);
  }
});

test("the route needs a signed-in user and passes only the allowed projects", async () => {
  const [route] = routes;
  assert.deepEqual([route.method, route.path, route.role], ["GET", "/api/tasks", "viewer"]);
  assert.equal((await route.handler({ projects: [other._id] }, {})).total, 1);
});
