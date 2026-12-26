import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, test } from "node:test";
import { AgentRun, AuditLog, Runner, Task } from "../src/models/index.js";
import { FRESH_MS, runnerAvailable } from "../src/runner/available.js";
import { buildPlan } from "../src/runner/plan.js";
import { buildPrompt } from "../src/runner/prompt.js";
import { consumeApproval, expireRuns, saveApproval, stopRun } from "../src/services/runs.js";
import * as tools from "../src/tools/runs.js";
import os from "node:os";
import { BOT, git } from "./support/harness.mjs";
import { owner, setup, wipe } from "./support/runs.mjs";
import { commitIn } from "./support/tasks.mjs";

beforeEach(wipe);
const plan = (s) => buildPlan({ task: s.task._id, project: s.project._id }, s.deps);

test("every owner condition is needed", async (t) => {
  const s = await setup(t);
  for (const [change, code] of [
    [{ enabled: false }, "RUNNER_OFF"], [{ enabled: "true" }, "RUNNER_OFF"],
    [{ confinementVerified: undefined }, "CONFINEMENT_NOT_VERIFIED"], [{ confinementVerified: "yes" }, "CONFINEMENT_NOT_VERIFIED"],
    [{ maxCostUsd: undefined }, "NO_COST_LIMIT"], [{ maxCostUsd: 0 }, "NO_COST_LIMIT"], [{ maxCostUsd: Infinity }, "NO_COST_LIMIT"], [{ maxCostUsd: "5" }, "NO_COST_LIMIT"],
    [{ maxMinutes: 31 }, "RUNNER_CONFIG_INVALID"], [{ maxMinutes: 0 }, "RUNNER_CONFIG_INVALID"],
    [{ projects: [] }, "PROJECT_NOT_ALLOWED"],
  ]) {
    const before = { ...s.config };
    Object.assign(s.config, change);
    await assert.rejects(s.request(), { code }, JSON.stringify(change));
    assert.equal((await runnerAvailable(s.project, s.deps)).code, code);
    Object.assign(s.config, before);
  }
  assert.equal(await AgentRun.countDocuments(), 0);
  delete s.config.maxMinutes;
  assert.equal((await plan(s)).limits.maxMinutes, 30);
});

test("only a clean, registered worktree of the task is accepted", async (t) => {
  const s = await setup(t);
  const as = async (set, code) => {
    await Task.updateOne({ _id: s.task._id }, { $set: set });
    await assert.rejects(plan(s), { code }, JSON.stringify(set));
    await Task.updateOne({ _id: s.task._id }, { $set: { worktree: s.task.worktree, status: "in_progress", branch: s.task.branch } });
  };
  await as({ worktree: s.x.dir }, "WORKTREE_REQUIRED");
  await as({ worktree: `${s.dir}/../../work` }, "WORKTREE_REQUIRED");
  await as({ worktree: path.join(s.x.box, "work-worktrees", "2-other"), branch: "feat/2-other" }, "WORKTREE_REQUIRED");
  for (const status of ["planning", "testing", "review", "blocked"]) await as({ status }, "TASK_NOT_READY");

  // a link in place of the folder, leading to the main tree
  const link = path.join(s.x.box, "work-worktrees", "3-link");
  fs.symlinkSync(s.x.dir, link, "junction");
  await as({ worktree: link, branch: "feat/3-link" }, "WORKTREE_REQUIRED");
  fs.unlinkSync(link);

  fs.writeFileSync(path.join(s.dir, "wip"), "1");
  await as({}, "DIRTY_TREE");
  fs.rmSync(path.join(s.dir, "wip"));
  fs.mkdirSync(path.join(s.dir, "ignored"));
  fs.symlinkSync(s.x.dir, path.join(s.dir, "ignored", "out"), "junction");
  await as({}, "LINK_OUTSIDE");
  fs.unlinkSync(path.join(s.dir, "ignored", "out"));
  assert.equal((await plan(s)).hash, (await plan(s)).hash, "the same state gives the same hash");

  s.config.projects[0].path = (await setup(t)).x.dir;
  await as({}, "RUNNER_CONFIG_INVALID");
});

test("the prompt is the template and the task, without hidden characters or secrets", () => {
  const p = buildPrompt({ number: 7, title: "Fix\u202e it\u001b[2J", description: "pass\u200bword: x\ntoken=abcdef123456", checklist: ["a", "b"], checklist_done: ["a"] });
  assert.match(p, /TB-7: Fix it\[2J\n/);
  assert.match(p, /- \[x\] a\n- \[ \] b/);
  assert.doesNotMatch(p, /abcdef123456|[\u200b\u202e\u001b]/);
  assert.throws(() => buildPrompt({ number: 1, title: "x", description: "y".repeat(20_001) }), { code: "PROMPT_TOO_LONG" });
});

test("one live run per task; an expired request makes room", async (t) => {
  const s = await setup(t);
  const all = await Promise.allSettled([s.request(), s.request(), s.request()]);
  assert.deepEqual(all.filter((r) => r.status === "rejected").map((r) => r.reason.code), ["RUN_EXISTS", "RUN_EXISTS"]);
  await AgentRun.updateMany({}, { $set: { expires_at: new Date(0) } });
  assert.equal((await s.request()).state, "awaiting_approval");
  assert.equal(await AgentRun.countDocuments({ state: "expired", live: false }), 1);
});

test("approval: the owner sees everything, types the code, and it works once", async (t) => {
  const s = await setup(t);
  fs.writeFileSync(path.join(s.dir, ".env"), "SECRET=1");
  const run = await s.request();
  for (const io of [owner(undefined, { interactive: false }), owner(undefined, { env: { CLAUDE_CODE_CHILD_SESSION: "1" } })]) await assert.rejects(s.approve(run, io), { code: "NOT_INTERACTIVE" });
  for (const answer of [() => "", () => "yes", () => undefined]) await assert.rejects(s.approve(run, owner(answer)), { code: "NOT_APPROVED" });
  assert.equal((await s.run()).state, "awaiting_approval");

  const io = owner();
  await s.approve(run, io);
  const saved = await s.run();
  for (const part of [saved.prompt, saved.head, "$2", "5 minute", "--fake-agent", ".env", "TB-1 Demo"]) assert.ok(io.shown.includes(part), part);
  assert.equal(saved.state, "approved");
  assert.ok(saved.expires_at - Date.now() <= 30 * 60_000);
  assert.equal(await AuditLog.countDocuments({ action: "run_approve", actor: "owner:terminal" }), 1);
  await assert.rejects(s.approve(run), { code: "RUN_NOT_WAITING" });
});

test("nothing is approved when the plan changes while the owner reads, or the request ended", async (t) => {
  const s = await setup(t), run = await s.request();
  await assert.rejects(s.approve(run, owner((code) => { commitIn(s.dir, "late.txt"); return code; })), { code: "PLAN_CHANGED" });
  await assert.rejects(s.approve(run, owner(async (code) => { await stopRun(run._id, {}); return code; })), { code: "RUN_NOT_WAITING" });
  assert.equal((await s.run()).state, "stopped");
});

test("each part of the plan changes the hash", async (t) => {
  const s = await setup(t);
  const first = (await plan(s)).hash;
  const seen = new Set([first]);
  const differs = async (what) => { const { hash } = await plan(s); assert.ok(!seen.has(hash), what); seen.add(hash); };
  s.config.maxCostUsd = 3; await differs("money");
  s.config.maxMinutes = 6; await differs("time");
  const build = s.deps.buildCommand;
  s.deps.buildCommand = (...a) => ({ ...build(...a), args: ["other"] }); await differs("arguments");
  s.deps.buildCommand = (...a) => ({ ...build(...a), command: path.join(os.tmpdir(), "other.exe") }); await differs("program");
  s.deps.buildCommand = build;
  commitIn(s.dir, "b.txt"); await differs("commit");
  await Task.updateOne({ _id: s.task._id }, { $inc: { version: 1 } }); await differs("task version");
  await Task.updateOne({ _id: s.task._id }, { $set: { description: "Other" } }); await differs("prompt");
  s.deps.buildCommand = () => ({ command: "claude", args: [] });
  await assert.rejects(plan(s), { code: "RUNNER_CONFIG_INVALID" });
});

test("two runners racing for one approval: one gets it; an old or different plan gets nothing", async (t) => {
  const s = await setup(t);
  await s.approved();
  const run = await s.run(), p = await plan(s);
  assert.equal(await consumeApproval(run, { ...p, hash: "other" }, "a", 1000), null);
  const got = await Promise.all(["a", "b", "c", "d"].map((o) => consumeApproval(run, p, o, 1000)));
  assert.equal(got.filter(Boolean).length, 1);
  assert.equal(await consumeApproval(run, p, "e", 1000), null, "single use");

  const s2 = await setup(t);
  await s2.approved();
  const run2 = await s2.run(), p2 = await plan(s2);
  assert.equal(await consumeApproval(run2, p2, "a", 1000), null, "the slot is taken");
  assert.equal((await s2.run()).state, "approved");
  await AgentRun.updateOne({ _id: run._id }, { $unset: { slot: 1 } });
  await AgentRun.updateOne({ _id: run2._id }, { $set: { expires_at: new Date(0) } });
  assert.equal(await consumeApproval(run2, p2, "a", 1000), null, "expired");
  await expireRuns();
  assert.equal((await s2.run()).state, "expired");
  await assert.rejects(saveApproval(run2, p2, { approver: "x", host: "y" }), { code: "RUN_NOT_WAITING" });
});

test("available only with a fresh heartbeat of this PC for this project", async (t) => {
  const s = await setup(t);
  const code = async () => (await runnerAvailable(s.project, s.deps)).code;
  assert.equal(await code(), "RUNNER_NOT_RUNNING");
  await Runner.create({ _id: os.hostname(), instance: "x", projects: [s.project.key], last_seen_at: new Date() });
  assert.deepEqual(await runnerAvailable(s.project, s.deps), { available: true });
  await Runner.updateOne({}, { $set: { last_seen_at: new Date(Date.now() - FRESH_MS - 1) } });
  assert.equal(await code(), "RUNNER_NOT_RUNNING");
  await Runner.updateOne({}, { $set: { last_seen_at: new Date(), projects: [] } });
  assert.equal(await code(), "RUNNER_NOT_RUNNING");
});

test("tools: request says what the owner has to do, status shows it, stop needs no config", async (t) => {
  const s = await setup(t);
  const use = (tool, input = {}, deps = s.deps) => tool.handler({ project_dir: s.dir, ...input }, {}, deps);
  const text = await use(tools.request);
  const run = await s.run();
  assert.match(text, new RegExp(`npm run approve-run -- ${run._id}`));
  assert.match(text, /Runner is waqt nahi chal raha/);
  assert.match(await use(tools.status), new RegExp(`Runner: dastyab nahi[\\s\\S]*${run._id} TB-1 \\[awaiting_approval\\]`));
  s.config.enabled = false;
  assert.match(await use(tools.stop, {}, { loadRunnerConfig: () => { throw new Error("broken"); } }), /roka gaya/);
  assert.equal((await s.run()).state, "stopped");
  assert.match(await use(tools.stop, { run_id: String(run._id) }), /roka gaya/, "stopping twice is fine");
  assert.match(await use(tools.stop), /Koi run nahi/);
  await assert.rejects(use(tools.stop, { run_id: "nope" }), { code: "RUN_NOT_FOUND" });
  await assert.rejects(use(tools.status, { run_id: String(run._id), project_dir: (await setup(t)).dir }), { code: "RUN_NOT_FOUND" });
});

test("no MCP tool can approve, and the approval script refuses anything but a terminal", async (t) => {
  const s = await setup(t), run = await s.request(), server = await s.x.server();
  const { tools: list } = await server.client.listTools();
  // submit_review approves a commit, never a run: it has no way to name one.
  const review = list.find((x) => x.name === "submit_review");
  assert.deepEqual(Object.keys(review.inputSchema.properties).sort(), ["agent", "commit", "findings", "project_dir", "summary", "task", "verdict"]);
  assert.deepEqual(list.filter((x) => x !== review && /approve|approval|manzoor/i.test(JSON.stringify([x.name, x.inputSchema]))), []);
  assert.ok((await server.call("request_run", { project_dir: s.dir, approve: true, confirm: true })).isError, "off by default");
  assert.equal(git(s.dir, "status", "--porcelain"), "");

  const r = spawnSync(process.execPath, [path.join(BOT, "scripts/approve-run.js"), String(run._id)], { input: "yes\n", encoding: "utf8", env: { ...process.env } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /sirf user khud, apne terminal/);
  assert.equal((await s.run()).state, "awaiting_approval");
  assert.match((await server.call("stop_run", { run_id: String(run._id) })).text, /roka gaya/);
});
