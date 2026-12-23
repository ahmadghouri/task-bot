import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { MAX_ENTRIES, MAX_TEXT, MAX_WITH_CLOSING } from "../src/domain/memory.js";
import { planEntries, withState } from "../src/memory/plan.js";
import { sanitize } from "../src/memory/sanitize.js";
import { TaskMemory, TestRun } from "../src/models/index.js";
import { collectReport } from "../src/reports/collect.js";
import { periodFor } from "../src/reports/period.js";
import { git, makeRepo } from "./support/harness.mjs";

const stored = async (x) => TaskMemory.find({ task: (await x.tasks())[0]._id }).sort({ seq: 1 }).lean();
const save = (s, ...entries) => s.call("save_task_memory", { entries });

test("sanitize: secrets, personal data and code go, prose and short snippets stay", () => {
  const out = (t, max = 5000) => sanitize(t, max).text;
  for (const [text, secret] of [
    ["DB_PASSWORD=hunter2", "hunter2"], ["mail ali@client.com", "ali@"], ["card 4111 1111 1111 1111", "4111"], ["call +92 300 1234567", "1234567"], ["0300-1234567", "1234567"], ["cnic 35202-1234567-1", "1234567"],
    ["blob " + "Ab1".repeat(100), "Ab1Ab1"],
  ]) assert.ok(!out(text).includes(secret), text);
  const code = Array.from({ length: 8 }, (_, i) => `const v${i} = load(${i});`).join("\n");
  assert.equal(out("before\n```js\n" + code + "\n```\nafter"), "before\n[code hata diya: 8 lines]\nafter");
  assert.equal(out("before\n~~~\n" + code), "before\n[code hata diya: 8 lines]", "an unclosed fence too");
  assert.equal(out("before\n" + code + "\nafter"), "before\n[code hata diya: 8 lines]\nafter");
  assert.ok(!out("def f(x):\n    a = x\n    b = a\n    c = b\n    d = c\n    e = d\n    return e").includes("return"));
  const keep = "Plan:\n- return the page fast\n- use `npm test`\n1. import users; then export\n\n```\nnpm test\n```\ngit@github.com:x/demo.git react@18.2.0 commit 1234567 https://github.com/x/" + "a".repeat(210);
  assert.equal(out(keep), keep);
  assert.equal(out("x".repeat(50) + " y".repeat(3000), 100).length, 100);
});

test("rules: supersede, resolve, one next step, repeats, limits", () => {
  const seed = planEntries([], [{ kind: "bug", text: "crash" }, { kind: "decision", text: "use A" }, { kind: "next_step", text: "one" }]);
  assert.deepEqual(seed.map((e) => e.seq), [1, 2, 3]);
  const next = planEntries(seed, [{ kind: "fix", text: "guard", resolves: 1 }, { text: "use B", supersedes: 2 }, { kind: "next_step", text: "two" }, { kind: "next_step", text: "two" }]);
  assert.deepEqual(next.map((e) => [e.seq, e.kind, e.resolves ?? e.supersedes]), [[4, "fix", 1], [5, "decision", 2], [6, "next_step", 3]]);
  const all = [...seed, ...next];
  assert.deepEqual(withState(all).map((e) => e.state), ["resolved", "superseded", "superseded", "current", "current", "current"]);
  const closed = withState([...seed, ...planEntries(seed, [{ text: "not a bug", resolves: 1 }])]);
  assert.deepEqual([closed[0].state, closed[3].state], ["resolved", "closing_note"]);
  const bad = (input) => assert.throws(() => planEntries(all, [input]), { code: "MEMORY_INVALID" });
  [{ text: "x" }, { text: "x", resolves: 99 }, { text: "x", resolves: 1 }, { text: "x", supersedes: 2 }, { kind: "plan", text: "x", supersedes: 5 }, { text: "x", supersedes: 5, resolves: 4 }].forEach(bad);
  const full = Array.from({ length: MAX_ENTRIES }, (_, i) => ({ seq: i + 1, kind: "bug", text: "b" + i }));
  assert.throws(() => planEntries(full, [{ kind: "bug", text: "new" }]), { code: "MEMORY_FULL" });
  assert.equal(planEntries(full, [{ text: "done", resolves: 1 }]).length, 1, "a full memory can still be tidied");
  const closing = Array.from({ length: MAX_WITH_CLOSING }, (_, i) => ({ seq: i + 1, kind: "bug", text: "b" + i }));
  assert.throws(() => planEntries(closing, [{ text: "done", resolves: 1 }]), { code: "MEMORY_FULL" });
});

describe("memory", { concurrency: 2 }, () => {
test("start saves the requirements once, cleaned, with who and which commit", async (t) => {
  const x = makeRepo(t), s = await x.server({}, undefined, "codex-mcp-client");
  await s.start("Add login", { description: "Client wants login. API_KEY=abc123xyz, ask ali@client.com" });
  const [m, ...rest] = await stored(x);
  assert.equal(rest.length, 0);
  assert.equal(m.kind, "requirement");
  assert.match(m.text, /^Add login\n\nClient wants login[\s\S]*- one\n- two/);
  assert.ok(!/abc123xyz|ali@/.test(m.text));
  assert.deepEqual([m.agent, m.client, m.commit], ["Codex", "codex-mcp-client", git(x.dir, "rev-parse", "HEAD")]);
  assert.match(m.session, /^[0-9a-f-]{36}$/);
});
test("save, supersede and resolve; nothing is deleted; the handover shows what is current", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.start();
  const r = await save(s, { kind: "decision", text: "Use sessions" }, { kind: "bug", text: "Login loops TOKEN=abcdef" }, { kind: "root_cause", text: "Cookie path" });
  assert.deepEqual(r.data.saved.map((e) => e.id), [2, 3, 4]);
  assert.match(r.text, /secrets chhupa/);
  await save(s, { supersedes: 2, text: "Use JWT" }, { kind: "fix", resolves: 3, text: "Cookie path set" });
  assert.equal((await save(s, { resolves: 3, text: "again" })).code, "MEMORY_INVALID");
  assert.equal((await save(s, { kind: "plan", text: "ok" }, { resolves: 77, text: "bad" })).code, "MEMORY_INVALID");
  const all = await stored(x);
  assert.equal(all.length, 6, "all or nothing, and old entries stay");
  assert.equal(all[2].text, "Login loops TOKEN=[REDACTED]");
  const c = await s.call("get_task_context");
  assert.match(c.text, /Use JWT/);
  assert.ok(!/Use sessions|Login loops/.test(c.text));
  assert.deepEqual(c.data.memory.map((e) => e.id).sort(), [1, 4, 5, 6]);
  const history = await s.call("get_task_context", { kind: "bug" });
  assert.match(history.text, /Login loops[\s\S]*/);
  assert.deepEqual(history.data.memory.map((e) => [e.id, e.state, e.closed_by]), [[3, "resolved", 6]]);
});
test("strict inputs: unknown fields, long text and too many entries are refused", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.start();
  for (const entries of [[{ kind: "plan", text: "x", extra: 1 }], [{ kind: "nope", text: "x" }], [{ kind: "plan", text: "x".repeat(MAX_TEXT + 1) }], [], Array(11).fill({ kind: "plan", text: "x" })])
    assert.ok((await s.call("save_task_memory", { entries })).isError);
  assert.ok((await s.call("get_task_context", { nope: 1 })).isError);
  assert.equal((await stored(x)).length, 1);
});
test("two agents writing at once: every entry is kept with its own number", async (t) => {
  const x = makeRepo(t), [a, b] = await Promise.all([x.server(), x.server()]);
  await a.start();
  const r = await Promise.all(Array.from({ length: 10 }, (_, i) => save(i % 2 ? a : b, { kind: "pending", text: "p" + i })));
  for (const y of r) assert.ok(!y.isError, y.text);
  assert.deepEqual((await stored(x)).map((m) => m.seq), Array.from({ length: 11 }, (_, i) => i + 1));
});
test("a big memory still gives a handover of limited size", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.start();
  for (const kind of ["decision", "plan", "bug", "pending"]) await save(s, ...Array.from({ length: 10 }, (_, i) => ({ kind, text: `${kind} ${i} ` + "lafz ".repeat(380) })));
  const c = await s.call("get_task_context");
  assert.ok(c.text.length <= 20_000, String(c.text.length));
  assert.match(c.text, /aur \d+ purani/);
  assert.match(c.text, /pending 9/);
  assert.match(c.text, /Asal requirements/);
});
test("report_blocker: status, issue, Discord and memory through update_task", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.start();
  const r = await s.call("report_blocker", { reason: "API access nahi. API_KEY=abc123xyz", needs: "client se key" });
  assert.deepEqual([r.data.status, r.data.memory_id], ["blocked", 2]);
  assert.equal((await x.tasks())[0].status, "blocked");
  assert.equal(x.db().comments.length, 1);
  assert.match(x.db().comments[0], /\*\*Progress:\*\* API access nahi[\s\S]*Chahiye: client se key/);
  assert.match(x.db().discord.sent.at(-1).embeds[0].title, /Blocked/);
  assert.ok(!JSON.stringify([x.db(), await stored(x)]).includes("abc123xyz"));
  assert.match((await s.call("get_task_context")).text, /Rukawatein[\s\S]*M2/);
  await s.call("update_task", { note: "key mil gayi", status: "in_progress" });
  assert.match((await s.call("resume_task")).text, /rukawat M2 memory mein khuli hai/);
  await save(s, { resolves: 2, text: "key mil gayi" });
  assert.ok(!/rukawat M2/.test((await s.call("resume_task")).text));
  git(x.dir, "switch", "-q", "main");
  assert.equal((await s.call("report_blocker", { reason: "x" })).code, "NO_TASK");
});
test("report_tests never passes the gate and never counts as a bot run", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.start();
  x.commit("work.txt");
  const r = await s.call("report_tests", { results: [{ command: "npm test TOKEN=abcdef", passed: true, tests_passed: 50, note: "browser mein dekha" }] });
  assert.deepEqual([r.data.verified, r.data.source, r.data.commit], [false, "reported", git(x.dir, "rev-parse", "HEAD")]);
  assert.equal((await s.call("report_tests", { results: [{ command: "x", passed: true, tests_failed: 2 }] })).code, "INPUT_INVALID");
  const [task] = await x.tasks();
  const [run, ...others] = await TestRun.find({ task: task._id }).lean();
  assert.equal(others.length, 0);
  assert.deepEqual([run.source, run.command, run.check], ["reported", "npm test TOKEN=[REDACTED]", undefined]);

  const c = await s.call("get_task_context");
  assert.deepEqual([c.data.checks.length, c.data.reported_tests.length, c.data.reported_tests[0].verified], [0, 1, false]);
  assert.match(c.text, /bot ne NAHI chalaye/);

  assert.match((await s.call("finish_task", { summary: "s" })).text, /DRAFT[\s\S]*NOT RUN/);
  const [after] = await x.tasks();
  assert.deepEqual([after.tests_verified, after.status, x.db().prs[0].isDraft], [false, "in_progress", true]);
  assert.ok(!/browser mein|50/.test(x.db().prs[0].body));
  const report = await collectReport({ period: periodFor("daily", { zone: "UTC" }), projects: [task.project] });
  assert.deepEqual(report.projects[0].tests, { runs: 0, passed: 0, failed: 0, checks: [] });
});
test("a configured failing check still blocks after a passing report", async (t) => {
  const x = makeRepo(t), s = await x.server();
  x.configure({ checks: { test: "exit 1" } });
  await s.start();
  x.commit();
  await s.call("report_tests", { results: [{ command: "npm test", passed: true }] });
  assert.equal((await s.call("finish_task", { summary: "s" })).code, "TESTS_FAILED");
  const c = await s.call("get_task_context");
  assert.deepEqual(c.data.checks.map((r) => [r.source, r.passed, r.is_current]), [["project", false, true]]);
});
});
