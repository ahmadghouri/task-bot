import assert from "node:assert/strict";
import { before, test } from "node:test";
import { listIssues, listPullRequests } from "../src/dashboard/data/pulls.js";
import { routes } from "../src/dashboard/routes/pulls.js";
import { Task } from "../src/models/index.js";
import { createTask, transition } from "../src/services/tasks.js";
import { db } from "./support/harness.mjs";
import { addTask, newProject } from "./support/history.mjs";

before(db);

const pr = (n) => `https://github.com/x/demo/pull/${n}`;
const add = (p, title, to, extra, at = "2026-03-10T05:00:00Z") => addTask(p, title, [[at, { to }]], extra);
const seen = (...p) => ({ projects: p.map((x) => x._id) });
const titles = (r) => r.items.map((i) => i.title);

test("pull requests: fields, and a state that says where it comes from", async () => {
  const p = await newProject();
  const open = await add(p, "Open", "review", { pr_url: pr(1), pr_draft: false, issue: 11, issue_url: "https://github.com/x/demo/issues/11", base: "main" }, "2026-03-15T05:00:00Z");
  await add(p, "Merged", "merged", { pr_url: pr(2) }, "2026-03-14T05:00:00Z");
  await add(p, "Closed", "cancelled", { pr_url: pr(3) }, "2026-03-13T05:00:00Z");
  await add(p, "Draft", "in_progress", { pr_url: pr(4), pr_draft: true, pr_state: "OPEN", review: "approved", ci: { state: "failed", sha: "abc1234" } }, "2026-03-12T05:00:00Z");
  await add(p, "Odd", "in_progress", { pr_url: pr(5), pr_state: "LOCKED", review: 7, ci: "x" }, "2026-03-11T05:00:00Z");
  await add(p, "No PR", "in_progress");
  const r = await listPullRequests(seen(p), {});
  assert.deepEqual(r.items.map((i) => [i.title, i.number, i.state, i.state_from]), [
    ["Open", 1, "open", "task_status"], ["Merged", 2, "merged", "task_status"], ["Closed", 3, "closed", "task_status"], ["Draft", 4, "open", "github"], ["Odd", 5, "unknown", null],
  ]);
  assert.deepEqual(r.items[0], {
    number: 1, url: pr(1), state: "open", state_from: "task_status", draft: false, review: null, ci: null, branch: open.branch, base: "main",
    issue: { number: 11, url: "https://github.com/x/demo/issues/11", state: "open", state_from: "task_status" },
    title: "Open", project: { id: String(p._id), name: "demo" }, task: { id: String(open._id), number: open.number, status: "review", agent: "Codex" },
    recorded_at: "2026-03-15T05:00:00.000Z",
  });
  assert.deepEqual([r.items[3].review, r.items[3].ci, r.items[4].review, r.items[4].ci], ["approved", { state: "failed", commit: "abc1234" }, null, null]);
  assert.deepEqual([r.total, r.live, r.last_recorded_at, r.truncated], [5, false, "2026-03-15T05:00:00.000Z", false]);
  assert.deepEqual(JSON.parse(JSON.stringify(r)), r, "plain JSON");

  for (const state of ["open", "closed", "merged", "unknown"])
    assert.deepEqual(titles(await listPullRequests(seen(p), { state })), r.items.filter((i) => i.state === state).map((i) => i.title), state);
  assert.deepEqual(titles(await listPullRequests(seen(p), { draft: "true" })), ["Draft"]);
  assert.equal((await listPullRequests(seen(p), { draft: "false" })).total, 4);
  assert.deepEqual(titles(await listPullRequests(seen(p), { number: "2" })), ["Merged"]);
});

test("issues: closed only when the record says so", async () => {
  const p = await newProject();
  await add(p, "Running", "in_progress");
  await add(p, "Merged", "merged", { pr_url: pr(1) });
  await add(p, "Done", "completed", { pr_url: pr(2) });
  await add(p, "Dropped", "cancelled");
  await add(p, "Seen closed", "cancelled", { issue_state: "CLOSED" });
  await add(p, "Seen open", "completed", { issue_state: "OPEN" });
  await add(p, "Not created yet", "planning", { issue: undefined });
  const r = await listIssues(seen(p), {});
  assert.deepEqual(Object.fromEntries(r.items.map((i) => [i.title, i.state])), {
    Running: "open", Merged: "unknown", Done: "closed", Dropped: "unknown", "Seen closed": "closed", "Seen open": "open",
  });
  for (const state of ["open", "closed", "unknown"])
    assert.deepEqual(titles(await listIssues(seen(p), { state })), r.items.filter((i) => i.state === state).map((i) => i.title), state);
  assert.equal(r.items.find((i) => i.title === "Merged").pull_request.state, "merged");
  assert.equal(r.items.find((i) => i.title === "Running").pull_request, null);
});

test("recorded_at follows the history, not a lock on the task", async () => {
  const p = await newProject();
  let t = await createTask(p, { title: "Live", kind: "feat", status: "in_progress", issue: 5 });
  t = await transition(t, "review", { set: { pr_url: pr(9), pr_draft: false }, note: `PR ${pr(9)}` });
  await Task.updateOne({ _id: t._id }, { $set: { updated_at: new Date("2099-01-01") } }, { timestamps: false });
  const [i] = (await listPullRequests(seen(p), {})).items;
  assert.ok(Math.abs(new Date(i.recorded_at) - Date.now()) < 60_000);
});

test("pages do not overlap, also when tasks were created at the same moment", async () => {
  const p = await newProject();
  for (let i = 0; i < 5; i++) await add(p, `T${i}`, "in_progress");
  const pages = await Promise.all([1, 2, 3, 4].map((page) => listIssues(seen(p), { page, pageSize: 2 })));
  assert.deepEqual(pages.map((r) => r.items.length), [2, 2, 1, 0]);
  assert.equal(new Set(pages.flatMap(titles)).size, 5);
  assert.deepEqual([pages[0].total, pages[0].page, pages[0].pageSize], [5, 1, 2]);
  assert.equal((await listIssues(seen(p))).pageSize, 20);
  assert.deepEqual((await listIssues(seen(p), { page: 10 ** 9 })).items, []);
});

test("another project stays hidden, and missing projects never mean all", async () => {
  const [a, b] = [await newProject("a"), await newProject("b")];
  await add(a, "Mine", "review", { pr_url: pr(1) });
  await add(b, "Theirs", "review", { pr_url: pr(1) });
  for (const list of [listIssues, listPullRequests]) {
    assert.deepEqual(titles(await list(seen(a), {})), ["Mine"]);
    assert.deepEqual(titles(await list(seen(a, b), { project: String(b._id) })), ["Theirs"]);
    const hidden = await list(seen(a), { project: String(b._id) });
    assert.deepEqual(hidden, await list(seen(a), { project: "f".repeat(24) }), "same as an unknown project");
    const none = await list({ projects: [] }, {});
    assert.deepEqual([none.items, none.total, none.last_recorded_at], [[], 0, null]);
    for (const ctx of [undefined, {}, { projects: null }, { projects: [{}] }, { projects: [undefined] }]) await assert.rejects(list(ctx, {}), { code: "PROJECTS_REQUIRED" });
  }
});

test("bad params are refused and search text is only text", async () => {
  const p = await newProject();
  await add(p, "Fix a+b (now)", "in_progress");
  for (const params of [{ page: 0 }, { page: 1.5 }, { pageSize: 101 }, { state: "x" }, { state: { $ne: 1 } }, { q: { $ne: "" } }, { project: { $ne: null } }, { project: "x" }, { extra: 1 }, { number: "1|2" }])
    for (const list of [listIssues, listPullRequests]) await assert.rejects(list(seen(p), params), { code: "PARAMS_INVALID" }, JSON.stringify(params));
  assert.equal((await listIssues(seen(p), { q: "A+B (" })).total, 1);
  assert.equal((await listIssues(seen(p), { q: ".*" })).total, 0);
});

test("secrets, local folders and odd links do not get out", async () => {
  const p = await newProject();
  const token = "ghp_" + "a".repeat(30);
  await add(p, `Use ${token} in C:\\Users\\someone\\demo`, "review", { worktree: "C:/Users/someone/demo", pr_url: `https://u:${token}@github.com/x/demo/pull/3`, issue_url: "javascript:alert(1)" });
  const all = JSON.stringify([await listIssues(seen(p), {}), await listPullRequests(seen(p), {})]);
  assert.doesNotMatch(all, /ghp_|someone|javascript|worktree/);
  const [i] = (await listPullRequests(seen(p), {})).items;
  assert.deepEqual([i.number, i.url, i.issue.url], [null, null, null]);
});

test("the project index is used", async () => {
  const p = await newProject();
  const plan = JSON.stringify(await Task.find({ project: { $in: [p._id] }, issue: { $type: "number" } }).sort({ created_at: -1, _id: -1 }).limit(20).explain("queryPlanner"));
  assert.match(plan, /IXSCAN/);
  assert.doesNotMatch(plan.split("rejectedPlans")[0], /COLLSCAN/);
});

test("routes hand typed params to the data functions", async () => {
  const p = await newProject();
  await add(p, "One", "review", { pr_url: pr(6), pr_draft: false, issue: 41 });
  const call = (path, params, ctx = seen(p)) => routes.find((r) => r.path === path).handler({ ...ctx, actor: "a@example.com" }, params);
  assert.ok(routes.every((r) => r.method === "GET" && r.role === "viewer"));
  assert.deepEqual(titles(await call("/api/issues", { page: 1, pageSize: 5, number: 41 })), ["One"]);
  assert.deepEqual(titles(await call("/api/pull-requests", { number: 6, draft: "false", state: "open" })), ["One"]);
  assert.equal((await call("/api/issues", {}, { projects: [] })).total, 0);
  await assert.rejects(call("/api/pull-requests", { extra: "1" }), { code: "PARAMS_INVALID" });
});
