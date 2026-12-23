// The runner with the real process, config and claims code, and only the fake agent.
// Skipped until src/runner/process.js and src/services/claims.js are on the same branch.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Task } from "../src/models/index.js";
import { createRunner } from "../src/runner/loop.js";
import { loadDeps } from "../src/runner/wiring.js";
import { stopRun } from "../src/services/runs.js";
import { owner, setup, until, wipe } from "./support/runs.mjs";

const at = (f) => fileURLToPath(new URL(f, import.meta.url));
const FAKE = at("./support/fake-agent.mjs");
const skip = ["../src/runner/process.js", "../src/services/claims.js", "./support/fake-agent.mjs"].every((f) => fs.existsSync(at(f))) ? false : "process or claims not merged yet";

beforeEach(wipe);

async function wired(t, mode) {
  const s = await setup(t);
  const real = await loadDeps();
  const { claude, ...config } = s.config;
  const file = path.join(s.x.box, "runner.config.json");
  fs.writeFileSync(file, JSON.stringify({ ...config, claude: { command: process.execPath, args: [FAKE] } }));
  Object.assign(s.deps, real, { loadRunnerConfig: () => real.loadRunnerConfig(file) });
  // the fake agent takes a mode where the real one takes its options
  if (mode) s.deps.buildCommand = (...a) => ({ ...real.buildCommand(...a), args: [FAKE, ...mode(s)] });
  s.runner = createRunner(s.deps, { beatMs: 200, log: () => {} });
  t.after(() => s.runner.stop());
  s.claim = async () => (await Task.findById(s.task._id).lean()).leases?.work;
  return s;
}

test("from approval to result", { skip }, async (t) => {
  const s = await wired(t, (x) => ["report", path.join(x.x.box, "report.json")]);
  await s.approved();
  await s.deps.claimTask(s.task._id, "a session");
  assert.equal(await s.runner.round(), false);
  assert.equal((await s.run()).waiting, "CLAIMED");
  await s.deps.releaseTask(s.task._id, "a session");
  assert.equal(await s.runner.round(), true);
  const run = await s.run();
  assert.deepEqual([run.state, run.code, run.result.summary, run.result.turns, run.result.cost_usd], ["needs_review", undefined, "done", 3, 0.25]);
  const got = JSON.parse(fs.readFileSync(path.join(s.x.box, "report.json"), "utf8"));
  assert.equal(got.prompt, run.prompt);
  assert.ok(!("MONGO_URI" in got.env));
  assert.equal(await s.claim(), undefined);
});

test("stop ends the real process tree", { skip }, async (t) => {
  const s = await wired(t, (x) => ["tree", path.join(x.x.box, "pids.json")]);
  await s.approved();
  const round = s.runner.round();
  const pids = await until(() => { try { return JSON.parse(fs.readFileSync(path.join(s.x.box, "pids.json"), "utf8")); } catch { return null; } }, 60_000);
  const run = await s.run();
  assert.equal((await s.claim()).owner, `run:${run._id}`);
  assert.equal(await s.deps.processMatches({ pid: run.pid, startedAt: run.pid_started_at, command: run.command }), process.platform === "win32" ? true : null, "what is stored is enough to recognise the process");
  assert.equal((await stopRun(run._id, { waitMs: 60_000 })).state, "stopped");
  await round;
  for (const pid of pids) assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
  assert.equal(await s.claim(), undefined);
});

test("the real command line is shown to the owner; exit code 0 without a result is not success", { skip }, async (t) => {
  const s = await wired(t);
  const io = owner();
  await s.approve(await s.request(), io);
  assert.match(io.shown, /--max-budget-usd"\n\s+"2"/);
  await s.runner.round();
  assert.deepEqual([(await s.run()).state, (await s.run()).code], ["failed", "NO_RESULT"]);
});
