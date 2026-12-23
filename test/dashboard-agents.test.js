import assert from "node:assert/strict";
import { before, test } from "node:test";
import { listAgents, listAgentSessions } from "../src/dashboard/data/agents.js";
import { routes } from "../src/dashboard/routes/agents.js";
import { AgentSession, AuditLog } from "../src/models/index.js";
import { db } from "./support/harness.mjs";
import { addCalls, addTask, newProject } from "./support/history.mjs";

process.env.REPORT_TIMEZONE = "Asia/Karachi"; // UTC+5
before(db);

const scope = (...p) => ({ projects: p.map((x) => x._id) });
const week = { from: "2026-03-09", to: "2026-03-15" };
const task = (p, title) => addTask(p, title, [["2026-03-10T05:00:00Z", { to: "in_progress" }]]);
const call = (p, session, at, over) => AuditLog.collection.insertOne({ project: p._id, action: "update_task", ok: true, session, created_at: new Date(at), ...over });

test("activity per agent: sessions, distinct tasks, calls, failures, last seen", async () => {
  const p = await newProject();
  const [a, b] = [await task(p, "A"), await task(p, "B")];
  await addCalls(p, "claude-code", "g1", [["2026-03-10T06:00:00Z", true], ["2026-03-10T06:01:00Z", false], ["2026-03-15T19:00:00Z", true]]); // the last one is outside
  await addCalls(p, "claude-code", "g2", [["2026-03-11T06:00:00Z", true]]);
  await addCalls(p, "codex", "g3", [["2026-03-12T06:00:00Z", true]]);
  for (const [s, t] of [["g1", a], ["g1", a], ["g2", a], ["g2", b]]) await call(p, s, "2026-03-10T07:00:00Z", { task: t._id });
  await call(p, undefined, "2026-03-12T07:00:00Z", { actor: "discord:1" }); // not an agent
  const r = await listAgents(scope(p), week);
  assert.deepEqual(r.items, [
    { agent: "codex", sessions: 1, tasks: 0, tool_calls: 1, failed_calls: 0, last_seen_at: "2026-03-12T06:00:00.000Z" },
    { agent: "claude-code", sessions: 2, tasks: 2, tool_calls: 7, failed_calls: 1, last_seen_at: "2026-03-11T06:00:00.000Z" },
  ]);
  assert.deepEqual([r.total, r.page, r.pageSize, r.truncated, r.token_usage], [2, 1, 20, false, null]);
  const s = await listAgentSessions(scope(p), week);
  assert.doesNotMatch(JSON.stringify([r, s]), /duration|elapsed|hours|_ms/, "no working time");
});
test("sessions: filter by agent, whitelisted fields, recent tasks", async () => {
  const p = await newProject("shop");
  const t = await task(p, "Fix C:\\Users\\someone\\x with token=abcd1234secret");
  await addCalls(p, "codex", "s1", [["2026-03-10T06:00:00Z", false]]);
  await call(p, "s1", "2026-03-10T07:00:00Z", { task: t._id });
  await AgentSession.updateOne({ _id: "s1" }, { $set: { host: "MY-PC", pid: 4242, project: p._id, ended_at: new Date("2026-03-10T08:00:00Z") } });
  await addCalls(p, "claude-code", "s2", [["2026-03-11T06:00:00Z", true]]);
  const r = await listAgentSessions(scope(p), { ...week, agent: "codex" });
  assert.equal(r.total, 1);
  const { recent_tasks, ...s } = r.items[0];
  assert.deepEqual(s, {
    id: "s1", agent: "codex", projects: [{ id: String(p._id), name: "shop" }], tasks: 1, tool_calls: 2, failed_calls: 1,
    first_call_at: "2026-03-10T06:00:00.000Z", last_seen_at: "2026-03-10T07:00:00.000Z", ended_at: "2026-03-10T08:00:00.000Z",
  });
  assert.deepEqual([recent_tasks.length, recent_tasks[0].id, recent_tasks[0].project_id, recent_tasks[0].status], [1, String(t._id), String(p._id), "in_progress"]);
  assert.doesNotMatch(JSON.stringify(r), /MY-PC|4242|someone|abcd1234/);
  assert.equal((await listAgentSessions(scope(p), { ...week, agent: ".*" })).total, 0, "a name, not a pattern");
});
test("pagination: newest first, no overlap, text numbers from a URL", async () => {
  const p = await newProject();
  for (let i = 0; i < 5; i++) await addCalls(p, `agent-${i}`, `p${i}`, [[`2026-03-1${i}T06:00:00Z`, true]]);
  const page = async (n) => (await listAgentSessions(scope(p), { ...week, page: String(n), pageSize: "2" })).items.map((s) => s.id);
  assert.deepEqual([await page(1), await page(2), await page(3), await page(4)], [["p4", "p3"], ["p2", "p1"], ["p0"], []]);
  const r = await listAgents(scope(p), { ...week, page: 2, pageSize: 2 });
  assert.deepEqual([r.items.map((a) => a.agent), r.total, r.page, r.pageSize], [["agent-2", "agent-1"], 5, 2, 2]);
});
test("a session shared by two projects shows only the caller's part", async () => {
  const [mine, other] = [await newProject("mine"), await newProject("hidden")];
  const [a, b] = [await task(mine, "Mine"), await task(other, "Hidden work")];
  await addCalls(mine, "codex", "both", [["2026-03-10T06:00:00Z", true]]);
  await addCalls(other, "codex", "both", [["2026-03-12T06:00:00Z", false]]);
  await addCalls(other, "secret-agent", "theirs", [["2026-03-12T06:00:00Z", true]]);
  await call(mine, "both", "2026-03-10T07:00:00Z", { task: a._id });
  await call(other, "both", "2026-03-12T07:00:00Z", { task: b._id });
  await AgentSession.updateOne({ _id: "both" }, { $set: { project: other._id, task: b._id, ended_at: new Date("2026-03-12T08:00:00Z") } });
  const r = await listAgentSessions(scope(mine), week);
  assert.equal(r.total, 1);
  const [s] = r.items;
  assert.deepEqual([s.tool_calls, s.failed_calls, s.tasks, s.last_seen_at, s.ended_at], [2, 0, 1, "2026-03-10T07:00:00.000Z", null]);
  assert.doesNotMatch(JSON.stringify([r, await listAgents(scope(mine), week)]), /hidden|secret-agent|2026-03-12T/i);
  assert.equal((await listAgentSessions(scope(mine, other), { ...week, agent: "codex" })).items[0].tool_calls, 4);
});
test("project filter narrows the allowed projects and never widens them", async () => {
  const [a, b, hidden] = [await newProject("a"), await newProject("b"), await newProject("hidden")];
  await addCalls(a, "codex", "n1", [["2026-03-10T06:00:00Z", true]]);
  await addCalls(b, "codex", "n1", [["2026-03-11T06:00:00Z", true]]);
  await addCalls(b, "claude-code", "n2", [["2026-03-12T06:00:00Z", true]]);
  await addCalls(hidden, "secret-agent", "n3", [["2026-03-12T06:00:00Z", true]]);
  await AgentSession.updateOne({ _id: "n1" }, { $set: { project: b._id, ended_at: new Date("2026-03-11T08:00:00Z") } });
  const only = { ...week, project: String(a._id).toUpperCase() };
  assert.deepEqual((await listAgents(scope(a, b), only)).items.map((r) => [r.agent, r.tool_calls]), [["codex", 1]]);
  const { items } = await listAgentSessions(scope(a, b), only);
  assert.deepEqual(items.map((s) => [s.id, s.tool_calls, s.projects.map((p) => p.name), s.ended_at]), [["n1", 1, ["a"], "2026-03-11T08:00:00.000Z"]]);
  for (const fn of [listAgents, listAgentSessions]) {
    assert.equal((await fn(scope(a, b), week)).total, 2, "no filter: every allowed project");
    const unseen = await fn(scope(a, b), { ...week, project: String(hidden._id) });
    assert.deepEqual([unseen.items, unseen.total], [[], 0]);
    assert.deepEqual(unseen, await fn(scope(a, b), { ...week, project: "f".repeat(24) }), "same as an unknown project");
    assert.equal((await fn(scope(), only)).total, 0);
  }
});
test("empty data, missing scope, bad params", async () => {
  const p = await newProject();
  for (const fn of [listAgents, listAgentSessions]) {
    for (const s of [scope(p), scope()]) {
      const r = await fn(s, week);
      assert.deepEqual([r.items, r.total, r.page, r.pageSize], [[], 0, 1, 20]);
    }
    for (const bad of [undefined, {}, { projects: "all" }]) await assert.rejects(fn(bad, week), { code: "SCOPE_MISSING" });
    for (const params of [{ page: 0 }, { page: "x" }, { pageSize: 101 }, { pageSize: 1.5 }, { agent: { $ne: "" } }, { project: "x" }, { project: { $ne: "" } }, { interval: "daily" }, { other: 1 }]) await assert.rejects(fn(scope(p), params), { code: "PARAMS_INVALID" }, JSON.stringify(params));
    await assert.rejects(fn(scope(p), { from: "2020-01-01" }), { code: "DATE_RANGE_TOO_LONG" });
  }
});
test("the call log is read through its index", async () => {
  await AuditLog.init();
  const project = { $in: [(await newProject())._id, (await newProject())._id] };
  const p = await AuditLog.find({ project, created_at: { $gte: new Date("2026-03-01") }, session: { $type: "string" } }).sort({ created_at: -1 }).explain("queryPlanner");
  const plan = JSON.stringify(p.queryPlanner.winningPlan);
  assert.match(plan, /project_1_created_at_-1/);
  assert.doesNotMatch(plan, /COLLSCAN|"stage":"SORT"/);
});
test("routes: viewer role, handlers take the caller and typed params", async () => {
  const p = await newProject();
  await addCalls(p, "codex", "r1", [["2026-03-10T06:00:00Z", true]]);
  await addCalls(p, "claude-code", "r2", [["2026-03-11T06:00:00Z", true]]);
  const caller = { ...scope(p), actor: { role: "viewer" } };
  for (const [path, field, value] of [["/api/agents", "agent", "codex"], ["/api/agent-sessions", "id", "r1"]]) {
    const route = routes.find((r) => r.method === "GET" && r.path === path && r.role === "viewer");
    assert.deepEqual(route.numbers, ["page", "pageSize"]);
    const r = await route.handler(caller, { ...week, page: 2, pageSize: 1 });
    assert.deepEqual([r.items[0][field], r.items.length, r.total, r.page], [value, 1, 2, 2]);
  }
  assert.equal(routes.length, 2);
});
