import assert from "node:assert/strict";
import { before, test } from "node:test";
import mongoose from "mongoose";
import { getBoard, getBoardColumn, getBoardOptions } from "../src/dashboard/data/board.js";
import { routes } from "../src/dashboard/routes/board.js";
import { STATUSES } from "../src/domain/status.js";
import { Project, Task } from "../src/models/index.js";
import { db } from "./support/harness.mjs";
import { addTask, newProject } from "./support/history.mjs";

before(db);

const ago = (days) => new Date(Date.now() - days * 86_400_000);
const add = (p, title, status, days = 1, extra) => addTask(p, title, [[ago(days), { to: status }]], extra);
const scope = (...ps) => ({ projects: ps.map((p) => p._id) });
const column = (board, status) => board.columns.find((c) => c.status === status);
const titles = (list) => list.map((t) => t.title);
const all = (board) => board.columns.flatMap((c) => titles(c.items)).sort();

test("tasks are grouped by status, newest first, with a total per column", async () => {
  const p = await newProject("shop");
  await add(p, "Old", "in_progress", 5);
  await add(p, "New", "in_progress", 1);
  await add(p, "Stuck", "blocked", 200);
  const b = await getBoard(scope(p));
  assert.deepEqual(b.columns.map((c) => c.status), STATUSES);
  assert.deepEqual(titles(column(b, "in_progress").items), ["New", "Old"]);
  assert.deepEqual([column(b, "in_progress").total, column(b, "blocked").total, column(b, "review").total, b.total, b.truncated], [2, 1, 0, 3, false]);
  assert.deepEqual(b.columns.filter((c) => c.closed).map((c) => c.status), ["merged", "completed", "cancelled"]);
});

test("a card holds only what a card needs, as plain JSON", async () => {
  const p = await newProject("cards");
  const t = await add(p, "One", "review", 1, { description: "long text", worktree: "C:/Users/someone/x", pr_url: "https://github.com/x/demo/pull/9", issue_url: "https://user:pw@github.com/x/demo/issues/1", pr_draft: true, review: "approved", ci: { state: "passed", sha: "abc123" } });
  await add(p, "Bare", "planning");
  const b = await getBoard(scope(p));
  const [c] = column(b, "review").items;
  const [bare] = column(b, "planning").items;
  assert.deepEqual([bare.review, bare.ci, bare.prUrl], [null, null, null]);
  assert.deepEqual(JSON.parse(JSON.stringify(c)), c);
  assert.deepEqual(c, {
    id: String(t._id), number: t.number, title: "One", status: "review", kind: "feat", priority: null, agent: "Codex",
    project: { id: String(p._id), name: "cards" }, issue: t.issue, issueUrl: null, prUrl: "https://github.com/x/demo/pull/9", prDraft: true, review: "approved", ci: { state: "passed", sha: "abc123" },
    startedAt: t.started_at.toISOString(), updatedAt: t.updated_at.toISOString(), closedAt: null,
  });
});

test("the first page is bounded and the rest of one column can be loaded", async () => {
  const p = await newProject();
  const same = ago(1); // equal times: the order must still be stable
  for (let i = 0; i < 7; i++) await addTask(p, `T${i}`, [[same, { to: "planning" }]]);
  await add(p, "Other", "review");
  const first = column(await getBoard(scope(p), { pageSize: 3 }), "planning");
  assert.deepEqual([first.items.length, first.total, first.page, first.pageSize], [3, 7, 1, 3]);
  const page = (n) => getBoardColumn(scope(p), { status: "planning", page: n, pageSize: 3 });
  const pages = [await page(1), await page(2), await page(3), await page(4)];
  assert.deepEqual(pages[0].items, first.items);
  assert.deepEqual(pages.map((x) => [x.items.length, x.total]), [[3, 7], [3, 7], [1, 7], [0, 7]]);
  assert.equal(new Set(pages.flatMap((x) => x.items.map((t) => t.id))).size, 7);
});

test("closed tasks: only the recent ones, and the caller can change the period", async () => {
  const p = await newProject();
  await add(p, "Fresh", "completed", 2, { completed_at: ago(2) });
  await add(p, "Older", "completed", 30, { completed_at: ago(30) });
  await add(p, "Touched later", "completed", 1, { completed_at: ago(40) });
  await add(p, "Merged", "merged", 3, { merged_at: ago(3) });
  await add(p, "Dropped", "cancelled", 4);
  await add(p, "Dropped long ago", "cancelled", 50);
  assert.deepEqual(all(await getBoard(scope(p))), ["Dropped", "Fresh", "Merged"]);
  assert.deepEqual(all(await getBoard(scope(p), { closedDays: 1 })), []);
  assert.equal((await getBoard(scope(p), { closedDays: "60" })).total, 6);
  const old = await getBoardColumn(scope(p), { status: "completed", closedDays: 60 });
  assert.deepEqual([old.total, old.items.find((t) => t.title === "Older").closedAt.slice(0, 10)], [3, ago(30).toISOString().slice(0, 10)]);
});

test("filters: project, kind, priority, agent and text", async () => {
  const [a, b] = [await newProject("a"), await newProject("b")];
  await add(a, "Fix login (v1.0)", "in_progress", 1, { kind: "fix", priority: "high", agent: "Claude" });
  await add(a, "Add search", "review", 1, { priority: "low" });
  const t = await add(b, "Fix LOGIN page", "in_progress", 1, { kind: "fix", priority: "low" });
  const find = async (params) => all(await getBoard(scope(a, b), params));
  assert.deepEqual(await find({ project: String(b._id) }), ["Fix LOGIN page"]);
  assert.deepEqual(await find({ kind: "fix" }), ["Fix LOGIN page", "Fix login (v1.0)"]);
  assert.deepEqual(await find({ kind: "fix", priority: "high" }), ["Fix login (v1.0)"]);
  assert.deepEqual(await find({ agent: "Claude" }), ["Fix login (v1.0)"]);
  assert.deepEqual(await find({ text: "login" }), ["Fix LOGIN page", "Fix login (v1.0)"]);
  assert.deepEqual(await find({ text: "(v1.0)" }), ["Fix login (v1.0)"]);
  assert.deepEqual(await find({ text: ".*" }), [], "a pattern is plain text");
  for (const text of [`TB-${t.number}`, `#${t.issue}`]) assert.deepEqual(await find({ text }), ["Fix LOGIN page"]);
  const col = await getBoardColumn(scope(a, b), { status: "in_progress", text: "login", priority: "low" });
  assert.deepEqual([titles(col.items), col.total], [["Fix LOGIN page"], 1]);
});

test("another project's tasks behave as if they did not exist", async () => {
  const [mine, other] = [await newProject("mine"), await newProject("other")];
  await add(mine, "Mine", "review");
  const t = await add(other, "Hidden", "review", 1, { agent: "Secret agent" });
  assert.deepEqual(all(await getBoard(scope(mine))), ["Mine"]);
  assert.deepEqual(all(await getBoard(scope(mine), { text: `TB-${t.number}` })), []);
  const [hidden, unknown] = [String(other._id), String(new mongoose.Types.ObjectId())];
  const strip = ({ closedSince, ...rest }) => rest;
  assert.deepEqual(strip(await getBoard(scope(mine), { project: hidden })), strip(await getBoard(scope(mine), { project: unknown })));
  const col = await getBoardColumn(scope(mine), { status: "review", project: hidden });
  assert.deepEqual([col.items, col.total], [[], 0]);
  const o = await getBoardOptions(scope(mine));
  assert.deepEqual([o.projects.map((p) => p.name), o.agents], [["mine"], ["Codex"]]);
});

test("a missing project list throws, an empty one returns nothing", async () => {
  for (const fn of [getBoard, getBoardColumn, getBoardOptions])
    for (const ctx of [undefined, {}, { projects: null }]) await assert.rejects(fn(ctx, { status: "review" }), { code: "PROJECTS_REQUIRED" });
  const b = await getBoard({ projects: [] }, { text: "x" });
  assert.deepEqual([b.total, b.columns.length], [0, STATUSES.length]);
  assert.equal((await getBoardColumn({ projects: [] }, { status: "review" })).total, 0);
  const o = await getBoardOptions({ projects: [] });
  assert.deepEqual([o.projects, o.agents], [[], []]);
});

test("bad params are refused", async () => {
  const p = scope(await newProject());
  const bad = [{ kind: "x" }, { priority: { $ne: "low" } }, { agent: { $gt: "" } }, { text: "" }, { text: "a\0b" }, { text: "a".repeat(101) }, { project: "x" }, { closedDays: 0 }, { closedDays: 366 }, { pageSize: 101 }, { pageSize: 1.5 }, { extra: 1 }];
  for (const params of bad) await assert.rejects(getBoard(p, params), { code: "INVALID_PARAMS" }, JSON.stringify(params));
  for (const params of [{}, { status: { $ne: "x" } }, { status: "review", page: 0 }]) await assert.rejects(getBoardColumn(p, params), { code: "INVALID_PARAMS" }, JSON.stringify(params));
});

test("secrets and local folders are hidden, and search cannot be used to guess them", async () => {
  const p = await Project.create({ key: "local:C:/Users/Some One/app", name: "local" });
  await add(p, "Fix API_TOKEN=abcdef123 in C:\\Users\\Some One\\a.log", "review", 1, { agent: "x password=hunter22" });
  const out = JSON.stringify([await getBoard(scope(p)), await getBoardColumn(scope(p), { status: "review" }), await getBoardOptions(scope(p))]);
  assert.doesNotMatch(out, /abcdef123|hunter22|Some One/);
  assert.equal((await getBoard(scope(p), { text: "abcdef" })).total, 0);
  assert.equal((await getBoard(scope(p), { text: "api_token" })).total, 1);
});

test("a status this version does not know gets its own column", async () => {
  const p = await newProject();
  await add(p, "Future", "in_review_by_human");
  const b = await getBoard(scope(p));
  assert.deepEqual([b.columns.length, titles(b.columns.at(-1).items)], [STATUSES.length + 1, ["Future"]]);
  assert.equal((await getBoardColumn(scope(p), { status: "in_review_by_human" })).total, 1);
});

test("the number of queries does not grow with the cards, and they use an index", async (t) => {
  const p = await newProject();
  for (let i = 0; i < 15; i++) await add(p, `T${i}`, "planning");
  const queries = [];
  mongoose.set("debug", (collection, method, ...args) => queries.push({ collection, method, args }));
  t.after(() => mongoose.set("debug", false));
  await getBoard(scope(p));
  assert.deepEqual(queries.map((q) => `${q.collection}.${q.method}`).sort(), ["projects.find", "tasks.aggregate"]);
  const [pipeline] = queries.find((q) => q.method === "aggregate").args;
  const plan = JSON.stringify(await Task.collection.aggregate(pipeline).explain("queryPlanner"));
  assert.match(plan, /project_1_active_-1_updated_at_-1/);
  assert.doesNotMatch(plan, /"COLLSCAN"/);
});

test("routes: open to viewers, and the handlers pass on the allowed projects and params", async () => {
  const [mine, other] = [await newProject("mine"), await newProject("other")];
  await add(mine, "A", "review");
  await add(mine, "B", "review", 2);
  await add(other, "Hidden", "review");
  assert.deepEqual(routes.map((r) => [r.method, r.path, r.role]), ["", "/column", "/options"].map((s) => ["GET", `/api/board${s}`, "viewer"]));
  const call = (path, params) => routes.find((r) => r.path === path).handler({ ...scope(mine), actor: { role: "viewer" } }, params);
  const review = column(await call("/api/board", { pageSize: 1, closedDays: 7 }), "review");
  assert.deepEqual([titles(review.items), review.total], [["A"], 2]);
  assert.deepEqual(titles((await call("/api/board/column", { status: "review", page: 2, pageSize: 1 })).items), ["B"]);
  assert.deepEqual((await call("/api/board/options", {})).projects.map((p) => p.name), ["mine"]);
  await assert.rejects(call("/api/board", { nope: "1" }), { code: "INVALID_PARAMS" });
});
