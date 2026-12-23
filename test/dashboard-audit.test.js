import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { listAudit, MAX_ENTRIES } from "../src/dashboard/data/audit.js";
import { updateUser } from "../src/dashboard/data/users.js";
import { routes } from "../src/dashboard/routes/audit.js";
import { AuditLog, User } from "../src/models/index.js";
import { db } from "./support/harness.mjs";
import { addCalls, addTask, newProject } from "./support/history.mjs";

let actor;
before(db);
beforeEach(async () => {
  await User.deleteMany({});
  await AuditLog.deleteMany({});
  actor = await User.create({ email: "owner@example.com", role: "owner" });
});

const at = (minute) => new Date(Date.UTC(2026, 2, 10, 5, minute));
const log = (minute, fields) => AuditLog.collection.insertOne({ action: "start_task", ok: true, created_at: at(minute), ...fields });
const list = (params) => listAudit({ actor }, params);
const minutes = async (params) => (await list(params)).items.map((i) => new Date(i.at).getUTCMinutes());

test("an empty log is an empty page", async () => {
  assert.deepEqual(await list(), { items: [], total: 0, page: 1, pageSize: 20, truncated: false });
});

test("shows who did what, newest first", async () => {
  const p = await newProject("shop");
  const t = await addTask(p, "Add login", [["2026-03-10T05:00:00Z", { to: "in_progress" }]]);
  await addCalls(p, "Codex", "s-1", [[at(1), true]]);
  await log(2, { action: "discord:/status", actor: "discord:42", ok: false, code: "TASK_NOT_FOUND", duration_ms: 7 });
  await log(3, { project: p._id, task: t._id, session: "s-gone" });
  await log(4, {});
  const { items, total } = await list();
  assert.equal(total, 4);
  assert.deepEqual(items.map((i) => i.actor), [
    { type: "unknown", id: null, name: null }, { type: "agent", id: null, name: null }, { type: "discord", id: "42", name: null }, { type: "agent", id: null, name: "Codex" },
  ]);
  assert.deepEqual(items[1].task, { id: String(t._id), number: t.number, title: "Add login" });
  assert.deepEqual(items[1].project, { id: String(p._id), name: "shop" });
  const { id, ...discord } = items[2];
  assert.match(id, /^[a-f\d]{24}$/);
  assert.deepEqual(discord, { at: at(2).toISOString(), action: "discord:/status", ok: false, code: "TASK_NOT_FOUND", duration_ms: 7, actor: { type: "discord", id: "42", name: null }, target: null, project: null, task: null });
});

test("a change of a user shows who made it and to whom", async () => {
  const u = await User.create({ email: "u@example.com" });
  await updateUser({ actor }, { id: String(u._id), role: "member" });
  const [item] = (await list({ actor: `dashboard:${actor._id}`, action: "dashboard:user.role" })).items;
  assert.deepEqual([item.actor, item.target], [{ type: "dashboard", id: String(actor._id), name: "owner@example.com" }, { id: String(u._id), email: "u@example.com" }]);
});

test("filters by action, result, actor, project and dates", async () => {
  const [p, q] = [await newProject(), await newProject()];
  await log(1, { project: p._id, session: "s-1" });
  await log(2, { project: q._id, session: "s-1", ok: false });
  await log(3, { action: "discord:/tasks", actor: "discord:42" });
  await log(4, { action: "discord:/status", actor: "discord:421", ok: false });
  assert.deepEqual(await minutes({ action: "start_task" }), [2, 1]);
  assert.deepEqual(await minutes({ action: "discord:/" }), [4, 3]);
  assert.deepEqual(await minutes({ action: ".*" }), [], "a pattern is plain text");
  assert.deepEqual(await minutes({ ok: false }), [4, 2]);
  assert.deepEqual(await minutes({ actor: "discord:42" }), [3]);
  assert.deepEqual(await minutes({ actor: "agent" }), [2, 1]);
  assert.deepEqual(await minutes({ project: String(p._id) }), [1], "no entry of the other project");
  assert.deepEqual(await minutes({ project: "0".repeat(24) }), []);
  assert.deepEqual(await minutes({ from: at(2).toISOString(), to: at(4).toISOString() }), [3, 2]);
  assert.deepEqual(await minutes({ from: "2026-03-10T10:03:00+05:00", ok: false }), [4]);
});

test("pages do not overlap, also when entries share a time", async () => {
  const p = await newProject();
  for (let i = 0; i < 5; i++) await log(1, { project: p._id });
  const ids = [];
  for (const page of [1, 2, 3]) {
    const r = await list({ page, pageSize: 2, project: String(p._id) });
    assert.deepEqual([r.total, r.page, r.pageSize], [5, page, 2]);
    ids.push(...r.items.map((i) => i.id));
  }
  assert.equal(new Set(ids).size, 5);
});

test("says so when more entries match than can be paged", async () => {
  await AuditLog.collection.insertMany(Array.from({ length: MAX_ENTRIES + 5 }, (_, i) => ({ action: "x", ok: true, created_at: new Date(Date.UTC(2026, 0, 1) + i) })));
  const last = await list({ page: MAX_ENTRIES / 100, pageSize: 100 });
  assert.deepEqual([last.items.length, last.total, last.truncated], [100, MAX_ENTRIES, true]);
  assert.deepEqual((await list({ page: MAX_ENTRIES / 100 + 1, pageSize: 100 })).items, []);
});

test("secrets, local paths and session ids are not shown", async () => {
  const p = await newProject("C:/Users/someone/shop");
  const token = `ghp_${"a1".repeat(18)}`;
  const t = await addTask(p, `Fix ${token}`, [["2026-03-10T05:00:00Z", { to: "in_progress" }]]);
  await addCalls(p, `client ${token}`, "s-secret", [[at(1), true]]);
  await log(2, { project: p._id, task: t._id, action: `call ${token}`, code: `X ${token}`, actor: `discord:${token}`, session: "s-secret" });
  const text = JSON.stringify(await list());
  for (const hidden of [token, "someone", "s-secret"]) assert.ok(!text.includes(hidden), hidden);
});

test("bad params are refused", async () => {
  for (const bad of [{ page: 0 }, { pageSize: 101 }, { ok: "false" }, { action: { $ne: null } }, { actor: "" }, { project: "x" }, { from: "yesterday" }, { from: at(2).toISOString(), to: at(1).toISOString() }, { x: 1 }])
    await assert.rejects(list(bad), { code: "INVALID_PARAMS" });
});

test("only an enabled owner gets in", async () => {
  const add = (name, role, disabled) => User.create({ email: `${name}@example.com`, role, disabled });
  for (const who of [undefined, {}, await add("m", "member"), await add("v", "viewer"), await add("off", "owner", true)])
    await assert.rejects(listAudit({ actor: who }), { code: "FORBIDDEN" });
  await assert.rejects(listAudit(), { code: "FORBIDDEN" });
});

test("the project filter uses its index, without sorting in memory", async () => {
  const p = await newProject();
  const plan = JSON.stringify((await AuditLog.find({ project: p._id }).sort({ created_at: -1 }).explain("queryPlanner")).queryPlanner.winningPlan);
  assert.match(plan, /project_1_created_at_-1/);
  assert.doesNotMatch(plan, /"SORT"|COLLSCAN/);
});

test("the route is for owners and calls the handler", async () => {
  const [{ handler, ...route }] = routes;
  assert.deepEqual(route, { method: "GET", path: "/api/audit", role: "owner", numbers: ["page", "pageSize"], booleans: ["ok"], lists: [] });
  await log(1, {});
  await log(2, { ok: false });
  const params = { page: 1, pageSize: 5, ok: false };
  assert.equal((await handler({ projects: [], actor }, params)).total, 1);
  const member = await User.create({ email: "m@example.com", role: "member" });
  await assert.rejects(handler({ projects: [], actor: member }, params), { code: "FORBIDDEN" });
});
