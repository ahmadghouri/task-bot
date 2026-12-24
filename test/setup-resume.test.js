import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { Task } from "../src/models/index.js";
import { git, makeRepo } from "./support/harness.mjs";

const forget = async (x) => Task.deleteMany({ _id: (await x.tasks()).map((t) => t._id) });
const push = (dir, ref) => spawnSync("git", ["-C", dir, "push", "origin", ref]).status;

describe("setup-resume", { concurrency: 2 }, () => {
test("setup leaves the repo clean and start works right after", async (t) => {
  const x = makeRepo(t, { base: "develop" }), s = await x.server();
  const settings = path.join(x.dir, ".claude", "settings.local.json");
  fs.mkdirSync(path.dirname(settings));
  fs.writeFileSync(settings, '{"permissions":{"allow":["Bash(npm test)"]},"hooks":{"PreToolUse":[{"matcher":"X","hooks":[]}]}}');
  for (let i = 0; i < 2; i++) assert.ok(!(await s.call("setup_project", { test_command: "exit 0" })).isError);
  assert.equal(git(x.dir, "status", "--porcelain"), "");
  assert.ok(!fs.existsSync(path.join(x.dir, ".gitignore")));
  const saved = JSON.parse(fs.readFileSync(settings));
  assert.deepEqual(saved.permissions.allow, ["Bash(npm test)"]);
  assert.equal(saved.hooks.PreToolUse.length, 2);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(x.dir, ".taskbot.json"))), { base_branch: "develop", require_task: true, test_command: "exit 0" });
  assert.equal((await s.call("setup_project", { test_command: "echo skip" })).code, "TEST_COMMAND_LOCKED");
  const before = git(x.dir, "ls-remote", "origin", "develop");
  const commit = git(x.dir, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "direct");
  assert.notEqual(push(x.dir, `${commit}:refs/heads/develop`), 0, "terminal push to base is blocked");
  assert.equal(git(x.dir, "ls-remote", "origin", "develop"), before);
  assert.ok(!(await s.start()).isError);
  x.commit();
  assert.match((await s.call("finish_task", { summary: "s" })).text, /review ke liye ready/);
});
test("broken Claude settings: nothing is touched", async (t) => {
  const x = makeRepo(t), s = await x.server();
  const settings = path.join(x.dir, ".claude", "settings.local.json");
  fs.mkdirSync(path.dirname(settings));
  fs.writeFileSync(settings, '{"permissions":{},}');
  assert.equal((await s.call("setup_project")).code, "SETTINGS_INVALID");
  assert.equal(fs.readFileSync(settings, "utf8"), '{"permissions":{},}');
  assert.ok(!fs.existsSync(path.join(x.dir, "CLAUDE.local.md")));
});
test("husky-style hooks and an existing AGENTS.md are left alone, and said so", async (t) => {
  const x = makeRepo(t), s = await x.server();
  fs.writeFileSync(path.join(x.dir, "AGENTS.md"), "team rules");
  git(x.dir, "config", "core.hooksPath", ".husky");
  const r = await s.call("setup_project");
  assert.match(r.text, /INSTALL NAHI HUA/);
  assert.match(r.text, /AGENTS\.md: project ki apni file/);
  assert.equal(fs.readFileSync(path.join(x.dir, "AGENTS.md"), "utf8"), "team rules");
});
test("resume after restart, from another branch, and with a lost record", async (t) => {
  const x = makeRepo(t);
  const first = await x.server();
  await first.start();
  await first.client.close();
  git(x.dir, "switch", "-q", "main");
  const s = await x.server();
  const r = await s.call("resume_task", { branch: "feat/1-add-login" });
  assert.match(r.text, /in_progress[\s\S]*☐ one/);
  await forget(x);
  assert.match((await s.call("resume_task")).text, /dobara banaya/);
  assert.equal((await x.tasks())[0].started_at.toISOString(), "2026-01-01T00:00:00.000Z");
  for (const bad of ["--orphan", ".", "nope"]) assert.equal((await s.call("resume_task", { branch: bad })).code, "BRANCH_NOT_FOUND");
});
test("a closed issue is not reported as merged", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.start();
  await forget(x);
  x.edit((d) => { d.issues[0].state = "CLOSED"; });
  assert.match((await s.call("resume_task")).text, /\[cancelled\]/);
  assert.match((await s.call("resume_task", { reopen: true })).text, /\[in_progress\]/);
});
});
