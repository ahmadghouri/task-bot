import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { findConflicts } from "../src/git/conflicts.js";
import { Operation, Project, Task } from "../src/models/index.js";
import { sleep } from "../src/util.js";
import { git, makeRepo } from "./support/harness.mjs";
import { allTasks, commitIn, slash, wtDir } from "./support/tasks.mjs";

const W = { worktree: true };
const worktrees = (x) => git(x.dir, "worktree", "list", "--porcelain").match(/^worktree /gm).length;
const exclude = (x, ...lines) => fs.appendFileSync(path.join(x.dir, ".git", "info", "exclude"), lines.join("\n") + "\n");

describe("worktree", { concurrency: 2 }, () => {
test("start in a worktree leaves a dirty main tree exactly as it was", async (t) => {
  const x = makeRepo(t), s = await x.server();
  fs.writeFileSync(path.join(x.dir, "a.txt"), "half done");
  fs.writeFileSync(path.join(x.dir, "new.txt"), "untracked");
  git(x.dir, "add", "new.txt");
  const before = [git(x.dir, "status", "--porcelain"), git(x.dir, "rev-parse", "HEAD"), git(x.dir, "branch", "--show-current")];
  assert.equal((await s.start()).code, "DIRTY_TREE", "the default mode still needs a clean tree");
  const r = await s.start("Add login", W), dir = wtDir(x, "1-add-login");
  assert.ok(!r.isError, r.text);
  assert.ok(r.text.includes(`project_dir: "${slash(dir)}"`));
  assert.match(r.text, /Dependencies wahan install NAHI/);
  assert.deepEqual([git(x.dir, "status", "--porcelain"), git(x.dir, "rev-parse", "HEAD"), git(x.dir, "branch", "--show-current")], before);
  assert.equal(fs.readFileSync(path.join(x.dir, "a.txt"), "utf8"), "half done");
  assert.equal(git(dir, "branch", "--show-current"), "feat/1-add-login");
  assert.throws(() => git(dir, "rev-parse", "@{upstream}"), "must not track the base branch");
  const [task] = await allTasks(x);
  assert.deepEqual([task.worktree, task.status], [slash(dir), "in_progress"]);
  assert.ok((await s.call("task_status")).text.includes(slash(dir)));
});
test("private files are copied, secrets are not", async (t) => {
  const x = makeRepo(t), s = await x.server();
  exclude(x, "/CLAUDE.local.md", "/.claude/", "/AGENTS.md", ".env");
  fs.mkdirSync(path.join(x.dir, ".claude"));
  const files = ["CLAUDE.local.md", ".claude/settings.local.json", "AGENTS.md"];
  for (const f of [...files, ".env"]) fs.writeFileSync(path.join(x.dir, f), "private " + f);
  const r = await s.start("One", W), dir = wtDir(x, "1-one");
  for (const f of files) assert.equal(fs.readFileSync(path.join(dir, f), "utf8"), "private " + f);
  assert.ok(!fs.existsSync(path.join(dir, ".env")));
  assert.match(r.text, /\.env worktree mein copy NAHI/);
  assert.equal(git(dir, "status", "--porcelain"), "");
});
test("a tracked AGENTS.md and files git does not ignore are not copied", async (t) => {
  const x = makeRepo(t), s = await x.server();
  commitIn(x.dir, "AGENTS.md", "team");
  git(x.dir, "push", "-q", "origin", "main");
  fs.writeFileSync(path.join(x.dir, "AGENTS.md"), "local edit");
  fs.writeFileSync(path.join(x.dir, "CLAUDE.local.md"), "not ignored");
  const r = await s.start("One", W), dir = wtDir(x, "1-one");
  assert.equal(fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8"), "team");
  assert.match(r.text, /CLAUDE\.local\.md copy nahi ki/);
  assert.equal(git(dir, "status", "--porcelain"), "");
});
test("two agents work in parallel worktrees from start to PR", async (t) => {
  const x = makeRepo(t), agents = await Promise.all([x.server(), x.server()]);
  x.configure({ test_command: "exit 0" });
  const started = await Promise.all(agents.map((s, i) => s.start(["Alpha", "Beta"][i], W)));
  for (const r of started) assert.ok(!r.isError, r.text);
  const tasks = await allTasks(x);
  assert.equal(new Set(tasks.map((k) => k.worktree)).size, 2);
  const done = await Promise.all(agents.map(async (s, i) => {
    const { worktree } = tasks.find((k) => k.title === ["Alpha", "Beta"][i]);
    commitIn(worktree, "same.txt", "agent " + i);
    await s.call("update_task", { project_dir: worktree, note: "progress", completed_items: ["one"] });
    return s.call("finish_task", { project_dir: worktree, summary: "s" });
  }));
  for (const r of done) assert.match(r.text, /review ke liye ready/);
  assert.deepEqual((await allTasks(x)).map((k) => k.status), ["review", "review"]);
  assert.deepEqual(x.db().prs.map((p) => p.head).sort(), tasks.map((k) => k.branch).sort());
  assert.equal(git(x.dir, "branch", "--show-current"), "main");
  assert.ok(!fs.existsSync(path.join(x.dir, "same.txt")));
});
test("two agents starting the same task get one worktree", async (t) => {
  const x = makeRepo(t), [a, b] = await Promise.all([x.server(), x.server()]);
  const r = await Promise.all([a.start("Add login", W), b.start("Add login", W)]);
  assert.deepEqual(r.map((y) => y.code).sort(), ["DUPLICATE_TASK", undefined]);
  assert.deepEqual([x.db().issues.length, worktrees(x)], [1, 2]);
});
test("agent dies after the issue is created: the same call finishes with one issue, branch and worktree", async (t) => {
  const x = makeRepo(t, { hangAfterCreate: true }), s = await x.server();
  s.start("Add login", W).catch(() => {});
  while (!x.db().issues.length) await sleep(50);
  await s.client.close();
  x.edit((d) => { d.hangAfterCreate = false; });
  const [task] = await allTasks(x);
  await Project.updateMany({ _id: task.project }, { $set: { "leases.start.until": new Date(0) } });
  await Operation.updateMany({ task: task._id }, { $set: { "leases.run.until": new Date(0) } });
  const r = await (await x.server()).start("Add login", W);
  assert.ok(!r.isError, r.text);
  assert.deepEqual([x.db().issues.length, worktrees(x), (await allTasks(x)).length], [1, 2, 1]);
});
// The states a crash between "issue saved" and "task in progress" can leave behind.
for (const [state, wreck] of Object.entries({
  "the worktree is ready": () => {},
  "only the branch exists": (x, dir) => git(x.dir, "worktree", "remove", dir),
  "the folder was deleted": (x, dir) => fs.rmSync(dir, { recursive: true }),
  "git died while creating it": (x, dir) => {
    git(x.dir, "worktree", "remove", dir);
    git(x.dir, "worktree", "add", "-q", "--detach", "--no-checkout", "--lock", "--reason", "initializing", dir);
  },
}))
  for (const again of [true, false])
    test(`crash recovery when ${state} (repeated with worktree: ${again})`, async (t) => {
      const x = makeRepo(t), s = await x.server(), dir = wtDir(x, "1-add-login");
      await s.start("Add login", W);
      await Task.updateOne({ _id: (await allTasks(x))[0]._id }, { $set: { status: "planning" } });
      wreck(x, dir);
      const r = await s.start("Add login", { worktree: again });
      assert.ok(!r.isError, r.text);
      const [task] = await allTasks(x);
      assert.equal(task.status, "in_progress");
      assert.equal(git(task.worktree, "branch", "--show-current"), "feat/1-add-login");
      assert.equal(git(task.worktree, "status", "--porcelain"), "");
      assert.ok(fs.existsSync(path.join(task.worktree, "a.txt")));
      assert.ok(!git(x.dir, "worktree", "list", "--porcelain").includes("locked"));
      assert.equal(x.db().issues.length, 1);
      if (again) assert.equal(task.worktree, slash(dir));
    });
test("a folder that is in the way is never overwritten", async (t) => {
  const x = makeRepo(t), s = await x.server(), dir = wtDir(x, "1-add-login");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "mine"), "keep");
  assert.equal((await s.start("Add login", W)).code, "WORKTREE_FAILED");
  assert.equal(fs.readFileSync(path.join(dir, "mine"), "utf8"), "keep");
  fs.rmSync(dir, { recursive: true });
  assert.ok(!(await s.start("Add login", W)).isError);
  assert.equal(x.db().issues.length, 1);
});
test("resume points to the other worktree without switching, even when this tree is dirty", async (t) => {
  const x = makeRepo(t), s = await x.server(), dir = slash(wtDir(x, "1-add-login"));
  await s.start("Add login", W);
  fs.writeFileSync(path.join(x.dir, "a.txt"), "dirty");
  fs.writeFileSync(path.join(dir, "wip.txt"), "wip");
  const r = await s.call("resume_task", { branch: "feat/1-add-login" });
  assert.ok(r.text.includes(`Worktree: ${dir}`), r.text);
  assert.match(r.text, /wip\.txt/);
  assert.equal(git(x.dir, "branch", "--show-current"), "main");
  await Task.deleteMany({ _id: (await allTasks(x))[0]._id });
  assert.match((await s.call("resume_task", { branch: "feat/1-add-login" })).text, /dobara banaya/);
  assert.equal((await allTasks(x))[0].worktree, dir, "a rebuilt record knows the real folder");
});
test("resume with a missing worktree folder: says so, checks out here only when asked", async (t) => {
  const x = makeRepo(t), s = await x.server(), dir = wtDir(x, "1-add-login"), branch = "feat/1-add-login";
  await s.start("Add login", W);
  commitIn(dir, "work.txt");
  fs.rmSync(dir, { recursive: true });
  const r = await s.call("resume_task", { branch });
  assert.equal(r.code, "WORKTREE_MISSING");
  assert.match(r.text, /checkout_here: true/);
  assert.equal(git(x.dir, "branch", "--show-current"), "main");
  fs.writeFileSync(path.join(x.dir, "a.txt"), "dirty");
  assert.equal((await s.call("resume_task", { branch, checkout_here: true })).code, "DIRTY_TREE");
  git(x.dir, "checkout", "-q", "a.txt");
  assert.ok(!(await s.call("resume_task", { branch, checkout_here: true })).isError);
  assert.ok(fs.existsSync(path.join(x.dir, "work.txt")), "the commits are still there");
  assert.equal((await allTasks(x))[0].worktree, slash(x.dir));
});
test("conflicts: found without touching the tree, clean merges pass, errors are not 'clean'", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.start();
  commitIn(x.dir, "name with space.txt", "ours");
  commitIn(x.dir, "a.txt", "ours");
  const ours = git(x.dir, "rev-parse", "HEAD");
  assert.deepEqual(await findConflicts(x.dir, "main"), []);
  git(x.dir, "switch", "-q", "main");
  commitIn(x.dir, "a.txt", "theirs");
  commitIn(x.dir, "name with space.txt", "theirs");
  git(x.dir, "push", "-q", "origin", "main");
  git(x.dir, "switch", "-q", "feat/1-add-login");
  assert.deepEqual((await findConflicts(x.dir, "main")).sort(), ["a.txt", "name with space.txt"]);
  assert.match((await s.call("resume_task")).text, /merge conflict hoga: .*a\.txt/);
  assert.deepEqual([git(x.dir, "status", "--porcelain"), git(x.dir, "rev-parse", "HEAD")], ["", ours]);
  await assert.rejects(findConflicts(x.dir, "nope"), { code: "CONFLICT_CHECK_FAILED" });
});
test("hotfix: high priority unless given, bug label, own display name, resumable", async (t) => {
  const x = makeRepo(t), s = await x.server();
  const r = await s.start("Fix payment", { kind: "hotfix" });
  assert.match(r.text, /Labels: bug, high priority/);
  assert.equal(git(x.dir, "branch", "--show-current"), "hotfix/1-fix-payment");
  assert.equal(x.db().discord.sent[0].embeds[0].fields.find((f) => f.name === "Type").value, "Hotfix");
  await Task.deleteMany({ _id: (await allTasks(x))[0]._id });
  assert.match((await s.call("resume_task")).text, /dobara banaya/);
  assert.equal((await allTasks(x))[0].kind, "hotfix");
  assert.match((await s.start("Small", { kind: "hotfix", priority: "low" })).text, /low priority/);
  assert.match((await s.start("Normal")).text, /medium priority/);
});
});
