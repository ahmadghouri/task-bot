import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { git, makeRepo } from "./support/harness.mjs";

describe("start", { concurrency: 4 }, () => {
test("all six tools are registered with their old inputs", async (t) => {
  const { client } = await makeRepo(t).server();
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((x) => x.name).sort(), ["finish_task", "resume_task", "setup_project", "start_task", "task_status", "update_task"]);
  assert.deepEqual(Object.keys(tools.find((x) => x.name === "finish_task").inputSchema.properties).sort(), ["draft", "project_dir", "summary", "test_command"]);
});
test("start creates issue, branch and ticket", async (t) => {
  const x = makeRepo(t), s = await x.server();
  assert.ok(!(await s.start()).isError);
  assert.equal(git(x.dir, "branch", "--show-current"), "feat/1-add-login");
  assert.match(x.db().issues[0].body, /- \[ \] one[\s\S]*`feat\/1-add-login`[\s\S]*Claude Code/);
  assert.equal(x.db().discord.sent[0].thread_name, "#1 Add login");
  assert.throws(() => git(x.dir, "rev-parse", "@{upstream}"), "must not track the base branch");
});
test("an existing issue is reused and its text is kept", async (t) => {
  const x = makeRepo(t, { issues: [{ number: 1, title: "add  LOGIN", body: "CLIENT TEXT", state: "OPEN", url: "https://github.com/x/demo/issues/1" }] });
  await (await x.server()).start();
  assert.equal(x.db().issues.length, 1);
  assert.ok(x.db().issues[0].body.startsWith("CLIENT TEXT"));
});
test("no issue is created when a check before it fails", async (t) => {
  const x = makeRepo(t), s = await x.server();
  x.edit((d) => { d.fail["issue list"] = "HTTP 401"; });
  assert.equal((await s.start()).code, "GITHUB_SEARCH_FAILED");
  x.edit((d) => { d.fail = {}; });
  fs.writeFileSync(path.join(x.dir, "dirty"), "1");
  assert.equal((await s.start()).code, "DIRTY_TREE");
  fs.rmSync(path.join(x.dir, "dirty"));
  git(x.dir, "remote", "set-url", "origin", path.join(x.box, "missing.git"));
  assert.equal((await s.start()).code, "BASE_FETCH_FAILED");
  assert.equal(x.db().issues.length, 0);
});
test("different Urdu titles are different tasks; the same one is a duplicate", async (t) => {
  const x = makeRepo(t), s = await x.server();
  assert.ok(!(await s.start("لاگ ان بنائیں")).isError);
  assert.ok(!(await s.start("رپورٹ ٹھیک کریں")).isError);
  assert.equal((await s.start("لاگ ان بنائیں")).code, "DUPLICATE_TASK");
  assert.equal(x.db().issues.length, 2);
});
test("two agents starting the same task get one issue and one ticket", async (t) => {
  const x = makeRepo(t), [a, b] = await Promise.all([x.server(), x.server()]);
  const r = await Promise.all([a.start(), b.start()]);
  assert.deepEqual(r.map((y) => y.code).sort(), ["DUPLICATE_TASK", undefined]);
  assert.equal(x.db().issues.length, 1);
  assert.equal(x.db().discord.sent.length, 1);
});
test("works in a linked worktree and shares the task list", async (t) => {
  const x = makeRepo(t), s = await x.server(), wt = path.join(x.box, "wt");
  git(x.dir, "worktree", "add", "-q", "-b", "tmp", wt);
  assert.ok(!(await s.start("Add login", { project_dir: wt })).isError);
  assert.match((await s.call("task_status")).text, /feat\/1-add-login/);
});
test("a damaged task record is reported, never replaced", async (t) => {
  const x = makeRepo(t), s = await x.server();
  fs.writeFileSync(x.state, '{"tasks":{"feat/9-old"');
  assert.equal((await s.start()).code, "STATE_CORRUPT");
  assert.equal(fs.readFileSync(x.state, "utf8"), '{"tasks":{"feat/9-old"');
  assert.equal(x.db().issues.length, 0);
});
test("a lock left by a dead process does not block", async (t) => {
  const x = makeRepo(t), s = await x.server();
  fs.writeFileSync(path.join(x.dir, ".git", "taskbot-start.lock"), "999999999");
  assert.ok(!(await s.start()).isError);
});
});
