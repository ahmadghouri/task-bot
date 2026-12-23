import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { Task, TaskEvent } from "../src/models/index.js";
import { git, makeRepo } from "./support/harness.mjs";
import { allTasks, commitIn, slash, wtDir } from "./support/tasks.mjs";

const branch = "feat/1-add-login";
const hasBranch = (x) => git(x.dir, "branch", "--list", branch) !== "";
const link = (target, at) => fs.symlinkSync(target, at, "junction");

// A finished task. outcome: MERGED (squash: git itself never sees the branch as merged), CLOSED or OPEN.
async function finished(t, outcome = "MERGED", { worktree = true } = {}) {
  const x = makeRepo(t), s = await x.server();
  x.configure({ test_command: "exit 0" });
  fs.appendFileSync(path.join(x.dir, ".git", "info", "exclude"), "node_modules\n.env\n");
  await s.start("Add login", { worktree });
  const dir = worktree ? wtDir(x, "1-add-login") : x.dir;
  commitIn(dir, "work.txt");
  const done = await s.call("finish_task", { project_dir: dir, summary: "s" });
  assert.ok(!done.isError, done.text);
  const sha = git(dir, "rev-parse", "HEAD");
  x.edit((d) => { Object.assign(d.prs[0], { state: outcome, headRefOid: sha }); if (outcome === "MERGED") d.issues[0].state = "CLOSED"; });
  const clean = (more) => s.call("cleanup_task", { branch, confirm: true, ...more });
  const preview = () => s.call("cleanup_task", { branch });
  // Refused in both modes, and nothing changed.
  const refused = async (why, more) => {
    const p = await s.call("cleanup_task", { branch, ...more });
    assert.ok(!p.isError && why.test(p.text), p.text);
    const r = await clean(more);
    assert.equal(r.code, "CLEANUP_BLOCKED", r.text);
    assert.match(r.text, why);
    assert.ok(hasBranch(x) && fs.existsSync(path.join(dir, "work.txt")));
  };
  return { x, s, dir, sha, clean, preview, refused };
}

describe("cleanup", { concurrency: 2 }, () => {
test("merged: preview changes nothing, confirm removes worktree and local branch only, repeat is harmless", async (t) => {
  const { x, dir, sha, clean, preview } = await finished(t);
  fs.writeFileSync(path.join(dir, ".env"), "SECRET=1");
  fs.mkdirSync(path.join(dir, "node_modules", "pkg"), { recursive: true });
  fs.writeFileSync(path.join(dir, "node_modules", "pkg", "i.js"), "");
  const p = await preview();
  assert.ok(p.text.includes(slash(dir)) && p.text.includes(branch), p.text);
  assert.match(p.text, /ignored files[\s\S]*\.env/);
  assert.ok(!p.text.includes("i.js"));
  assert.ok(fs.existsSync(path.join(dir, ".env")) && hasBranch(x));

  const r = await clean();
  assert.ok(!r.isError && r.text.includes(sha), r.text);
  assert.ok(!fs.existsSync(path.dirname(dir)) && !hasBranch(x));
  assert.match(git(x.dir, "ls-remote", "origin", branch), new RegExp(sha), "the remote branch stays");
  const [task] = await allTasks(x);
  assert.equal(task.worktree, undefined);
  assert.equal(await TaskEvent.countDocuments({ task: task._id, type: "cleanup" }), 1);
  assert.match((await clean()).text, /pehle se saaf/);
  assert.equal(await TaskEvent.countDocuments({ task: task._id, type: "cleanup" }), 1);
});
test("cancelled: only the worktree goes, unpushed commits stay on the branch", async (t) => {
  const { x, s, dir, clean } = await finished(t, "CLOSED");
  commitIn(dir, "unpushed.txt");
  const sha = git(dir, "rev-parse", "HEAD");
  assert.match((await clean()).text, /worktree/);
  assert.ok(!fs.existsSync(dir));
  assert.equal(git(x.dir, "rev-parse", branch), sha);
  assert.ok(!(await s.call("resume_task", { branch, reopen: true })).isError, "it can still be reopened");
  assert.ok(fs.existsSync(path.join(x.dir, "unpushed.txt")));
});
test("merged task without its own worktree: only the branch, once it is not checked out", async (t) => {
  const { x, refused, clean } = await finished(t, "MERGED", { worktree: false });
  await refused(/mein checkout hai/);
  git(x.dir, "switch", "-q", "main");
  assert.ok(!(await clean()).isError);
  assert.ok(!hasBranch(x) && fs.existsSync(path.join(x.dir, "a.txt")));
});
test("refuses active tasks", async (t) => {
  const { refused } = await finished(t, "OPEN");
  await refused(/abhi chal raha hai \(review\)/);
});
test("refuses the main working tree", async (t) => {
  const { x, refused } = await finished(t);
  // a clone whose own folder looks like a task folder
  const dir = path.join(x.box, "odd-worktrees", "1-add-login");
  fs.mkdirSync(path.dirname(dir));
  fs.cpSync(x.dir, dir, { recursive: true });
  await Task.updateOne({ _id: (await allTasks(x))[0]._id }, { $set: { worktree: slash(dir) } });
  await refused(/main working tree hai/, { project_dir: dir });
  assert.ok(fs.existsSync(path.join(dir, ".git")));
});
test("refuses uncommitted, untracked and hidden changes, whatever the user's git settings", async (t) => {
  const { x, dir, refused } = await finished(t);
  git(x.dir, "config", "status.showUntrackedFiles", "no");
  fs.writeFileSync(path.join(dir, "notes.txt"), "precious");
  await refused(/untracked[\s\S]*notes\.txt/);
  fs.rmSync(path.join(dir, "notes.txt"));
  fs.writeFileSync(path.join(dir, "a.txt"), "edited");
  await refused(/uncommitted[\s\S]*a\.txt/);
  git(dir, "update-index", "--skip-worktree", "a.txt");
  await refused(/skip-worktree[\s\S]*a\.txt/);
  assert.equal(fs.readFileSync(path.join(dir, "a.txt"), "utf8"), "edited");
});
test("refuses from inside the worktree, by project_dir and by current directory", async (t) => {
  const { x, dir, refused } = await finished(t);
  await refused(/andar se/, { project_dir: path.join(dir) });
  fs.mkdirSync(path.join(dir, "sub"));
  await refused(/andar se/, { project_dir: path.join(dir, "sub") });
  const inside = await x.server({}, dir);
  const r = await inside.call("cleanup_task", { branch, confirm: true });
  assert.equal(r.code, "CLEANUP_BLOCKED");
  assert.match(r.text, /andar se/);
  await inside.client.close();
  assert.ok(hasBranch(x));
});
test("refuses commits that are not in the merged PR, a PR that is not merged, and an unknown PR state", async (t) => {
  const { x, dir, refused } = await finished(t);
  commitIn(dir, "late.txt");
  await refused(/commits alag hain/);
  x.edit((d) => { d.prs[0].state = "OPEN"; });
  await refused(/merged nahi hai \(OPEN\)/);
  x.edit((d) => { d.fail["pr view"] = "HTTP 401"; });
  await refused(/PR check nahi ho saka/);
});
test("refuses a detached HEAD and a locked worktree", async (t) => {
  const { x, dir, refused } = await finished(t);
  git(x.dir, "worktree", "lock", "--reason", "usb", dir);
  await refused(/locked hai \(usb\)/);
  git(x.dir, "worktree", "unlock", dir);
  git(dir, "switch", "-q", "--detach");
  commitIn(dir, "loose.txt");
  await refused(/detached HEAD/);
});
test("unknown branch", async (t) => {
  const x = makeRepo(t), s = await x.server();
  assert.equal((await s.call("cleanup_task", { branch: "nope", confirm: true })).code, "NO_TASK");
});
test("junctions are unlinked, the folders they point to keep everything", async (t) => {
  const { x, dir, preview, clean } = await finished(t);
  const shared = path.join(x.dir, "node_modules");
  fs.mkdirSync(path.join(shared, "pkg"), { recursive: true });
  fs.writeFileSync(path.join(shared, "pkg", "i.js"), "keep");
  fs.mkdirSync(path.join(dir, "node_modules", "@s"), { recursive: true });
  link(shared, path.join(dir, "node_modules", "@s", "shared"));
  link(path.join(dir, "node_modules", "@s"), path.join(dir, "node_modules", "inner"));
  link(path.join(x.box, "nowhere"), path.join(dir, "node_modules", "dangling"));
  assert.match((await preview()).text, /Bahar jane wale links[\s\S]*shared/);
  const r = await clean();
  assert.ok(!r.isError, r.text);
  assert.ok(!fs.existsSync(dir));
  assert.equal(fs.readFileSync(path.join(shared, "pkg", "i.js"), "utf8"), "keep");
});
test("a junction as node_modules itself", async (t) => {
  const { x, dir, clean } = await finished(t);
  const shared = path.join(x.box, "shared");
  fs.mkdirSync(shared);
  fs.writeFileSync(path.join(shared, "f"), "keep");
  link(shared, path.join(dir, "node_modules"));
  assert.ok(!(await clean()).isError);
  assert.ok(!fs.existsSync(dir));
  assert.equal(fs.readFileSync(path.join(shared, "f"), "utf8"), "keep");
});
test("repeat after a partial failure: worktree already gone, leftovers, branch already gone", async (t) => {
  const { x, dir, clean, preview } = await finished(t);
  git(x.dir, "worktree", "remove", dir);
  fs.mkdirSync(path.join(dir, "node_modules"), { recursive: true });
  fs.writeFileSync(path.join(dir, "node_modules", "left"), "1");
  assert.match((await preview()).text, /adhoora hata hua/);
  assert.equal((await clean()).code, "WORKTREE_LEFTOVER");
  assert.ok(hasBranch(x) && fs.existsSync(path.join(dir, "node_modules", "left")), "never deletes files git no longer knows");
  assert.ok((await allTasks(x))[0].worktree);
  fs.rmSync(path.join(dir, "node_modules", "left"));
  assert.ok(!(await clean()).isError);
  assert.ok(!hasBranch(x) && !fs.existsSync(dir));
  await Task.updateOne({ _id: (await allTasks(x))[0]._id }, { $set: { worktree: slash(dir) } }); // died before the record was saved
  assert.ok(!(await clean()).isError);
  assert.equal((await allTasks(x))[0].worktree, undefined);
});
test("a folder deleted by hand only needs its registration removed", async (t) => {
  const { x, dir, clean } = await finished(t);
  fs.rmSync(dir, { recursive: true });
  assert.ok(!(await clean()).isError);
  assert.ok(!hasBranch(x) && !git(x.dir, "worktree", "list").includes("1-add-login"));
});
});
