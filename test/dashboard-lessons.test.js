import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { getLesson, listLessons, updateLesson } from "../src/dashboard/data/lessons.js";
import { routes } from "../src/dashboard/routes/lessons.js";
import { AuditLog, Lesson, LessonEvidence, User } from "../src/models/index.js";
import { recordLesson } from "../src/services/lessons.js";
import { startDashboard } from "./support/dashboard.mjs";
import { db } from "./support/harness.mjs";
import { addTask, newProject } from "./support/history.mjs";

before(db);
beforeEach(() => Promise.all([Lesson, LessonEvidence, AuditLog, User].map((m) => m.deleteMany({}))));

async function setup() {
  const [shop, other] = [await newProject("shop"), await newProject("other")];
  const task = (p, title) => addTask(p, title, [["2026-05-01T10:00:00Z", { to: "in_progress" }]]);
  const [a, b, c] = [await task(shop, "Cart"), await task(shop, "Login"), await task(other, "Else")];
  const add = (t, ref, text, more) => recordLesson(t, { source: "agent", ref, text, ...more });
  const { lesson: first } = await add(a, "1", "Run the seed before the tests", { files: ["db/seed.js"], note: "No rows" });
  await add(b, "1", "Run the seed before the tests");
  const { lesson: second } = await add(b, "2", "Sessions end after an hour", { source: "review" });
  await add(c, "1", "Other project lesson text");
  const actor = await User.create({ email: "o@example.com", role: "owner" });
  const ctx = { projects: [shop._id, other._id], actor };
  return { shop, other, a, b, first, second, add, actor, ctx, change: (l, revision, fields) => updateLesson(ctx, { id: String(l._id), revision, ...fields }) };
}

test("list: filters, search, sort and pages", async () => {
  const { shop, ctx } = await setup();
  const texts = async (params) => (await listLessons(ctx, params)).items.map((l) => l.text);
  assert.equal((await listLessons(ctx)).total, 3);
  assert.deepEqual(await texts({ project: String(shop._id), sort: "repeated" }), ["Run the seed before the tests", "Sessions end after an hour"]);
  assert.deepEqual(await texts({ kind: "review" }), ["Sessions end after an hour"]);
  assert.deepEqual(await texts({ q: "SEED.js" }), ["Run the seed before the tests"]);
  assert.deepEqual(await texts({ q: "l2" }), ["Sessions end after an hour"]);
  assert.deepEqual(await texts({ q: ".*" }), []);
  assert.deepEqual(await texts({ status: "archived" }), []);
  const page = await listLessons(ctx, { page: 2, pageSize: 2 });
  assert.deepEqual([page.items.length, page.total, page.truncated], [1, 3, false]);
  assert.equal((await listLessons({ ...ctx, projects: [shop._id] })).total, 2);
  for (const bad of [{ page: 0 }, { kind: "x" }, { q: { $ne: 1 } }, { x: 1 }]) await assert.rejects(listLessons(ctx, bad), { code: "INVALID_PARAMS" });
});

test("detail: evidence with its tasks", async () => {
  const { a, b, first, ctx, other } = await setup();
  const d = await getLesson(ctx, { id: String(first._id) });
  assert.deepEqual([d.number, d.repeats, d.files, d.project.name], [1, 2, ["db/seed.js"], "shop"]);
  assert.deepEqual(d.evidence.map((e) => [e.task.number, e.note, e.withdrawn]), [[b.number, null, false], [a.number, "No rows", false]]);
  await assert.rejects(getLesson({ ...ctx, projects: [other._id] }, { id: String(first._id) }), { code: "LESSON_NOT_FOUND" });
});

test("edit, archive and restore: kept in the history and the audit log", async () => {
  const { first, second, add, a, change, actor } = await setup();
  let d = await change(first, 0, { text: "Seed the database first, password=hunter22" });
  assert.ok(!d.text.includes("hunter22"));
  d = await change(first, 1, { text: "Seed the database first" });
  assert.deepEqual([d.revision, d.history[0].action, d.history[0].by, d.history[1].textBefore], [2, "edited", "o@example.com", "Run the seed before the tests"]);
  assert.equal((await add(a, "9", "Run the seed before the tests")).lesson.text, "Seed the database first", "the old wording still finds it");
  assert.equal((await add(a, "10", "seed the database first")).lesson.number, 1, "and so does the new one");
  assert.equal((await change(first, 2, { text: "Seed the database first" })).revision, 2, "nothing changed");
  await change(first, 2, { status: "archived" });
  assert.equal((await add(a, "11", "Seed the database first")).lesson.status, "archived");
  await assert.rejects(change(first, 2, { status: "active" }), { code: "LESSON_CHANGED" });
  assert.equal((await change(first, 3, { status: "active", text: "Seed the database before tests" })).status, "active");
  await assert.rejects(change(first, 4, { text: "Sessions end after an hour." }), { code: "LESSON_DUPLICATE" });
  await assert.rejects(change(first, 4, { text: "no" }), { code: "LESSON_INVALID" });
  await assert.rejects(change(first, 4, {}), { code: "INVALID_PARAMS" });
  const log = await AuditLog.find().sort({ _id: 1 }).lean();
  assert.deepEqual(log.map((l) => l.action.split(".")[1]), ["edit=L1", "edit=L1", "archive=L1", "edit=L1", "restore=L1"]);
  assert.ok(log.every((l) => l.actor === `dashboard:${actor._id}` && String(l.project) === String(first.project)));
  const both = await Promise.allSettled([change(second, 0, { status: "archived" }), change(second, 0, { text: "Sessions end after two hours" })]);
  assert.deepEqual(both.map((r) => r.status).sort(), ["fulfilled", "rejected"], "two owners at once");
});

test("the change and its audit entry are saved together", async (t) => {
  const { first, change } = await setup();
  t.mock.method(AuditLog, "insertMany", async () => { throw new Error("disk full"); });
  await assert.rejects(change(first, 0, { status: "archived" }), /disk full/);
  assert.equal((await Lesson.findById(first._id).lean()).status, "active");
});

test("over HTTP: owners only", async (t) => {
  const { shop, first } = await setup();
  const d = await startDashboard(t, { routes }), o = await d.signedIn("owner"), m = await d.signedIn("member", { projects: [shop._id] });
  const url = `/api/lessons/${first._id}`;
  assert.equal((await o.get("/api/lessons?status=active&page=1")).json.total, 3);
  assert.deepEqual([(await m.get("/api/lessons")).status, (await m.get(url)).status, (await m.send("PATCH", url, { revision: 0, status: "archived" })).status], [403, 403, 403]);
  assert.equal((await o.send("PATCH", url, { revision: 0, status: "archived" })).json.status, "archived");
  const stale = await o.send("PATCH", url, { revision: 0, status: "active" });
  assert.deepEqual([stale.status, stale.code], [409, "LESSON_CHANGED"]);
  assert.equal((await o.get(`/api/lessons/${"0".repeat(24)}`)).status, 404);
});
