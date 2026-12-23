import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { redact } from "../src/redact.js";
import { buildCommand, MIN_CLAUDE } from "../src/runner/claude.js";
import { loadRunnerConfig } from "../src/runner/config.js";
import { agentEnvironment, allowedWorktree, linkedWorktree } from "../src/runner/environment.js";
import { collector, readResult, SUMMARY_LIMIT } from "../src/runner/output.js";
import { killTree, processMatches, runAgent } from "../src/runner/process.js";
import { git, makeRepo } from "./support/harness.mjs";

const FAKE = fileURLToPath(new URL("./support/fake-agent.mjs", import.meta.url));
const code = (c) => (e) => e.code === c;
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (fn) => { for (let i = 0; i < 600; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 50)); } throw new Error("waited too long"); };

function setup(t) {
  const x = makeRepo(t);
  x.tree = path.join(x.box, "work-worktrees", "1-task");
  git(x.dir, "worktree", "add", "-q", "-b", "feat/1-task", x.tree);
  x.file = path.join(x.box, "runner.config.json");
  x.raw = { enabled: true, confinementVerified: true, maxCostUsd: 2, projects: [{ key: "demo", path: x.dir }], claude: { command: process.execPath, args: [FAKE] } };
  x.load = (over = {}) => { fs.writeFileSync(x.file, JSON.stringify({ ...x.raw, ...over })); return loadRunnerConfig(x.file); };
  x.run = (mode, value = "", over = {}) => runAgent({ command: process.execPath, args: [FAKE, mode, value], cwd: x.tree, prompt: "do it", timeoutMs: 120_000, ...over });
  return x;
}

test("config: off by default, and every mistake is refused", (t) => {
  const x = setup(t);
  assert.deepEqual(loadRunnerConfig(path.join(x.box, "none.json")), { enabled: false });
  assert.equal(x.load({ enabled: false, claude: undefined, projects: undefined, maxCostUsd: undefined }).enabled, false);
  const good = x.load();
  assert.deepEqual([good.maxMinutes, good.maxCostUsd, good.projects[0].path], [30, 2, fs.realpathSync.native(x.dir)]);
  assert.equal(x.load({ confinementVerified: undefined }).confinementVerified, false);

  const script = path.join(x.dir, "agent.js");
  fs.writeFileSync(script, "");
  const other = path.join(x.box, "agent.cmd");
  fs.writeFileSync(other, "");
  const claude = (command, ...args) => ({ claude: { command, args } });
  for (const [name, over] of Object.entries({
    "no money limit": { maxCostUsd: undefined }, "zero money": { maxCostUsd: 0 }, "too long": { maxMinutes: 31 }, "text for true": { enabled: "true" },
    "unknown key": { maxCost: 5 }, "no projects": { projects: [] }, "missing folder": { projects: [{ key: "a", path: path.join(x.box, "zz") }] },
    "relative project": { projects: [{ key: "a", path: "../work" }] }, "same key twice": { projects: [x.raw.projects[0], x.raw.projects[0]] },
    "no program": { claude: undefined }, "name only": claude("node", FAKE), "missing program": claude(path.join(x.box, "claude.exe")),
    "extra flag": claude(process.execPath, FAKE, "--dangerously-skip-permissions"), "node without script": claude(process.execPath), "node flag": claude(process.execPath, "-e"),
    "program in the project": claude(process.execPath, script), ...(process.platform === "win32" ? { "cmd shim": claude(other), "network path": claude("\\\\host\\share\\claude.exe") } : {}),
  })) assert.throws(() => x.load(over), code("RUNNER_CONFIG_INVALID"), name);
  fs.writeFileSync(x.file, "{broken");
  assert.throws(() => loadRunnerConfig(x.file), code("RUNNER_CONFIG_INVALID"));
});

test("worktree: only a registered worktree of a listed project", (t) => {
  const x = setup(t);
  const other = setup(t);
  const config = x.load();
  assert.equal(allowedWorktree(config, x.tree).project, "demo");
  const no = (cwd, name) => assert.throws(() => allowedWorktree(config, cwd), code("RUNNER_WORKTREE_INVALID"), name);
  no(x.dir, "main tree");
  no(path.join(x.tree, "..", "..", "work"), "main tree through ..");
  no(other.tree, "project that is not listed");
  no(x.box, "no repo");
  no(path.join(x.box, "zz"), "missing");
  no("work-worktrees/1-task", "relative");
  const toMain = path.join(x.box, "link-main");
  const toTree = path.join(x.box, "link-tree");
  fs.symlinkSync(x.dir, toMain, "junction");
  fs.symlinkSync(x.tree, toTree, "junction");
  no(toMain, "junction to the main tree");
  assert.equal(linkedWorktree(toTree).dir, fs.realpathSync.native(x.tree), "the real folder is used");
  const nested = path.join(x.dir, "inner");
  git(x.dir, "worktree", "add", "-q", "-b", "feat/2-inner", nested);
  no(nested, "worktree inside the main tree");
  const copy = path.join(x.box, "copy");
  fs.mkdirSync(copy);
  fs.copyFileSync(path.join(x.tree, ".git"), path.join(copy, ".git"));
  no(copy, "a folder that only copies the .git file");
});

test("command: argument list with the safety options, no run without the owner's decisions", (t) => {
  const x = setup(t);
  const config = x.load();
  const { command, args } = buildCommand(config, { cwd: x.tree, limits: { maxCostUsd: 1.5, maxTurns: 9 } });
  assert.equal(command, fs.realpathSync.native(process.execPath));
  const after = (flag) => args[args.indexOf(flag) + 1];
  for (const flag of ["--print", "--restricted", "--strict-mcp-config", "--disable-slash-commands"]) assert.ok(args.includes(flag), flag);
  assert.deepEqual([after("--tools"), after("--permission-mode"), after("--max-budget-usd"), after("--max-turns"), after("--output-format")], ["Read,Grep,Glob,Edit,Write", "dontAsk", "1.5", "9", "json"]);
  const settings = JSON.parse(after("--settings"));
  assert.ok(settings.permissions.blockReadsOutsideWorkingDirectories && settings.permissions.blockWritesOutsideWorkingDirectories);
  const [guard] = settings.hooks.PreToolUse[0].hooks;
  assert.ok(fs.existsSync(guard.args[0]) && guard.onFailure === "block");
  assert.equal(buildCommand(config, { cwd: x.tree }).args.at(args.indexOf("--max-budget-usd") + 1), "2");

  const no = (c, cfg, over = {}) => assert.throws(() => buildCommand(cfg, { cwd: x.tree, ...over }), code(c));
  no("RUNNER_DISABLED", { enabled: false });
  no("RUNNER_UNCONFINED", x.load({ confinementVerified: false }));
  no("RUNNER_LIMIT_INVALID", { ...config, maxCostUsd: undefined });
  for (const maxCostUsd of [2.01, 0, -1, NaN]) no("RUNNER_LIMIT_INVALID", config, { limits: { maxCostUsd } });
  no("RUNNER_LIMIT_INVALID", config, { limits: { maxTurns: 0 } });
  no("RUNNER_WORKTREE_INVALID", config, { cwd: x.dir });
  t.after(() => delete process.env.CLAUDE_CONFIG_DIR);
  process.env.CLAUDE_CONFIG_DIR = "/version-2.1.121";
  no("RUNNER_CLAUDE_VERSION", config);
  process.env.CLAUDE_CONFIG_DIR = `/version-${MIN_CLAUDE}`;
  assert.ok(buildCommand(config, { cwd: x.tree }));
});

test("the agent gets the prompt on stdin, literal arguments, and no secrets", async (t) => {
  const x = setup(t);
  process.env.SOME_API_KEY = "sk-this-must-stay-out";
  t.after(() => delete process.env.SOME_API_KEY);
  const file = path.join(x.box, "seen.json");
  const odd = ['a & echo b > c.txt', '%PATH% $HOME `id`', 'say "hi" \\', "", "*"];
  const prompt = 'line 1 & "quotes"\nسلام\n';
  let started;
  const r = await x.run("report", file, { args: [FAKE, "report", file, ...odd], prompt, onStart: async (s) => { started = s; await new Promise((r) => setTimeout(r, 300)); assert.ok(!fs.existsSync(file), "no work before onStart is done"); } });
  assert.deepEqual([r.reason, r.exitCode, r.summary, r.turns, r.costUsd], ["exited", 0, "done", 3, 0.25]);
  assert.ok(started.pid > 0 && started.startedAt instanceof Date && r.durationMs > 0);
  const seen = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual(seen.args, odd);
  assert.equal(seen.prompt, prompt);
  assert.equal(seen.cwd.toLowerCase(), fs.realpathSync.native(x.tree).toLowerCase());
  assert.ok(!JSON.stringify(seen.env).includes("must-stay-out"));
  for (const name of Object.keys(seen.env)) assert.ok(!/MONGO|DISCORD|TASKBOT|KEY|TOKEN|SECRET|NODE_OPTIONS/i.test(name), name);
  assert.ok(!agentEnvironment({ PATH: [".", "bin", path.resolve("/tools")].join(path.delimiter) }).PATH.includes("bin"), "relative PATH entries are dropped");
});

test("output: redacted before it is cut, bounded, and unknown numbers are null", async (t) => {
  const x = setup(t);
  const secret = "ghp_" + "a1".repeat(18);
  const split = await x.run("split", `token ${secret} end`);
  assert.equal(split.summary, "token [REDACTED] end");

  const huge = await x.run("huge");
  assert.ok(huge.summary.startsWith("after a lot of output") && huge.summary.length <= SUMMARY_LIMIT);
  assert.equal(huge.turns, 3);

  const failed = await x.run("fail", `login failed ${secret}`);
  assert.deepEqual([failed.reason, failed.exitCode, failed.turns, failed.costUsd, failed.summary], ["exited", 7, null, null, "login failed [REDACTED]"]);

  const budget = readResult(JSON.stringify({ type: "result", subtype: "error_max_budget_usd", is_error: true, num_turns: 4, total_cost_usd: 2.1, errors: ["limit"] }), "");
  assert.deepEqual(budget, { summary: "error_max_budget_usd: limit", turns: 4, costUsd: 2.1, isError: true });
  assert.deepEqual(readResult('{"type":"result","num_turns":"5","total_cost_usd":-1}', ""), { summary: "", turns: null, costUsd: null, isError: null });
  assert.equal(readResult("not json " + secret, "").summary, "", "raw stdout is not returned");
  const edge = readResult("", "z".repeat(SUMMARY_LIMIT - 10) + " " + secret).summary;
  assert.ok(!edge.includes("ghp_") && edge.length <= SUMMARY_LIMIT, "a secret on the cut");
  assert.ok(!readResult("", secret.slice(0, 20) + "\x1b[0m" + secret.slice(20)).summary.includes("ghp_"), "a secret with a colour code inside");
  const c = collector(50);
  for (let i = 0; i < 5; i++) c.add(Buffer.from(`${secret}\n`));
  assert.equal(redact(c.text()).includes("a1a1"), false, "the cut first line is dropped");
});

test("start problems are reported, not thrown", async (t) => {
  const x = setup(t);
  const missing = await x.run("result", "", { command: path.join(x.box, "missing.exe") });
  assert.deepEqual([missing.reason, missing.exitCode, missing.turns], ["failed_to_start", null, null]);
  const stopped = await x.run("result", "", { signal: AbortSignal.abort(), onStart: () => assert.fail("must not start") });
  assert.equal(stopped.reason, "stopped");
  await assert.rejects(x.run("result", "", { command: "node" }), code("RUNNER_COMMAND_INVALID"));
  await assert.rejects(x.run("result", "", { cwd: x.dir }), code("RUNNER_WORKTREE_INVALID"));
  await assert.rejects(x.run("result", "", { prompt: " " }), code("RUNNER_PROMPT_EMPTY"));
  for (const timeoutMs of [undefined, 0, 31 * 60_000]) await assert.rejects(x.run("result", "", { timeoutMs }), code("RUNNER_LIMIT_INVALID"));
  let pid;
  await assert.rejects(x.run("tree", path.join(x.box, "p.json"), { onStart: (s) => { pid = s.pid; throw new Error("database gone"); } }), /database gone/);
  assert.ok(!alive(pid), "a run that could not be recorded is ended");
});

test("time limit and stop end the child and the grandchild too", async (t) => {
  const x = setup(t);
  const pids = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
  const ready = (file) => fs.existsSync(file) && fs.readFileSync(file, "utf8").endsWith("]");

  const a = path.join(x.box, "a.json");
  const timed = await x.run("tree", a, { timeoutMs: 15_000 });
  assert.equal(timed.reason, "timed_out");
  assert.deepEqual(pids(a).map(alive), [false, false]);

  const b = path.join(x.box, "b.json");
  const stop = new AbortController();
  let main;
  const running = x.run("tree", b, { signal: stop.signal, onStart: (s) => { main = s.pid; } });
  await until(() => ready(b));
  assert.deepEqual([main, ...pids(b)].map(alive), [true, true, true]);
  stop.abort();
  assert.equal((await running).reason, "stopped");
  assert.deepEqual([main, ...pids(b)].map(alive), [false, false, false]);
});

test("a child that outlives the agent is ended", async (t) => {
  const x = setup(t);
  const file = path.join(x.box, "o.json");
  const r = await x.run("orphan", file);
  assert.deepEqual([r.reason, r.exitCode, r.summary], ["exited", 0, "left a child"]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).map(alive), [false, false]);
});

test("a process is recognised by PID, start time and program", { skip: process.platform !== "win32" }, async (t) => {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", windowsHide: true });
  const startedAt = new Date();
  t.after(() => child.kill());
  const me = { pid: child.pid, startedAt, command: process.execPath };
  assert.equal(await processMatches(me), true);
  assert.equal(await processMatches({ ...me, startedAt: startedAt.toISOString() }), true);
  assert.equal(await processMatches({ ...me, startedAt: new Date(startedAt - 3_600_000) }), false, "reused PID: other start time");
  assert.equal(await processMatches({ ...me, command: "C:\\other\\claude.exe" }), false, "reused PID: other program");
  assert.equal(await processMatches({ ...me, startedAt: undefined }), null);
  assert.equal(await killTree(child.pid), true);
  assert.equal(await processMatches(me), false);
  for (const pid of [0, 4, -1, 1.5, "12", undefined, process.pid]) assert.equal(await killTree(pid), false);
});
