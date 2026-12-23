import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, test } from "node:test";
import { git, makeRepo } from "./support/harness.mjs";

async function started(t, cfg, over) {
  const x = makeRepo(t, over), s = await x.server();
  if (cfg) x.configure(cfg);
  await s.start();
  x.commit();
  return { x, s, finish: (more) => s.call("finish_task", { summary: "sum", ...more }) };
}

describe("finish", { concurrency: 2 }, () => {
test("configured tests pass: ready PR", async (t) => {
  const { x, finish } = await started(t, { test_command: "exit 0" });
  assert.match((await finish()).text, /review ke liye ready/);
  const [pr] = x.db().prs;
  assert.equal(pr.isDraft, false);
  assert.match(pr.body, /^Closes #1[\s\S]*\| test \| `exit 0` \| ✅ passed \| \d+s \|[\s\S]*## Changes\n```\nf0\./);
  assert.ok(!/claude/i.test(pr.body), "no AI attribution");
  assert.equal((await x.tasks())[0].status, "review");
});
test("configured tests fail: no PR, no push, output stays off Discord", async (t) => {
  const { x, finish } = await started(t, { test_command: "echo DB_PASSWORD=hunter2 && echo odd-private-line && exit 1" });
  const r = await finish();
  assert.equal(r.code, "TESTS_FAILED");
  assert.match(r.text, /odd-private-line/);
  assert.ok(!r.text.includes("hunter2"));
  assert.equal(x.db().prs.length, 0);
  assert.equal(git(x.dir, "ls-remote", "--heads", "origin", "feat/*"), "");
  const sent = JSON.stringify(x.db().discord.sent);
  assert.match(sent, /Tests FAIL/);
  assert.ok(!sent.includes("hunter2"));
  assert.equal((await finish({ test_command: "exit 0" })).code, "TESTS_FAILED", "an agent cannot swap the command");
});
test("no configured tests: draft only, promoted once they pass", async (t) => {
  const { x, finish } = await started(t);
  assert.match((await finish()).text, /DRAFT[\s\S]*NOT RUN/);
  assert.match((await finish({ test_command: "exit 0" })).text, /DRAFT[\s\S]*verified nahi/);
  assert.equal(x.db().prs[0].isDraft, true);
  assert.equal((await x.tasks())[0].status, "in_progress", "a draft is not in review");
  x.configure({ test_command: "exit 0" });
  assert.match((await finish()).text, /review ke liye ready/);
  assert.equal(x.db().prs[0].isDraft, false);
  assert.equal(x.db().prs.length, 1, "same PR all along");
});
test("finish needs commits and a clean tree", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.start();
  assert.equal((await s.call("finish_task", { summary: "s" })).code, "NO_COMMITS");
  fs.writeFileSync(x.dir + "/dirty", "1");
  assert.equal((await s.call("finish_task", { summary: "s" })).code, "DIRTY_TREE");
});
test("PR uses a custom base branch", async (t) => {
  const { x, finish } = await started(t, null, { base: "develop" });
  await finish();
  assert.equal(x.db().prs[0].base, "develop");
});
test("PR failure can be retried", async (t) => {
  const { x, finish } = await started(t, { test_command: "exit 0" });
  x.edit((d) => { d.fail["pr create"] = "HTTP 500"; });
  assert.equal((await finish()).code, "PR_CREATE_FAILED");
  x.edit((d) => { d.fail = {}; });
  assert.ok(!(await finish()).isError);
  assert.equal(x.db().prs.length, 1);
});
test("a conflict with the base blocks the PR before checks run; resolving it unblocks", async (t) => {
  const x = makeRepo(t), s = await x.server();
  x.configure({ test_command: "exit 0" });
  await s.start();
  const edit = (text) => { fs.writeFileSync(x.dir + "/a.txt", text); git(x.dir, "commit", "-qam", text); };
  edit("mine");
  git(x.dir, "switch", "-q", "main");
  edit("theirs");
  git(x.dir, "push", "-q", "origin", "main");
  git(x.dir, "switch", "-q", "feat/1-add-login");
  const r = await s.call("finish_task", { summary: "s" });
  assert.equal(r.code, "MERGE_CONFLICT");
  assert.match(r.text, /a\.txt/);
  assert.equal(git(x.dir, "status", "--porcelain"), "", "working tree untouched");
  assert.equal((await x.tasks())[0].status, "in_progress");
  assert.equal(x.db().prs.length, 0);
  git(x.dir, "merge", "-q", "-X", "ours", "origin/main");
  assert.match((await s.call("finish_task", { summary: "s" })).text, /review ke liye ready/);
});
});
