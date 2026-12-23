import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { Task, TaskEvent, TaskMemory } from "../src/models/index.js";
import { git, makeRepo } from "./support/harness.mjs";
import { allTasks, commitIn, slash, wtDir } from "./support/tasks.mjs";

const child = (s, title, more = {}) => s.call("create_subtask", { title, description: "part", checklist: ["one"], ...more });
const dirs = { claude: "claude-code", codex: "codex-mcp-client" };
const as = (x, client) => x.server({}, undefined, client);
// A session that ends gives its claim back; until then nobody else gets the task.
async function end(x, s) {
  await s.client.close();
  for (let i = 0; i < 100 && (await x.tasks())[0].leases?.work; i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(!(await x.tasks())[0].leases?.work, "claim given back");
}

describe("context", { concurrency: 2 }, () => {
test("project context: facts only, no webhook URL, changes nothing", async (t) => {
  const x = makeRepo(t, { base: "develop" }), s = await x.server();
  fs.writeFileSync(path.join(x.dir, "package.json"), "{}");
  fs.writeFileSync(path.join(x.dir, "AGENTS.md"), "rules");
  x.commit("b.txt");
  git(x.dir, "push", "-q", "origin", "develop");
  x.configure({ checks: { test: "npm test --token=abcdefgh" } });
  await s.start();
  const r = await s.call("get_project_context");
  assert.deepEqual([r.data.base_branch, r.data.stack, r.data.instruction_files, r.data.discord_configured, r.data.test_check_set], ["develop", ["node"], ["AGENTS.md"], true, true]);
  assert.deepEqual(r.data.active_tasks.map((k) => [k.task, k.branch]), [[1, "feat/1-add-login"]]);
  assert.ok(!/discord\.invalid|abcdefgh/.test(r.text + JSON.stringify(r.data)));
  assert.ok(!(r.text + JSON.stringify(r.data)).includes(slash(x.box)), "a local remote is a folder path");
  x.configure({ checks: { nope: "x" } });
  assert.match((await s.call("get_project_context")).text, /CONFIG_INVALID/);
});
test("find by text, issue and branch; a failed search is not 'not found'", async (t) => {
  const x = makeRepo(t, { issues: [{ number: 1, title: "Fix payment page", body: "", state: "CLOSED", url: "https://github.com/x/demo/issues/1" }] }), s = await x.server();
  await s.start("Add login page");
  const exact = await s.call("find_existing_task", { query: "add  LOGIN page" });
  assert.match(exact.text, /Bilkul isi title ka task chal raha hai: TB-1/);
  assert.deepEqual((await s.call("find_existing_task", { query: "login" })).data.tasks.map((k) => k.task), [1]);
  assert.deepEqual((await s.call("find_existing_task", { query: "payment page fix" })).data.issues.map((i) => [i.number, i.state]), [[1, "CLOSED"]]);
  assert.equal((await s.call("find_existing_task", { query: "invoice export" })).data.found, false);
  assert.match((await s.call("find_existing_task", { issue: 2 })).text, /TB-1[\s\S]*#2 \[open\]/);
  assert.equal((await s.call("find_existing_task", { branch: "feat/2-add-login-page" })).data.tasks[0].task, 1);
  assert.equal((await s.call("find_existing_task", { query: "TB-1" })).data.tasks[0].task, 1);
  assert.match((await s.call("find_existing_task", { branch: "main" })).text, /branch git mein maujood hai/);
  assert.equal((await s.call("find_existing_task")).code, "INPUT_INVALID");
  x.edit((d) => { d.fail["issue list"] = "HTTP 401"; });
  assert.equal((await s.call("find_existing_task", { query: "invoice" })).code, "GITHUB_SEARCH_FAILED");
  assert.equal(x.db().issues.length, 2);
});

test("a subtask gets its own issue, branch and folder; the parent's tree is untouched", async (t) => {
  const x = makeRepo(t), s = await as(x, dirs.codex);
  await s.start("Big job");
  fs.writeFileSync(path.join(x.dir, "a.txt"), "half done");
  const r = await child(s, "Small part");
  assert.ok(!r.isError, r.text);
  assert.deepEqual([r.data.parent, r.data.issue, r.data.branch, r.data.folder], [1, 2, "feat/2-small-part", slash(wtDir(x, "2-small-part"))]);
  assert.equal(fs.readFileSync(path.join(x.dir, "a.txt"), "utf8"), "half done");
  assert.equal(git(x.dir, "branch", "--show-current"), "feat/1-big-job");
  assert.match(x.db().issues[1].body, /Parent task: #1 \(TB-1\)/);
  const [parent, sub] = await allTasks(x);
  assert.deepEqual([String(sub.parent), sub.agent], [String(parent._id), "Codex"]);
  assert.match((await s.call("get_task_context")).text, /Subtask: TB-2 "Small part" \[in_progress\]/);
  assert.match((await s.call("get_task_context", { task: 2 })).text, /Parent: TB-1/);
});
test("subtask duplicates: one winner, one issue, one ticket", async (t) => {
  const x = makeRepo(t), [a, b] = await Promise.all([x.server(), x.server()]);
  await a.start("Big job");
  const r = await Promise.all([child(a, "Small part"), child(b, "small  PART")]);
  assert.deepEqual(r.map((y) => y.code).sort(), ["DUPLICATE_TASK", undefined], r.map((y) => y.text).join("\n"));
  assert.equal((await child(a, "Big job")).code, "DUPLICATE_TASK", "not its own parent");
  assert.equal(x.db().issues.length, 2);
  assert.equal(x.db().discord.sent.length, 2);
  assert.equal((await allTasks(x)).length, 2);
});
test("a subtask that failed half way continues with the same issue", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.start("Big job");
  fs.mkdirSync(wtDir(x, "2-small-part"), { recursive: true });
  fs.writeFileSync(path.join(wtDir(x, "2-small-part"), "in-the-way"), "");
  assert.equal((await child(s, "Small part")).code, "WORKTREE_FAILED");
  fs.rmSync(wtDir(x, "2-small-part"), { recursive: true });
  const r = await child(s, "Small part");
  assert.ok(!r.isError, r.text);
  assert.equal(x.db().issues.length, 2);
  assert.equal((await allTasks(x)).length, 2);
});
test("dependencies warn; unknown ones, closed parents and cycles create nothing", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.start("Big job");
  assert.equal((await child(s, "X", { depends_on: [99] })).code, "TASK_NOT_FOUND");
  assert.equal((await child(s, "X", { parent: 99 })).code, "NO_TASK");
  assert.equal((await child(s, "X", { depends_on: [1] })).code, "LINK_CYCLE", "the parent waits for its subtask");
  assert.ok(!(await child(s, "First")).isError);
  const r = await child(s, "Second", { depends_on: [2] });
  assert.match(r.text, /Dependency: ⚠️ TB-2 "First" abhi mukammal nahi/);
  // TB-3 is under TB-1, and TB-1 waits for all of it: deeper levels must see that too
  assert.equal((await child(s, "Deep", { parent: 3, depends_on: [1] })).code, "LINK_CYCLE");
  assert.equal((await child(s, "Deep", { parent: 2, depends_on: [3] })).code, "LINK_CYCLE", "TB-3 waits for TB-2");
  assert.match((await s.call("resume_task", { project_dir: wtDir(x, "3-second") })).text, /Dependency: ⚠️ TB-2/);
  await Task.updateOne({ _id: (await allTasks(x))[1]._id }, { $set: { status: "completed", active: false } });
  assert.ok(!/Dependency/.test((await s.call("resume_task", { project_dir: wtDir(x, "3-second") })).text));
  assert.equal((await child(s, "Late", { parent: 2 })).code, "PARENT_NOT_OPEN");
  assert.equal(x.db().issues.length, 3);
});

test("handover: another client continues, the record names both, the notes are there", async (t) => {
  const x = makeRepo(t), a = await as(x, dirs.claude);
  await a.start();
  x.commit("work.txt");
  await a.call("save_task_memory", { entries: [{ kind: "decision", text: "Use JWT" }, { kind: "next_step", text: "Write the refresh test" }] });
  await end(x, a);
  const again = await as(x, dirs.claude), same = await again.call("resume_task");
  assert.ok(!same.isError, same.text);
  assert.ok(!/Handover:/.test(same.text), "a new session of the same agent");

  const b = await as(x, dirs.codex);
  assert.match((await b.call("get_task_context")).text, /Use JWT[\s\S]*A work\.txt/);
  assert.equal((await x.tasks())[0].agent, "Claude Code", "reading does not take over");
  assert.equal((await b.call("resume_task")).code, "CLAIMED", "not while the first agent is still open");
  await end(x, again);
  const r = await b.call("resume_task");
  assert.match(r.text, /Handover: Claude Code → Codex, commit [0-9a-f]{7} par/);
  assert.match(r.text, /Write the refresh test/);
  assert.match(r.text, /Record check: ✅/);
  assert.match(r.text, /☐ one/);
  assert.ok(!/Handover:/.test((await b.call("resume_task")).text), "once");
  const [task] = await x.tasks();
  assert.deepEqual([task.agent, task.client], ["Codex", dirs.codex]);
  assert.equal(await TaskEvent.countDocuments({ task: task._id, type: "handover" }), 1);
  assert.equal((await b.call("get_task_context")).data.handovers.length, 1);
});
test("a task from before clients were recorded says so", async (t) => {
  const x = makeRepo(t);
  const old = await as(x, dirs.claude);
  await old.start();
  await end(x, old);
  await Task.updateOne({ _id: (await x.tasks())[0]._id }, { $unset: { client: 1 } });
  assert.match((await (await as(x, "cursor-vscode")).call("resume_task")).text, /Claude Code \(us ka client record mein nahi tha\) → Cursor/);
});
test("resume says what changed: new commits, dirty tree, closed issue, old record", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.start();
  commitIn(x.dir, "later.txt");
  let r = await s.call("resume_task");
  assert.match(r.text, /⚠️ aakhri record [0-9a-f]{7} \(M1\) ke baad 1 naye commit[\s\S]*later\.txt/);
  await s.call("save_task_memory", { entries: [{ kind: "plan", text: "p" }] });
  assert.match((await s.call("resume_task")).text, /Record check: ✅/);
  fs.writeFileSync(path.join(x.dir, "a.txt"), "edited");
  x.edit((d) => { d.issues[0].state = "CLOSED"; });
  await TaskMemory.collection.updateMany({ task: (await x.tasks())[0]._id }, { $set: { created_at: new Date(Date.now() - 10 * 86_400_000) } });
  r = await s.call("resume_task");
  assert.match(r.text, /1 uncommitted changes/);
  assert.match(r.text, /issue #1 GitHub par band hai/);
  assert.match(r.text, /10 din purani/);
  assert.equal((await s.call("get_task_context")).data.check.matches, false);
});
test("resume after a rebase, a reset, and with a commit this clone does not have", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.start();
  commitIn(x.dir, "work.txt");
  await s.call("save_task_memory", { entries: [{ kind: "plan", text: "p" }] });
  git(x.dir, "commit", "-q", "--amend", "-m", "rewritten");
  assert.match((await s.call("resume_task")).text, /ab is branch mein nahi \(rebase ya amend\?\)/);
  await s.call("save_task_memory", { entries: [{ kind: "plan", text: "p2" }] });
  git(x.dir, "reset", "-q", "--hard", "HEAD~1");
  assert.match((await s.call("resume_task")).text, /branch record se peeche hai/);
  await TaskMemory.collection.updateMany({ task: (await x.tasks())[0]._id }, { $set: { commit: "1".repeat(40) } });
  const c = await s.call("get_task_context");
  assert.equal(c.data.check.relation, "missing");
  assert.match(c.text, /is clone mein hai hi nahi/);
});
test("someone else pushed to the branch: said, not hidden", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.start();
  commitIn(x.dir, "work.txt");
  git(x.dir, "push", "-q", "origin", "HEAD");
  const other = path.join(x.box, "other");
  git(x.box, "clone", "-q", "-b", "feat/1-add-login", path.join(x.box, "origin.git"), other);
  for (const [k, v] of [["user.email", "t@example.com"], ["user.name", "t"]]) git(other, "config", k, v);
  commitIn(other, "theirs.txt");
  git(other, "push", "-q", "origin", "HEAD");
  assert.match((await s.call("resume_task")).text, /origin par is branch ka commit alag hai/);
});
test("context of a finished task whose branch is gone", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.start();
  git(x.dir, "switch", "-q", "main");
  git(x.dir, "branch", "-D", "feat/1-add-login");
  const c = await s.call("get_task_context", { task: 1 });
  assert.match(c.text, /is clone mein nahi mili/);
  assert.equal((await s.call("get_task_context", { task: 1, branch: "x" })).code, "INPUT_INVALID");
  assert.equal((await s.call("get_task_context")).code, "NO_TASK");
});
});
