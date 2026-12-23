import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, test } from "node:test";
import { BotError } from "../src/errors.js";
import { AgentRun, AuditLog, Runner, Task } from "../src/models/index.js";
import { clearRun } from "../src/runner/approval.js";
import { runnerAvailable } from "../src/runner/available.js";
import { isSensitive } from "../src/runner/inspect.js";
import { createRunner } from "../src/runner/loop.js";
import { recoverRun } from "../src/runner/recover.js";
import { stopRun } from "../src/services/runs.js";
import { git } from "./support/harness.mjs";
import { claimed, done, owner, setup, until, wipe } from "./support/runs.mjs";
import { commitIn } from "./support/tasks.mjs";

beforeEach(wipe);
const FAST = { pollMs: 50, beatMs: 50, leaseMs: 10_000, graceMs: 500, saveMs: 20_000, log: () => {} };
const runnerFor = (s, over) => createRunner(s.deps, { ...FAST, ...over });
// A runner that looks for work once and closes; only one may live on a PC.
const once = async (s) => { const r = runnerFor(s); try { return await r.round(); } finally { await r.stop(); } };

// A stand-in agent that works until it is told to stop.
const working = (s, more = () => {}) => {
  s.deps.runAgent = (o) => new Promise((resolve) => {
    s.calls.started++;
    o.onStart({ pid: 2 ** 30, startedAt: "then" });
    o.signal.addEventListener("abort", () => resolve(done({ reason: "stopped", exitCode: null })));
    more(o);
  });
};

test("a run: claim, work, result for review; nothing is committed", async (t) => {
  const s = await setup(t);
  commitIn(s.dir, "package.json", "{}");
  commitIn(s.dir, "old.txt");
  fs.mkdirSync(path.join(s.dir, "ignored"));
  fs.writeFileSync(path.join(s.dir, "ignored", "x"), "1");
  await s.approved();
  const head = git(s.dir, "rev-parse", "HEAD");
  s.deps.runAgent = async (o) => {
    s.calls.last = o;
    o.onStart({ pid: 2 ** 30, startedAt: "then" });
    fs.writeFileSync(path.join(s.dir, "a.txt"), "changed");
    fs.writeFileSync(path.join(s.dir, "package.json"), '{"scripts":{}}');
    fs.mkdirSync(path.join(s.dir, ".github"));
    fs.writeFileSync(path.join(s.dir, ".github", "ci.yml"), "x");
    fs.writeFileSync(path.join(s.dir, "ignored", "x"), "changed");
    fs.rmSync(path.join(s.dir, "old.txt"));
    return done({ summary: "token=abcdef123456 done\u001b[2J", costUsd: 2.5 });
  };
  assert.equal(await once(s), true);
  const run = await s.run();
  assert.deepEqual([run.state, run.live, run.slot, run.leases, run.pid], ["needs_review", false, undefined, undefined, 2 ** 30]);
  assert.deepEqual(run.result.files, [".github/ci.yml", "a.txt", "ignored/x", "old.txt", "package.json"]);
  assert.deepEqual(run.result.sensitive, [".github/ci.yml", "package.json"]);
  assert.deepEqual(run.result.hidden, ["ignored/x"]);
  assert.doesNotMatch(run.result.summary, /abcdef123456|\u001b/);
  assert.match(run.result.notes.join(), /Kharcha/);
  assert.equal(s.calls.last.prompt, run.prompt);
  assert.equal(s.calls.last.timeoutMs, 5 * 60_000);
  assert.deepEqual(s.calls.claimed, [[String(s.task._id), `run:${run._id}`]]);
  assert.deepEqual(s.calls.released, s.calls.claimed);
  assert.equal(git(s.dir, "rev-parse", "HEAD"), head);
  assert.equal((await Task.findById(s.task._id)).status, "in_progress");
  assert.deepEqual((await AuditLog.find().sort({ created_at: 1 }).lean()).map((a) => a.action), ["run_approve", "run_start", "run_finish"]);
  assert.equal(await once(s), false, "it never runs twice");
});

test("nothing starts without approval, or when anything changed after it", async (t) => {
  const s = await setup(t);
  const run = await s.request();
  assert.equal(await once(s), false);
  await s.approve(run);
  commitIn(s.dir, "late.txt");
  assert.equal(await once(s), false);
  assert.deepEqual([(await s.run()).state, (await s.run()).code], ["expired", "PLAN_CHANGED"]);

  await s.approved();
  fs.writeFileSync(path.join(s.dir, "wip"), "1");
  await once(s);
  assert.equal((await s.run()).code, "DIRTY_TREE");
  fs.rmSync(path.join(s.dir, "wip"));

  await s.approved();
  s.config.confinementVerified = false;
  await assert.rejects(once(s), { code: "CONFINEMENT_NOT_VERIFIED" });
  await assert.rejects(runnerFor(s).start(), { code: "CONFINEMENT_NOT_VERIFIED" });
  assert.equal(s.calls.started, 0);
});

test("a task whose dependency is not merged cannot run", async (t) => {
  const s = await setup(t);
  const { _id, ...copy } = s.task;
  const needed = await Task.create({ ...copy, number: 2, issue: 2, title_key: "needed", branch: "feat/2-needed", worktree: undefined });
  await Task.updateOne({ _id: s.task._id }, { $set: { depends_on: [needed._id] } });
  await assert.rejects(s.request(), (e) => e.code === "DEPENDENCY_OPEN" && e.message.includes("TB-2 (in_progress)"));
  await Task.updateOne({ _id: needed._id }, { $set: { status: "merged", active: false } });
  await s.request();
});
test("a task another agent holds waits; the approval stays valid", async (t) => {
  const s = await setup(t);
  await s.approved();
  const claim = s.deps.claimTask;
  s.deps.claimTask = async () => claimed();
  assert.equal(await once(s), false);
  assert.deepEqual([(await s.run()).state, (await s.run()).waiting], ["approved", "CLAIMED"]);
  assert.deepEqual(s.calls.released, [], "a claim that is not ours is not released");
  s.deps.claimTask = claim;
  assert.equal(await once(s), true);
  assert.equal((await s.run()).state, "needs_review");
});

test("how it ended decides the state", async (t) => {
  const s = await setup(t);
  for (const [end, state, code] of [
    [{ exitCode: 1 }, "failed", "AGENT_FAILED"],
    [{ exitCode: 0, isError: true }, "failed", "AGENT_FAILED"],
    [{ exitCode: 0, isError: null }, "failed", "NO_RESULT"],
    [{ reason: "timed_out", exitCode: null }, "timed_out", "TIME_LIMIT"],
    [{ reason: "failed_to_start", exitCode: null, turns: null, costUsd: null, summary: null }, "failed", "START_FAILED"],
  ]) {
    await s.approved();
    s.deps.runAgent = async () => done(end);
    await once(s);
    const run = await s.run();
    assert.deepEqual([run.state, run.code], [state, code]);
    assert.ok(!("turns" in run.result) || run.result.turns === 2);
  }
  await s.approved();
  s.deps.runAgent = async (o) => { o.onStart({ pid: 2 ** 30, startedAt: "x" }); throw new Error("broken"); };
  await once(s);
  assert.deepEqual([(await s.run()).state, (await s.run()).code], ["failed", "RUNNER_ERROR"]);
});

test("stop_run, Ctrl+C and switching the config off each end a running agent", async (t) => {
  for (const [code, act] of [
    ["STOP_REQUESTED", async (s) => assert.equal((await stopRun((await s.run())._id, {})).state, "stopped")],
    ["RUNNER_CLOSED", (s, r) => r.stop()],
    ["RUNNER_OFF", (s) => { s.config.enabled = false; }],
  ]) {
    const s = await setup(t), r = runnerFor(s);
    await s.approved();
    working(s, () => fs.writeFileSync(path.join(s.dir, "half.txt"), "1"));
    const round = r.round();
    await until(async () => (await s.run()).pid);
    await act(s, r);
    await round;
    await r.stop();
    const run = await s.run();
    assert.deepEqual([run.state, run.code, run.result.files], ["stopped", code, ["half.txt"]]);
    assert.equal(s.calls.released.length, 1);
  }
});

test("an agent that ignores the stop is killed by the runner", async (t) => {
  const s = await setup(t), r = runnerFor(s);
  await s.approved();
  let alive = true;
  s.deps.runAgent = (o) => { o.onStart({ pid: 2 ** 30, startedAt: "x" }); return new Promise(() => {}); };
  s.deps.processMatches = async () => alive;
  s.deps.killTree = async (pid) => { s.calls.killed.push(pid); alive = false; };
  const round = r.round();
  await until(async () => (await s.run()).pid);
  await stopRun((await s.run())._id, {});
  await round;
  assert.deepEqual([(await s.run()).state, s.calls.killed], ["stopped", [2 ** 30]]);
});

test("an agent that cannot be ended keeps its run, its slot and its claim", async (t) => {
  const s = await setup(t);
  await s.approved();
  s.deps.runAgent = async (o) => { await o.onStart({ pid: 2 ** 30, startedAt: new Date() }); throw new BotError("RUNNER_KILL_FAILED", "still there"); };
  s.deps.processMatches = async () => null;
  await assert.rejects(once(s), { code: "AGENT_ALIVE" });
  const run = await s.run();
  assert.deepEqual([run.state, run.slot, s.calls.released], ["running", 1, []]);
  assert.ok(run.pid_started_at instanceof Date);
  await AgentRun.updateOne({ _id: run._id }, { $set: { "leases.run.until": new Date(0) } });
  await once(s);
  assert.deepEqual([(await s.run()).state, s.calls.renewed, s.calls.released], ["running", [`run:${run._id}`], []]);
  s.deps.processMatches = async () => false;
  await once(s);
  assert.deepEqual([(await s.run()).state, s.calls.released.length], ["interrupted", 1]);
});

test("database lost mid-run: the agent is ended before the lease runs out, the result is saved later", async (t) => {
  const s = await setup(t), r = runnerFor(s, { leaseMs: 1500 });
  await s.approved();
  let broken = false;
  const real = AgentRun.findOneAndUpdate;
  t.mock.method(AgentRun, "findOneAndUpdate", function (...a) {
    if (broken) throw new Error("database is away");
    return real.apply(this, a);
  });
  let endedAt;
  working(s, (o) => o.signal.addEventListener("abort", () => { endedAt = Date.now(); }));
  const round = r.round();
  await until(async () => (await s.run()).pid);
  broken = true;
  const lost = Date.now();
  await until(() => endedAt);
  assert.ok(endedAt - lost < 1500, `${endedAt - lost}`);
  await new Promise((f) => setTimeout(f, 200));
  broken = false;
  await round;
  assert.deepEqual([(await s.run()).state, (await s.run()).code], ["interrupted", "DB_LOST"]);
});

test("a changed .git file fails the run and git is not used there", async (t) => {
  const s = await setup(t);
  await s.approved();
  s.deps.runAgent = async () => { fs.writeFileSync(path.join(s.dir, ".git"), "gitdir: elsewhere", { flag: "r+" }); fs.writeFileSync(path.join(s.dir, "n.txt"), "1"); return done(); };
  await once(s);
  const run = await s.run();
  assert.deepEqual([run.state, run.code, run.result.files], ["failed", "GIT_FILE_CHANGED", ["n.txt"]]);
  assert.match(run.result.notes.join(), /git command na chalao/);
});

test("changed repo hooks, a new commit and a link to outside are reported", async (t) => {
  const s = await setup(t);
  await s.approved();
  s.deps.runAgent = async () => { fs.writeFileSync(path.join(s.x.dir, ".git", "hooks", "post-checkout"), "x"); fs.symlinkSync(s.x.dir, path.join(s.dir, "out"), "junction"); return done(); };
  await once(s);
  assert.match((await s.run()).result.notes.join(), /hooks run ke dauran badle[\s\S]*links hain: out/);
  fs.unlinkSync(path.join(s.dir, "out"));
  await s.approved();
  s.deps.runAgent = async () => { commitIn(s.dir, "c.txt"); return done(); };
  await once(s);
  assert.match((await s.run()).result.notes.join(), /naya commit/);
  for (const f of [".claude/settings.json", "sub/package.json", ".mcp.json", ".husky/pre-commit", ".gitattributes", "node_modules/x/i.js", "vite.config.ts", ".ENV", "CLAUDE.local.md"]) assert.ok(isSensitive(f), f);
  for (const f of ["src/index.js", "docs/github.md"]) assert.ok(!isSensitive(f), f);
});

// The state a killed runner leaves: running, lease over.
async function crashed(s, set = {}) {
  await s.approved();
  working(s);
  const r = runnerFor(s, { beatMs: 60_000 }), round = r.round();
  await until(async () => (await s.run()).pid);
  await AgentRun.updateOne({ _id: (await s.run())._id }, { $set: { "leases.run.owner": "dead runner", "leases.run.until": new Date(0), ...set } });
  await r.stop(); // its own late result must not overwrite anything
  await round;
  assert.equal((await s.run()).state, "running");
  return s.run();
}

test("after a crash: our own process is killed, the run is interrupted and never restarted", async (t) => {
  const s = await setup(t), child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  const gone = new Promise((r) => child.once("exit", r));
  t.after(() => child.kill("SIGKILL"));
  await crashed(s, { pid: child.pid });
  fs.writeFileSync(path.join(s.dir, "half.txt"), "1");
  s.deps.processMatches = async ({ pid, startedAt, command }) => {
    assert.deepEqual([pid, startedAt, command], [child.pid, "then", process.execPath]);
    return child.exitCode === null && child.signalCode === null;
  };
  s.deps.killTree = async (pid) => { assert.equal(pid, child.pid); child.kill("SIGKILL"); };
  const started = s.calls.started;
  assert.equal(await once(s), false);
  await gone;
  const run = await s.run();
  assert.deepEqual([run.state, run.code, run.result.files, run.slot], ["interrupted", "RUNNER_DIED", ["half.txt"], undefined]);
  await once(s);
  assert.equal(s.calls.started, started);
  assert.deepEqual(s.calls.released.at(-1), [String(s.task._id), `run:${run._id}`]);
});

test("after a crash: a reused PID is never killed", async (t) => {
  const s = await setup(t);
  await crashed(s);
  await once(s);
  assert.deepEqual([(await s.run()).state, s.calls.killed], ["interrupted", []]);
});

test("after a crash: an unclear process keeps the task blocked until the owner clears it", async (t) => {
  const s = await setup(t), run = await crashed(s);
  s.deps.processMatches = async () => null;
  await once(s);
  assert.match((await s.run()).attention, /Task Manager/);
  const stopped = await stopRun(run._id, { recover: (r) => recoverRun(r, s.deps) });
  assert.deepEqual([stopped.state, stopped.stop_requested, s.calls.killed], ["running", true, []]);
  await assert.rejects(s.request(), { code: "RUN_EXISTS" });
  const other = await setup(t);
  other.deps.processMatches = s.deps.processMatches;
  await other.approved();
  assert.equal(await once(other), false, "the slot stays taken");

  await assert.rejects(clearRun(String(run._id), owner(undefined, { interactive: false }), s.deps), { code: "NOT_INTERACTIVE" });
  await assert.rejects(clearRun(String(run._id), owner(() => ""), s.deps), { code: "NOT_APPROVED" });
  await clearRun(String(run._id), owner(), s.deps);
  assert.deepEqual([(await s.run()).state, (await s.run()).code], ["stopped", "CLEARED_BY_OWNER"]);
  assert.equal(await once(other), true);
});

test("crash details: no process was started, its PID was not saved, or it ran on another PC", async (t) => {
  const s = await setup(t);
  const unset = (f) => AgentRun.updateOne({ state: "running" }, { $unset: f });
  await crashed(s);
  await unset({ pid: 1 });
  await once(s);
  assert.equal((await s.run()).state, "running");
  await unset({ spawned_at: 1 });
  await once(s);
  assert.equal((await s.run()).state, "interrupted");

  const run = await crashed(s, { host: "another-pc" });
  assert.equal((await stopRun(run._id, { waitMs: 0, recover: (r) => recoverRun(r, s.deps) })).state, "running");
  assert.match((await s.run()).attention, /another-pc/);
});

test("stop_run ends a run whose runner is gone, without a runner", async (t) => {
  const s = await setup(t), run = await crashed(s);
  const r = await stopRun(run._id, { recover: (x) => recoverRun(x, s.deps) });
  assert.deepEqual([r.state, r.code], ["stopped", "RUNNER_DIED"]);
});

test("a slow runner that lost its lease ends its agent and writes nothing", async (t) => {
  const s = await setup(t), r = runnerFor(s);
  await s.approved();
  working(s);
  const round = r.round();
  await until(async () => (await s.run()).pid);
  await AgentRun.updateOne({ state: "running" }, { $set: { "leases.run.owner": "someone" } });
  await round;
  assert.deepEqual([(await s.run()).state, (await s.run()).leases.run.owner], ["running", "someone"]);
});

test("losing the claim ends the agent", async (t) => {
  const s = await setup(t);
  await s.approved();
  working(s);
  s.deps.renewClaims = async () => claimed();
  await once(s);
  assert.deepEqual([(await s.run()).state, (await s.run()).code], ["interrupted", "CLAIM_LOST"]);
});

test("start and stop: one runner per PC, available only while it lives", async (t) => {
  const s = await setup(t), r = runnerFor(s);
  const main = r.start();
  await until(() => Runner.exists({}));
  assert.equal((await runnerAvailable(s.project, s.deps)).available, true);
  await assert.rejects(runnerFor(s).start(), { code: "RUNNER_EXISTS" });
  await s.approved();
  await until(async () => (await s.run()).state === "needs_review");
  await r.stop();
  await main;
  assert.equal((await runnerAvailable(s.project, s.deps)).code, "RUNNER_NOT_RUNNING");
  await Runner.updateOne({ _id: os.hostname() }, { $set: { pid: 2 ** 30, instance: "crashed", last_seen_at: new Date() } });
  const next = runnerFor(s), again = next.start(); // the old process is dead, so no waiting
  await until(() => Runner.exists({ pid: process.pid }));
  await next.stop();
  await again;
});
