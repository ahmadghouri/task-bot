import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { Project, Task, TaskEvent, TestRun } from "../src/models/index.js";
import { git, makeRepo } from "./support/harness.mjs";

async function started(t, cfg) {
  const x = makeRepo(t), s = await x.server();
  x.configure(cfg);
  await s.start();
  x.commit("work.txt");
  const task = async () => (await x.tasks())[0];
  return {
    x, s, task,
    finish: (more) => s.call("finish_task", { summary: "sum", ...more }),
    runs: async () => TestRun.find({ task: (await task())._id }).sort({ created_at: 1, _id: 1 }).lean(),
    pushed: () => git(x.dir, "ls-remote", "--heads", "origin", "feat/*") !== "",
  };
}
const failIf = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?1:0)"`;
const FUTURE = "2999-12-31";
const baseFolders = () => fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith("taskbot-base-"));

describe("quality", { concurrency: 2 }, () => {
test("every check runs in order, all failures are reported together, PR is blocked", async (t) => {
  const { x, finish, runs, task, pushed } = await started(t, { checks: { build: "echo build-out && exit 4", test: "exit 0", typecheck: "exit 0", lint: "echo lint-out && exit 3" } });
  const r = await finish();
  assert.equal(r.code, "TESTS_FAILED");
  assert.match(r.text, /Lint, Build FAIL[\s\S]*lint-out[\s\S]*build-out/);
  assert.match(r.text, /maloom nahi \(check nahi kiya, setup_command set nahi\)/);
  assert.deepEqual((await runs()).map((r) => [r.check, r.passed, r.exit_code]), [["lint", false, 3], ["typecheck", true, 0], ["test", true, 0], ["build", false, 4]]);
  assert.equal(x.db().prs.length, 0);
  assert.ok(!pushed());
  assert.equal((await task()).status, "testing_failed");
  const sent = JSON.stringify(x.db().discord.sent);
  assert.match(sent, /Lint, Build FAIL/);
  assert.ok(!/lint-out(?! )|build-out(?! )/.test(sent), "output stays here");
});
test("an approved failure lets the PR through and is stated everywhere", async (t) => {
  const { x, finish, runs, task } = await started(t, { checks: { test: "exit 0", lint: "exit 3" }, allow_failures: [{ check: "lint", reason: "purana | lint TOKEN=abcdef", until: FUTURE }] });
  assert.match((await finish()).text, /review ke liye ready[\s\S]*lint[\s\S]*FAIL/);
  const [pr] = x.db().prs;
  assert.equal(pr.isDraft, false);
  const row = pr.body.split("\n").find((l) => l.startsWith("| lint"));
  assert.match(row, /⚠️ FAIL \(exit code 3\), user ki ijazat: purana \\\| lint TOKEN=\[REDACTED\], 2999-12-31 tak/);
  assert.ok(!/passed|✅/.test(row));
  assert.match(x.db().discord.sent.at(-1).embeds[0].fields.find((f) => f.name === "Tests").value, /Lint: ⚠️ FAIL.*purana/);
  const last = await TaskEvent.findOne({ task: (await task())._id }).sort({ seq: -1 }).lean();
  assert.match(last.note, /lint: exit 3: ⚠️ FAIL.*purana/);
  const [lint] = await runs();
  assert.equal(lint.passed, false);
  assert.match(lint.exception, /^purana/);
  assert.equal((await task()).tests_verified, false, "allowed is not verified");
  assert.equal((await task()).status, "review");
});
test("an expired or unrelated exception does not count", async (t) => {
  const { finish, x } = await started(t, { checks: { test: "exit 1" }, allow_failures: [{ check: "test", reason: "r", until: "2020-01-01" }, { check: "lint", reason: "r", until: FUTURE }] });
  const r = await finish();
  assert.equal(r.code, "TESTS_FAILED");
  assert.match(r.text, /ijazat 2020-01-01 ko khatam/);
  assert.equal(x.db().prs.length, 0);
});
test("without a configured test the PR stays a draft, whatever the agent passes", async (t) => {
  const { x, finish, runs } = await started(t, { checks: { lint: "exit 0" }, allow_failures: [{ check: "test", reason: "r", until: FUTURE }] });
  assert.match((await finish()).text, /DRAFT[\s\S]*NOT RUN/);
  assert.match((await finish({ test_command: "exit 0" })).text, /DRAFT[\s\S]*verified nahi/);
  assert.equal(x.db().prs[0].isDraft, true);
  assert.equal((await finish({ test_command: "exit 1" })).code, "TESTS_FAILED", "an exception is not for the agent's command");
  assert.deepEqual((await runs()).map((r) => `${r.check}:${r.source}`), ["lint:project", "lint:project", "test:agent", "lint:project", "test:agent"]);
});
test("a broken config stops before anything happens", async (t) => {
  const { x, finish, s, task } = await started(t, { checks: { test: "exit 0" }, allow_failures: [{ check: "lint", reason: "no date" }] });
  const r = await finish();
  assert.equal(r.code, "CONFIG_INVALID");
  assert.match(r.text, /allow_failures\[0\]\.until/);
  assert.equal((await s.call("run_task_checks")).code, "CONFIG_INVALID");
  assert.equal((await s.call("setup_project")).code, "CONFIG_INVALID");
  assert.equal((await task()).status, "in_progress");
  assert.equal(x.db().prs.length, 0);
});
test("base check: old failure, new failure, unknown; the worktree is always removed", async (t) => {
  const cfg = {
    setup_command: "echo ready> setup.txt",
    checks: { lint: failIf("setup.txt") + " && " + failIf("work.txt"), typecheck: "nosuchcommand-xyz", test: failIf("work.txt"), build: failIf("a.txt") },
  };
  const { x, finish, s } = await started(t, cfg);
  const before = new Set(baseFolders());
  // a worktree left by a process that was killed
  const dead = path.join(fs.realpathSync.native(os.tmpdir()), "taskbot-base-999999999-abc123");
  t.after(() => fs.rmSync(dead, { recursive: true, force: true }));
  git(x.dir, "worktree", "add", "-q", "--detach", path.join(dead, "base"), "origin/main");
  // a hook in the user's repo must not run for the temporary worktree
  fs.writeFileSync(path.join(x.dir, ".git", "hooks", "post-checkout"), "#!/bin/sh\necho x >> ../hook-ran\n", { mode: 0o755 });

  const r = await finish();
  assert.equal(r.code, "TESTS_FAILED", "never unblocks");
  const base = (check) => r.text.match(new RegExp(`- ${check}: [\\s\\S]*?Base: (.*)`))[1];
  assert.match(base("lint"), /base par bhi fail/, "setup_command ran in the base worktree");
  assert.match(base("typecheck"), /maloom nahi \(ye command base par chal nahi saki\)/);
  assert.match(base("test"), /base par pass, ye naya failure hai/);
  assert.match(base("build"), /base par bhi fail \(exit code 1\)/);

  x.configure({ ...cfg, setup_command: "echo setup-private-line && exit 7" });
  const r2 = await s.call("run_task_checks");
  assert.match(r2.text, /maloom nahi \(setup_command base par fail: exit code 7\)[\s\S]*setup-private-line/);
  assert.ok(!JSON.stringify(x.db().discord.sent).includes("setup-private-line"));

  assert.equal(git(x.dir, "worktree", "list").split("\n").length, 1);
  assert.ok(!fs.existsSync(dead));
  assert.equal(git(x.dir, "status", "--porcelain"), "", "the user's own folder is untouched");
  assert.ok(!fs.existsSync(path.join(x.dir, "..", "hook-ran")));
  assert.deepEqual(baseFolders().filter((f) => !before.has(f)), []);
});
test("run_task_checks stores results and changes nothing else", async (t) => {
  const { x, s, task, runs, pushed } = await started(t, { checks: { lint: "exit 3", test: "exit 0" } });
  const before = await task(), sent = x.db().discord.sent.length;
  assert.match((await s.call("run_task_checks")).text, /Checks FAIL[\s\S]*lint: ❌ FAIL[\s\S]*test: ✅ passed/);
  const now = await task();
  assert.deepEqual([now.status, now.version, now.pr_url], [before.status, before.version, undefined]);
  assert.equal(x.db().prs.length, 0);
  assert.equal(x.db().discord.sent.length, sent);
  assert.ok(!pushed());
  const head = git(x.dir, "rev-parse", "HEAD");
  assert.deepEqual((await runs()).map((r) => [r.check, r.commit]), [["lint", head], ["test", head]]);

  fs.writeFileSync(path.join(x.dir, "dirty"), "1");
  assert.match((await s.call("run_task_checks")).text, /uncommitted changes/);
  assert.equal((await runs()).at(-1).commit, undefined, "uncommitted work is not credited to a commit");

  await Task.updateOne({ _id: now._id }, { $set: { "leases.finish": { owner: "other", until: new Date(Date.now() + 60_000) } } });
  assert.equal((await s.call("run_task_checks")).code, "LOCKED");
  x.configure({});
  assert.equal((await s.call("run_task_checks")).code, "NO_CHECKS");
});
test("test counts are stored and shown", async (t) => {
  const { x, finish, runs } = await started(t, { checks: { test: "echo 3 passed in 0.10s" } });
  await finish();
  assert.match(x.db().prs[0].body, /✅ passed, 3 pass \/ 0 fail/);
  const [run] = await runs();
  assert.deepEqual([run.tests_passed, run.tests_failed], [3, 0]);
});
test("Changes section is capped", async (t) => {
  const { x, finish } = await started(t, { checks: { test: "exit 0" } });
  for (let i = 0; i < 40; i++) fs.writeFileSync(path.join(x.dir, `n${i}.txt`), "x\n");
  x.commit("last.txt");
  await finish();
  const changes = x.db().prs[0].body.split("## Changes")[1];
  assert.match(changes, /aur 12 files\n42 files changed/);
  assert.ok(changes.split("\n").length < 40);
});
test("setup fills missing checks and never replaces the user's own", async (t) => {
  const x = makeRepo(t), s = await x.server();
  fs.writeFileSync(path.join(x.dir, "package.json"), JSON.stringify({ scripts: { test: "jest", lint: "eslint .", build: "vite build" } }));
  x.configure({ base_branch: "main", checks: { lint: "my-lint" }, setup_command: "npm ci" });
  const r = await s.call("setup_project");
  assert.match(r.text, /stack = node[\s\S]*check lint: my-lint\n[\s\S]*check typecheck: set nahi[\s\S]*check test: npm test \(khud detect/);
  const saved = () => JSON.parse(fs.readFileSync(path.join(x.dir, ".taskbot.json")));
  const want = { base_branch: "main", require_task: true, checks: { lint: "my-lint", test: "npm test", build: "npm run build" }, setup_command: "npm ci" };
  assert.deepEqual(saved(), want);
  assert.equal((await s.call("setup_project", { test_command: "exit 0" })).code, "TEST_COMMAND_LOCKED");
  assert.ok(!(await s.call("setup_project", { test_command: "npm test" })).isError);
  assert.deepEqual(saved(), want);
  assert.ok(await Project.exists({ paths: fs.realpathSync.native(x.dir).replace(/\\/g, "/"), test_command: "npm test" }));

  x.configure({ base_branch: "main", test_command: "old" });
  await s.call("setup_project");
  assert.deepEqual(saved(), { base_branch: "main", test_command: "old", require_task: true, checks: { lint: "npm run lint", build: "npm run build" } });
});
});
