import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { listUsers, updateUser } from "../src/dashboard/data/users.js";
import { routes } from "../src/dashboard/routes/users.js";
import { AuditLog, User } from "../src/models/index.js";
import { db } from "./support/harness.mjs";
import { newProject } from "./support/history.mjs";

before(db);
beforeEach(async () => { await User.deleteMany({}); await AuditLog.deleteMany({}); });

const add = (name, role = "owner", more = {}) => User.create({ email: `${name}@example.com`, role, ...more });
const change = (actor, user, fields) => updateUser({ actor }, { id: String(user._id), ...fields });
const owners = () => User.countDocuments({ role: "owner", disabled: { $ne: true } });
const audit = async () => (await AuditLog.find().sort({ _id: 1 }).lean()).map((a) => [a.action, a.ok, a.actor]);

test("lists users by email, page by page, without secret fields", async () => {
  const actor = await add("b");
  const p = await newProject("shop");
  await add("a", "member", { projects: [p._id] });
  await add("c", "viewer", { disabled: true });
  await User.collection.updateMany({}, { $set: { password_hash: "HIDE-ME", sessions: ["HIDE-ME"] } });
  const all = await listUsers({ actor });
  assert.deepEqual(all.items.map((u) => [u.email, u.role, u.disabled]), [["a@example.com", "member", false], ["b@example.com", "owner", false], ["c@example.com", "viewer", true]]);
  assert.deepEqual(all.items[0].projects, [{ id: String(p._id), name: "shop" }]);
  assert.deepEqual(Object.keys(all.items[0]).sort(), ["created_at", "disabled", "email", "id", "projects", "role"]);
  assert.ok(!JSON.stringify([all, await change(actor, actor, { projects: [String(p._id)] })]).includes("HIDE-ME"));
  const second = await listUsers({ actor }, { page: 2, pageSize: 2 });
  assert.deepEqual([second.items.map((u) => u.email), second.total, second.page, second.pageSize], [["c@example.com"], 3, 2, 2]);
  assert.deepEqual((await listUsers({ actor }, { page: 9 })).items, []);
});

test("only an enabled owner gets in, whatever an old session document says", async () => {
  const owner = await add("owner");
  const gone = await add("gone");
  await User.updateOne({ _id: gone._id }, { role: "member" });
  const others = [undefined, {}, gone, await add("m", "member"), await add("v", "viewer"), await add("off", "owner", { disabled: true })];
  for (const actor of others) {
    await assert.rejects(listUsers({ actor }), { code: "FORBIDDEN" });
    await assert.rejects(change(actor, owner, { role: "viewer" }), { code: "FORBIDDEN" });
  }
  await assert.rejects(listUsers(), { code: "FORBIDDEN" });
  assert.deepEqual([await owners(), await audit()], [1, []]);
});

test("changes role, projects and disabled, with one audit entry for each", async () => {
  const actor = await add("owner");
  const u = await add("u", "viewer");
  const p = await newProject("shop");
  const id = String(p._id);
  const r = await change(actor, u, { role: "member", projects: [id, id], disabled: true });
  assert.deepEqual(r.changed.sort(), ["disabled", "projects", "role"]);
  assert.deepEqual([r.user.role, r.user.disabled, r.user.projects], ["member", true, [{ id, name: "shop" }]]);
  const saved = await User.findById(u._id).lean();
  assert.deepEqual([saved.role, saved.disabled, saved.projects.map(String)], ["member", true, [id]]);
  const by = `dashboard:${actor._id}`;
  const entries = [[`dashboard:user.role=member:${u._id}`, true, by], [`dashboard:user.disabled=true:${u._id}`, true, by], [`dashboard:user.projects=1:${u._id}`, true, by]];
  assert.deepEqual(await audit(), entries);
  assert.deepEqual((await change(actor, u, { role: "member", projects: [id], disabled: true })).changed, []);
  assert.deepEqual(await audit(), entries, "nothing changed, nothing logged");
  assert.deepEqual((await change(actor, u, { projects: [] })).user.projects, []);
});

test("bad params, unknown users and unknown projects change nothing", async () => {
  const actor = await add("owner");
  const u = await add("u", "viewer");
  const none = "0".repeat(24);
  for (const bad of [{}, { role: "admin" }, { disabled: "true" }, { projects: ["x"] }, { projects: [{ $ne: null }] }, { role: "member", email: "x@example.com" }, { id: { $ne: null }, role: "member" }])
    await assert.rejects(change(actor, u, bad), { code: "INVALID_PARAMS" });
  for (const bad of [{ page: 0 }, { pageSize: 101 }, { page: 1.5 }, { x: 1 }]) await assert.rejects(listUsers({ actor }, bad), { code: "INVALID_PARAMS" });
  await assert.rejects(updateUser({ actor }, { id: none, role: "member" }), { code: "USER_NOT_FOUND" });
  await assert.rejects(change(actor, u, { role: "member", projects: [none] }), { code: "PROJECT_NOT_FOUND" });
  assert.deepEqual([(await User.findById(u._id)).role, await audit()], ["viewer", []]);
});

test("the change and its audit entry are saved together or not at all", async (t) => {
  const actor = await add("owner");
  const u = await add("u", "viewer");
  t.mock.method(AuditLog, "insertMany", async () => { throw new Error("disk full"); });
  await assert.rejects(change(actor, u, { role: "member" }), /disk full/);
  assert.equal((await User.findById(u._id)).role, "viewer");
});

test("the last enabled owner stays", async () => {
  const actor = await add("owner");
  await add("off", "owner", { disabled: true });
  for (const fields of [{ role: "member" }, { disabled: true }, { role: "viewer", disabled: true }])
    await assert.rejects(change(actor, actor, fields), { code: "LAST_OWNER" });
  assert.deepEqual([await owners(), await audit()], [1, []]);
  const second = await add("second");
  await change(actor, actor, { role: "member" });
  assert.equal(await owners(), 1);
  await assert.rejects(change(second, second, { disabled: true }), { code: "LAST_OWNER" });
});

// Both start from the same snapshot, in which two owners exist.
for (const [name, target] of [["both leave", (a, b) => [a, b]], ["each removes the other", (a, b) => [b, a]]])
  test(`two changes at the same time leave one owner: ${name}`, async () => {
    for (let i = 0; i < 10; i++) {
      await User.deleteMany({});
      await AuditLog.deleteMany({});
      const [a, b] = [await add("a"), await add("b")];
      const [ta, tb] = target(a, b);
      const results = await Promise.allSettled([change(a, ta, { role: "member" }), change(b, tb, { disabled: true })]);
      const failed = results.filter((r) => r.status === "rejected").map((r) => r.reason.code);
      assert.deepEqual([await owners(), failed], [1, [name === "both leave" ? "LAST_OWNER" : "FORBIDDEN"]]);
      assert.equal((await audit()).length, 1);
    }
  });

test("the routes are for owners and call the handlers", async () => {
  assert.deepEqual(routes.map((r) => [r.method, r.path, r.role]), [["GET", "/api/users", "owner"], ["PATCH", "/api/users/:id", "owner"]]);
  const [list, patch] = routes.map((r) => r.handler);
  const actor = await add("owner");
  const member = await add("m", "member");
  const params = { id: String(member._id), role: "viewer" };
  await assert.rejects(list({ projects: [], actor: member }, { page: 1 }), { code: "FORBIDDEN" });
  await assert.rejects(patch({ projects: [], actor: member }, params), { code: "FORBIDDEN" });
  assert.equal((await patch({ projects: [], actor }, params)).user.role, "viewer");
  assert.deepEqual((await list({ projects: [], actor }, { page: 2, pageSize: 1 })).items.map((u) => u.email), ["owner@example.com"]);
});
