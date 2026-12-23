import assert from "node:assert/strict";
import { before, test } from "node:test";
import { taskDetail, taskHistory, taskMemory, taskTestRuns } from "../src/dashboard/data/task-detail.js";
import { routes } from "../src/dashboard/routes/task-detail.js";
import { NotificationJob, Operation, Task, TaskEvent, TaskMemory, TestRun } from "../src/models/index.js";
import { db } from "./support/harness.mjs";
import { addRun, addTask, newProject } from "./support/history.mjs";

before(db);

const ALL = { taskDetail, taskHistory, taskTestRuns, taskMemory };
const access = (...projects) => ({ projects: projects.map((p) => p._id) });
const at = (h, m = 0) => new Date(Date.UTC(2026, 2, 10, h, m));
const ids = (task) => ({ project: task.project, task: task._id });
const addJob = (task, seq, extra) => NotificationJob.collection.insertOne({ ...ids(task), seq, payload: { title: "PAYLOAD" }, attempts: 1, updated_at: at(9), ...extra });
const addOp = (task, key, extra) => Operation.collection.insertOne({ ...ids(task), key: `${task._id}:${key}`, type: "pr_create", attempts: 2, updated_at: at(9), ...extra });
const addMemory = (task, hour, extra) => TaskMemory.collection.insertOne({ ...ids(task), kind: "decision", text: "x", created_at: at(hour), ...extra });
const NONE = { runs: 0, passed: 0, failed: 0 };
const outcome = (p) => p.then(() => "resolved", (e) => ({ code: e.code, message: e.message }));

test("main facts of a merged task", async () => {
  const p = await newProject("shop");
  const t = await addTask(p, "Add login", [
    [at(5), { to: "planning", type: "created" }], [at(6), { to: "in_progress" }], [at(8), { to: "review" }], [at(10), { to: "merged" }],
  ], {
    started_at: at(6), merged_at: at(10), priority: "high", description: "First\r\n\r\n  - indented", checklist: ["one"], labels: ["enhancement"], base: "main", worktree: "C:/Users/someone/shop",
    issue_url: "https://github.com/x/shop/issues/4", pr_url: "https://github.com/x/shop/pull/7", pr_draft: false,
    review: "approved", ci: { state: "passed", sha: "abc1234" }, parent: "not an id", depends_on: "x", unknown: 1,
  });
  const r = await taskDetail(access(p), { id: String(t._id) });
  assert.deepEqual([r.id, r.number, r.title, r.type, r.priority, r.agent, r.status, r.active], [String(t._id), t.number, "Add login", "feat", "high", "Codex", "merged", false]);
  assert.deepEqual(r.project, { id: String(p._id), name: "shop", repository: p.key });
  assert.equal(r.description, "First\n\n  - indented");
  assert.deepEqual(r.issue, { number: t.issue, url: "https://github.com/x/shop/issues/4", state: null });
  assert.deepEqual(r.pr, { number: 7, url: "https://github.com/x/shop/pull/7", draft: false, state: null });
  assert.deepEqual([r.branch, r.base, r.review, r.ci], [t.branch, "main", "approved", { state: "passed", sha: "abc1234" }]);
  assert.deepEqual(r.durations, { development_ms: 2 * 3600_000, development_running: false, status_since: at(10).toISOString(), status_ms: null });
  assert.deepEqual([r.started_at, r.completed_at, r.token_usage], [at(6).toISOString(), null, null]);
  assert.deepEqual(JSON.parse(JSON.stringify(r)), r, "plain JSON");
  for (const key of ["worktree", "unknown", "leases", "discord", "title_key"]) assert.ok(!(key in r), key);
  assert.doesNotMatch(JSON.stringify(r), /someone/);
  assert.deepEqual([r.parent, r.depends_on, r.subtasks], [null, { items: [], truncated: false }, { items: [], truncated: false }]);
});

test("a task with nothing recorded has empty lists and nulls, not invented values", async () => {
  const p = await newProject();
  await Task.collection.insertOne({ project: p._id, number: 1, title: "Bare", title_key: "bare", kind: "feat", status: "planning", active: true });
  const { _id } = await Task.findOne({ project: p._id }).lean();
  const r = await taskDetail(access(p), { id: String(_id) });
  assert.deepEqual([r.description, r.issue, r.pr, r.review, r.ci, r.branch, r.blocked_reason, r.created_at], Array(8).fill(null));
  assert.deepEqual(r.durations, { development_ms: null, development_running: true, status_since: null, status_ms: null });
  assert.deepEqual(r.operation_errors, { items: [], truncated: false });
  assert.deepEqual(r.notifications, { state: "none", pending: 0, sent: 0, failed: 0, last_sent_at: null, next_attempt_at: null, last_error: null, card: null, truncated: false });
  const empty = { items: [], total: 0, page: 1, pageSize: 20 };
  assert.deepEqual(await taskHistory(access(p), { id: String(_id) }), empty);
  assert.deepEqual(await taskMemory(access(p), { id: String(_id) }), empty);
  assert.deepEqual(await taskTestRuns(access(p), { id: String(_id) }), { ...empty, summary: { runs: 0, passed: 0, failed: 0, project_check: NONE, agent_command: NONE, reported: 0, checks: [], truncated: false } });
});

test("checklist ticks are matched on the stored text; without the field they are unknown", async () => {
  const p = await newProject();
  const long = "x".repeat(600);
  let n = 0; // active tasks need different titles
  const add = (extra) => addTask(p, `Checklist ${++n}`, [[at(5), { to: "in_progress" }]], extra);
  const get = async (task) => {
    const r = await taskDetail(access(p), { id: String(task._id) });
    return [r.checklist, r.checklist_done, r.checklist_truncated];
  };
  // Both pairs look the same after redaction or cutting; only one of each is ticked. A blank item must not shift the ticks.
  const checklist = ["API_TOKEN=abcdef123", " ", "API_TOKEN=zyxwvu987", `${long}1`, `${long}2`, "plain"];
  const [items, done, truncated] = await get(await add({ checklist, checklist_done: [checklist[2], checklist[4], "removed item"] }));
  const cut = `${"x".repeat(499)}…`;
  assert.deepEqual(items, ["API_TOKEN=[REDACTED]", "API_TOKEN=[REDACTED]", cut, cut, "plain"]);
  assert.deepEqual([done, truncated], [[false, true, false, true, false], false]);
  assert.deepEqual(await get(await add({ checklist: ["one"] })), [["one"], null, false], "not recorded");
  assert.deepEqual(await get(await add({ checklist: ["one"], checklist_done: [] })), [["one"], [false], false], "recorded, nothing done");
  const many = Array.from({ length: 101 }, (_, i) => `item ${i}`);
  const [shown, ticks, more] = await get(await add({ checklist: many, checklist_done: many }));
  assert.deepEqual([shown.length, ticks.length, more], [100, 100, true]);
});

test("a blocked task runs on and shows its newest reason; a cancelled one stops", async () => {
  const p = await newProject();
  const b = await addTask(p, "Blocked", [[at(5), { to: "in_progress" }], [at(6), { to: "blocked", note: "first" }], [at(7), { note: "API key ka intezar" }]]);
  const r = await taskDetail(access(p), { id: String(b._id) });
  assert.deepEqual([r.blocked_reason, r.durations.development_running, r.durations.status_since], ["API key ka intezar", true, at(6).toISOString()]);
  assert.equal(r.durations.development_ms - r.durations.status_ms, 3600_000);
  const c = await addTask(p, "Gone", [[at(5), { to: "in_progress" }], [at(8), { to: "cancelled" }]]);
  assert.equal((await taskDetail(access(p), { id: String(c._id) })).durations.development_ms, 3 * 3600_000);
});

test("operation errors and notification state", async () => {
  const p = await newProject();
  const t = await addTask(p, "T", [[at(5), { to: "in_progress" }]]);
  await addOp(t, "a", { status: "failed", last_error: "gh: HTTP 502", result: { url: "RESULT" } });
  await addOp(t, "b", { status: "succeeded" });
  await addJob(t, 1, { status: "sent", sent_at: at(6) });
  await addJob(t, 2, { status: "failed", last_error: "Discord 400" });
  const get = () => taskDetail(access(p), { id: String(t._id) });
  let r = await get();
  assert.deepEqual(r.operation_errors.items.map(({ id, ...o }) => o), [{ type: "pr_create", status: "failed", attempts: 2, error: "gh: HTTP 502", at: at(9).toISOString() }]);
  assert.equal(r.notifications.state, "failed");
  await addJob(t, 3, { status: "pending", last_error: "Discord 503", next_attempt_at: at(11) });
  await addJob(t, 4, { status: "pending", next_attempt_at: at(12) });
  r = await get();
  assert.deepEqual(r.notifications, {
    state: "pending", pending: 2, sent: 1, failed: 1, last_sent_at: at(6).toISOString(), next_attempt_at: at(11).toISOString(),
    last_error: { status: "pending", attempts: 1, error: "Discord 503", at: at(9).toISOString() }, card: null, truncated: false,
  });
  assert.doesNotMatch(JSON.stringify(r), /PAYLOAD|RESULT/);
  for (let i = 0; i < 20; i++) await addOp(t, `more${i}`, { status: "failed" });
  r = await get();
  assert.deepEqual([r.operation_errors.items.length, r.operation_errors.truncated], [20, true]);
});

test("the card is shown apart from the messages and goes out last", async () => {
  const p = await newProject();
  const t = await addTask(p, "T", [[at(5), { to: "in_progress" }]]);
  const get = async () => (await taskDetail(access(p), { id: String(t._id) })).notifications;
  await addJob(t, 0, { kind: "card", payload: undefined, card_version: 3, status: "pending", next_attempt_at: at(10), last_error: "Discord 503" });
  let r = await get();
  assert.deepEqual([r.state, r.pending, r.last_error, r.next_attempt_at], ["none", 0, null, at(10).toISOString()]);
  assert.deepEqual(r.card, { status: "pending", last_sent_at: null, last_error: { status: "pending", attempts: 1, error: "Discord 503", at: at(9).toISOString() } });
  await addJob(t, 1, { status: "sent", sent_at: at(6) });
  await addJob(t, 2, { status: "pending", next_attempt_at: at(12) });
  await addJob(t, 3, { status: "pending", next_attempt_at: at(11) });
  r = await get();
  assert.deepEqual([r.state, r.pending, r.sent, r.failed, r.next_attempt_at], ["pending", 2, 1, 0, at(12).toISOString()], "message 2 blocks message 3 and the card");
  await NotificationJob.collection.updateMany({ task: t._id, seq: { $gt: 0 } }, { $set: { status: "sent" } });
  await NotificationJob.collection.updateOne({ task: t._id, seq: 0 }, { $set: { status: "failed" } });
  r = await get();
  assert.deepEqual([r.state, r.failed, r.next_attempt_at, r.card.status], ["sent", 0, null, "failed"]);
});

test("linked tasks: parent, dependencies and subtasks, only from allowed projects", async () => {
  const [p, q, hidden] = [await newProject(), await newProject(), await newProject()];
  const one = [[at(5), { to: "in_progress" }]];
  const [parent, dep, far, secret] = [await addTask(p, "Parent", one), await addTask(p, "API_TOKEN=abcdef123", one), await addTask(q, "Far", one), await addTask(hidden, "Secret", one)];
  const t = await addTask(p, "T", one, { parent: parent._id, depends_on: [far._id, secret._id, dep._id, far._id, "x"] });
  const child = await addTask(p, "Child", one, { parent: t._id });
  await addTask(hidden, "Hidden child", one, { parent: t._id });
  const get = (task, ...projects) => taskDetail(access(...projects), { id: String(task._id) });
  const ref = (x, title = x.title) => ({ id: String(x._id), number: x.number, title, status: "in_progress" });
  let r = await get(t, p, q);
  assert.deepEqual(r.parent, ref(parent));
  assert.deepEqual(r.depends_on, { items: [ref(far), ref(dep, "API_TOKEN=[REDACTED]")], truncated: false });
  assert.deepEqual(r.subtasks, { items: [ref(child)], truncated: false });
  assert.deepEqual((await get(t, p)).depends_on.items.map((d) => d.number), [dep.number]);
  const orphan = await addTask(p, "Orphan", one, { parent: secret._id });
  assert.equal((await get(orphan, p)).parent, null);
  for (let i = 0; i < 50; i++) await addTask(p, `Sub ${i}`, one, { parent: t._id });
  r = await get(t, p);
  assert.deepEqual([r.subtasks.items.length, r.subtasks.truncated], [50, true]);
});

test("history is paginated, newest first", async () => {
  const p = await newProject();
  const t = await addTask(p, "T", [[at(5), { to: "in_progress" }], ...Array.from({ length: 24 }, (_, i) => [at(6, i), { note: `n${i}\nline 2` }])]);
  const get = (params) => taskHistory(access(p), { id: String(t._id), ...params });
  const first = await get();
  assert.deepEqual([first.items.length, first.total, first.page, first.pageSize], [20, 25, 1, 20]);
  assert.deepEqual([first.items[0].seq, first.items[0].type, first.items[0].note], [25, "progress", "n23\nline 2"]);
  const last = await get({ page: "3", pageSize: "10" }); // as a query string sends it
  assert.deepEqual(last.items.map((e) => e.seq), [5, 4, 3, 2, 1]);
  assert.deepEqual([last.items[4].from, last.items[4].to, last.items[4].at], [null, "in_progress", at(5).toISOString()]);
  assert.deepEqual((await get({ page: 9 })).items, []);
});

test("test runs: page, summary over all of them, no output", async () => {
  const p = await newProject();
  const t = await addTask(p, "T", [[at(5), { to: "in_progress" }]]);
  for (const [h, check, ok] of [[6, undefined, true], [7, "test", false], [8, "lint", true]]) await addRun(t, at(h), check, ok);
  await TestRun.create({ ...ids(t), check: "build", command: "API_TOKEN=abcdef123 npm run build", source: "project", commit: "abc", passed: false, exit_code: 1, duration_ms: 9, exception: "known" });
  const r = await taskTestRuns(access(p), { id: String(t._id), pageSize: 2 });
  assert.deepEqual([r.total, r.items.map((i) => i.check)], [4, ["build", "lint"]]);
  const { id, at: when, ...build } = r.items[0];
  assert.deepEqual(build, {
    check: "build", command: "API_TOKEN=[REDACTED] npm run build", verified: true, origin: "project_check", commit: "abc", passed: false, exception: "known", exit_code: 1, timed_out: false,
    duration_ms: 9, tests_passed: null, tests_failed: null, reported_by: null, note: null, output_excerpt: null,
  });
  assert.deepEqual([r.summary.runs, r.summary.passed, r.summary.failed], [4, 2, 2]);
  assert.deepEqual(r.summary.checks.find((c) => c.check === "test"), { check: "test", verified: true, origin: "project_check", runs: 2, passed: 1, failed: 1, last_passed: false, last_run_at: at(7).toISOString() });
});

test("reported runs are never counted as results, agent commands are kept apart", async () => {
  const p = await newProject();
  const t = await addTask(p, "T", [[at(5), { to: "in_progress" }]]);
  await addRun(t, at(6), "test", false);
  const add = (hour, extra) => TestRun.collection.insertOne({ ...ids(t), check: "test", command: "x", passed: true, created_at: at(hour), ...extra });
  await add(7, { source: "agent", duration_ms: 5 });
  await add(8, { source: "reported", agent: "Codex", note: "ran API_TOKEN=abcdef123" });
  await add(9, { source: "added_later" });
  const { items, summary } = await taskTestRuns(access(p), { id: String(t._id) });
  assert.deepEqual(items.map((r) => [r.verified, r.origin, r.reported_by, r.note, r.duration_ms]), [
    [false, "reported", null, null, null], [false, "reported", "Codex", "ran API_TOKEN=[REDACTED]", null], [false, "agent_command", null, null, 5], [true, "project_check", null, null, 5],
  ]);
  const [failed, passed] = [{ runs: 1, passed: 0, failed: 1 }, { runs: 1, passed: 1, failed: 0 }];
  assert.deepEqual(summary, {
    runs: 2, passed: 1, failed: 1, project_check: failed, agent_command: passed, reported: 2, truncated: false,
    checks: [
      { check: "test", verified: true, origin: "project_check", ...failed, last_passed: false, last_run_at: at(6).toISOString() },
      { check: "test", verified: false, origin: "agent_command", ...passed, last_passed: true, last_run_at: at(7).toISOString() },
    ],
  });
});

test("memory: newest first, filter by kind, unknown kinds are kept, closed entries say by which one", async () => {
  const p = await newProject();
  const t = await addTask(p, "T", [[at(5), { to: "in_progress" }]]);
  await addMemory(t, 6, { text: "Use zod\nnot joi", agent: "Codex" }); // from before entries had a number
  await addMemory(t, 7, { seq: 1, kind: "new_kind", other: "hidden" });
  await addMemory(t, 8, { seq: 2, kind: "blocker" });
  await addMemory(t, 9, { seq: 3, kind: "new_kind", supersedes: 1 });
  await addMemory(t, 10, { seq: 4, kind: "fix", resolves: 2 });
  await addMemory(t, 11, { seq: 5, kind: "fix", resolves: 4 });
  const get = (params) => taskMemory(access(p), { id: String(t._id), ...params });
  const { items } = await get();
  assert.deepEqual(items.map((m) => [m.seq, m.kind, m.state, m.closed_by]), [
    [5, "fix", "closing_note", null], [4, "fix", "resolved", 5], [3, "new_kind", "current", null], [2, "blocker", "resolved", 4], [1, "new_kind", "superseded", 3], [null, "decision", "current", null],
  ]);
  const { id, ...oldest } = items[5];
  assert.deepEqual(oldest, { seq: null, kind: "decision", text: "Use zod\nnot joi", agent: "Codex", at: at(6).toISOString(), state: "current", closed_by: null });
  const blockers = await get({ kind: "blocker" });
  assert.deepEqual([blockers.total, blockers.items[0].closed_by], [1, 4], "closed by an entry outside the page");
  assert.equal((await get({ kind: "nothing_like_it" })).total, 0);
});

test("a malformed id, an unknown id and another project's id cannot be told apart", async () => {
  const [mine, other] = [await newProject(), await newProject()];
  const t = await addTask(other, "Private", [[at(5), { to: "in_progress" }]]);
  const id = String(t._id);
  for (const [name, fn] of Object.entries(ALL)) {
    const expected = { code: "TASK_NOT_FOUND", message: "Task nahi mila." };
    for (const bad of [id, "f".repeat(24), "x", "", undefined, null, 5, { $ne: null }, [id], `${id}0`]) assert.deepEqual(await outcome(fn(access(mine), { id: bad })), expected, `${name} ${JSON.stringify(bad)}`);
    assert.deepEqual(await outcome(fn({ projects: [] }, { id })), expected, "no projects, no task");
    for (const none of [{}, undefined, { projects: null }]) assert.equal((await outcome(fn(none, { id }))).code, "PROJECTS_REQUIRED");
    // With another wrong param the answer is the same too.
    for (const bad of [id, "x"]) assert.equal((await outcome(fn(access(mine), { id: bad, nope: 1 }))).code, "PARAMS_INVALID");
    await fn(access(mine, other), { id });
  }
});

test("child records that name another project stay hidden", async () => {
  const [mine, other] = [await newProject(), await newProject()];
  const t = await addTask(mine, "T", [[at(5), { to: "in_progress" }]]);
  const wrong = { ...t, project: other._id };
  await addRun(wrong, at(6), "test", true);
  await addMemory(wrong, 6);
  await addOp(wrong, "x", { status: "failed" });
  await addJob(wrong, 9, { status: "failed" });
  const id = String(t._id);
  const [d, runs, memory] = await Promise.all([taskDetail(access(mine), { id }), taskTestRuns(access(mine), { id }), taskMemory(access(mine), { id })]);
  assert.deepEqual([d.operation_errors.items.length, d.notifications.state, runs.total, runs.summary.runs, memory.total], [0, "none", 0, 0, 0]);
});

test("bad params are refused", async () => {
  const p = await newProject();
  const t = await addTask(p, "T", [[at(5), { to: "in_progress" }]]);
  const id = String(t._id);
  for (const fn of [taskHistory, taskTestRuns, taskMemory])
    for (const bad of [{ page: 0 }, { page: 1.5 }, { page: "x" }, { page: 1e9 }, { pageSize: 101 }, { pageSize: 0 }, { page: { $gt: 0 } }, { sort: "x" }])
      assert.equal((await outcome(fn(access(p), { id, ...bad }))).code, "PARAMS_INVALID", JSON.stringify(bad));
  for (const kind of [{ $ne: "x" }, "a.*", ""]) assert.equal((await outcome(taskMemory(access(p), { id, kind }))).code, "PARAMS_INVALID");
});

test("secrets and local folders are removed everywhere", async () => {
  const p = await newProject();
  await p.updateOne({ $set: { key: `local:C:/Users/Some One/app-${p._id}` } });
  const dirty = "see C:\\Users\\Some One\\app\\a.log\nAPI_TOKEN=abcdef123\n-----BEGIN PRIVATE KEY-----\nKEYBODY\n-----END PRIVATE KEY-----\nhttps://discord.com/api/webhooks/1/hookbody /home/someone/x";
  const t = await addTask(p, "API_TOKEN=abcdef123", [[at(5), { to: "in_progress" }], [at(6), { note: "Kaam ka folder: C:/work/Some One" }], [at(7), { to: "blocked", note: dirty }]], {
    description: dirty, checklist: [dirty], labels: [dirty], agent: dirty.slice(0, 90), branch: "API_TOKEN=abcdef123",
    issue_url: "https://user:hunter22@github.com/x/y/issues/1", pr_url: "javascript:alert(1)",
  });
  await addOp(t, "a", { status: "failed", last_error: dirty });
  await addJob(t, 1, { status: "failed", last_error: dirty });
  await addMemory(t, 6, { text: dirty, agent: dirty });
  await TestRun.collection.insertOne({ ...ids(t), command: dirty, exception: dirty, passed: false, output: dirty, created_at: at(6) });
  const id = String(t._id);
  const all = await Promise.all(Object.values(ALL).map((fn) => fn(access(p), { id })));
  assert.doesNotMatch(JSON.stringify(all), /abcdef123|Some One|One|someone|KEYBODY|hookbody|hunter22|javascript/);
  assert.deepEqual([all[0].project.repository, all[0].issue.url, all[0].pr.url], [null, null, null]);
  assert.match(all[0].description, /^see \[local path\]\nAPI_TOKEN=\[REDACTED\]\n/);
  assert.equal(all[1].items[1].note, "Kaam ka folder: [local path]");
});

test("a very long description is cut and says so", async () => {
  const p = await newProject();
  const t = await addTask(p, "T", [[at(5), { to: "in_progress" }]], { description: "a b\n".repeat(6000) });
  const r = await taskDetail(access(p), { id: String(t._id) });
  assert.ok(r.description.length <= 20_000);
  assert.equal(r.description_truncated, true);
});

test("the queries use the existing indexes", async () => {
  const p = await newProject();
  const t = await addTask(p, "T", [[at(5), { to: "in_progress" }]]);
  const plan = async (q) => JSON.stringify((await q.explain("queryPlanner")).queryPlanner.winningPlan);
  for (const [name, q, index] of [
    ["history", TaskEvent.find(ids(t)).sort({ seq: -1 }), "task_1_seq_1"],
    ["jobs", NotificationJob.find(ids(t)).sort({ seq: -1 }), "task_1_seq_1"],
    ["runs", TestRun.find(ids(t)).sort({ created_at: -1, _id: -1 }), "task_1_created_at_-1"],
    ["memory", TaskMemory.find(ids(t)).sort({ created_at: -1, _id: -1 }), "task_1_kind_1_created_at_-1"],
    ["memory states", TaskMemory.find({ ...ids(t), seq: { $type: "number" } }).sort({ seq: -1 }), "task_1_kind_1_created_at_-1"],
    ["operations", Operation.find({ ...ids(t), status: { $in: ["failed", "pending"] } }).sort({ updated_at: -1 }), "project_1_status_1"],
  ]) {
    const text = await plan(q);
    assert.ok(text.includes(index) && !text.includes("COLLSCAN"), `${name}: ${text}`);
  }
});

test("the routes pass typed params on and keep other projects hidden", async () => {
  const [mine, other] = [await newProject(), await newProject()];
  const t = await addTask(mine, "T", [[at(5), { to: "in_progress" }], [at(6), { note: "n" }]]);
  await addRun(t, at(6), "test", true);
  await addMemory(t, 6, { seq: 1 });
  const id = String(t._id);
  assert.deepEqual(routes.map((r) => [r.method, r.path, r.role, r.numbers]), [
    ["GET", "/api/tasks/:id", "viewer", []],
    ...["history", "test-runs", "memory"].map((n) => ["GET", `/api/tasks/:id/${n}`, "viewer", ["page", "pageSize"]]),
  ]);
  const call = (i, projects, params) => routes[i].handler({ ...access(projects), actor: { role: "viewer" } }, { id, ...params });
  assert.equal((await call(0, mine)).id, id);
  for (const [i, total] of [[1, 2], [2, 1], [3, 1]]) {
    const r = await call(i, mine, { page: 1, pageSize: 1 });
    assert.deepEqual([r.items.length, r.total, r.pageSize], [1, total, 1]);
  }
  assert.equal((await call(3, mine, { kind: "bug" })).total, 0);
  for (const i of routes.keys()) assert.equal((await outcome(call(i, other))).code, "TASK_NOT_FOUND");
});
