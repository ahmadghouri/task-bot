import assert from "node:assert/strict";
import { before, test } from "node:test";
import { routes } from "../src/dashboard/routes/incidents.js";
import { AuditLog, Incident, IncidentEvent, Task } from "../src/models/index.js";
import { startDashboard } from "./support/dashboard.mjs";
import { db } from "./support/harness.mjs";
import { addTask, newProject } from "./support/history.mjs";

before(db);
let n = 0;
const at = (minutes) => new Date(Date.now() - minutes * 60_000);
const add = (project, more = {}) => Incident.create({
  project, fingerprint: String(++n).padStart(64, "a"), type: "TypeError", message: "x is not a function", frames: ["src/a.js:3"], environments: ["production"], releases: ["v1"], count: 3, first_seen_at: at(60), last_seen_at: at(n), ...more,
});
const addReport = (incident, more = {}) => IncidentEvent.create({ project: incident.project, incident: incident._id, event_id: `event-${++n}-0000000000`, type: "TypeError", message: "x", stack: "TypeError: x\n    at f (src/a.js:3:1)", environment: "production", status: "processed", expires_at: at(-60), ...more });

test("list and detail show only allowed projects, filtered and without secrets or paths", async (t) => {
  const mine = await newProject("mine"), other = await newProject("other");
  const task = await addTask(mine, "Incident x", [[at(50), { to: "backlog" }]]);
  const foreign = await addTask(other, "hidden", [[at(50), { to: "backlog" }]]);
  const a = await add(mine._id, { task: task._id, previous_tasks: [foreign._id] });
  await add(mine._id, { state: "ignored", type: "RangeError", held_at: at(1) });
  const c = await add(other._id);
  for (let i = 0; i < 12; i++) await addReport(a, { message: i ? "x" : "newest mongodb://root:hunter22@db/x C:\\Users\\someone\\a.js", created_at: at(i) });
  const d = await startDashboard(t, { routes });
  const b = await d.signedIn("viewer", { projects: [mine._id] });
  const list = async (q = "") => (await b.get(`/api/incidents${q}`)).json;
  const all = await list();
  assert.deepEqual([all.total, all.items.map((i) => i.type), all.connected], [2, ["TypeError", "RangeError"], false]);
  assert.deepEqual([all.items[0].task.number, all.items[0].count, all.items[0].code, all.items[0].held, all.items[1].held], [task.number, 3, "src/a.js:3", false, true]);
  assert.deepEqual([(await list("?state=ignored")).total, (await list("?q=range")).total, (await list("?q=src/a")).total, (await list("?q=.*")).total, (await list(`?project=${other._id}`)).total], [1, 1, 2, 0, 0]);
  for (const q of ["?state=nope", "?page=0", "?x=1", "?q="]) assert.equal((await b.get(`/api/incidents${q}`)).status, 400, q);

  const one = await b.get(`/api/incidents/${a._id}`);
  assert.deepEqual([one.status, one.json.reports.length, one.json.previous_tasks, one.json.reports[1].stack], [200, 10, [], "TypeError: x\n    at f (src/a.js:3:1)"]);
  assert.ok(!/hunter22|someone|hidden/.test(one.text), one.text);
  for (const id of [c._id, "0".repeat(24), "nope"]) assert.deepEqual([(await b.get(`/api/incidents/${id}`)).status, (await b.get(`/api/incidents/${id}`)).code], [404, "INCIDENT_NOT_FOUND"]);
  assert.equal((await b.send("PATCH", `/api/incidents/${a._id}`, { action: "ignore" })).status, 403);
});

test("the owner resolves, ignores and reopens; each change is logged and a stale one refused", async (t) => {
  const project = await newProject("shop");
  const done = await addTask(project, "Incident y", [[at(50), { to: "merged" }]]);
  const { _id } = await add(project._id, { task: done._id });
  const b = await (await startDashboard(t, { routes })).signedIn("owner");
  const act = async (action) => (await b.send("PATCH", `/api/incidents/${_id}`, { action })).status;
  const now = () => Incident.findById(_id).lean();
  assert.deepEqual([await act("reopen"), await act("delete"), await act("resolve")], [409, 400, 200]);
  assert.deepEqual([(await now()).state, (await now()).resolved_how, Boolean((await now()).resolved_at)], ["resolved", "owner", true]);
  assert.deepEqual([await act("resolve"), await act("ignore")], [409, 200]);
  assert.deepEqual([(await now()).state, (await now()).resolved_at], ["ignored", undefined]);
  assert.equal(await act("reopen"), 200);
  const open = await now();
  assert.deepEqual([open.state, open.task, open.previous_tasks.map(String), open.round], ["open", undefined, [String(done._id)], 1], "the next report makes a new ticket");
  const working = await addTask(project, "Incident z", [[at(50), { to: "in_progress" }]]);
  await Incident.updateOne({ _id }, { task: working._id, state: "ignored" });
  await act("reopen");
  assert.equal(String((await now()).task), String(working._id), "a running ticket stays");
  assert.equal((await Task.findById(working._id)).status, "in_progress");
  const log = await AuditLog.find({ action: /^dashboard:incident\./, project: project._id }).sort({ _id: 1 }).lean();
  assert.deepEqual(log.map((l) => [l.action, l.actor]), ["resolve", "ignore", "reopen", "reopen"].map((a) => [`dashboard:incident.${a}:${_id}`, `dashboard:${b.user.id}`]));
});
