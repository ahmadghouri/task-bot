import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { before, describe, test } from "node:test";
import { contradiction, nameKey, reviewState } from "../src/domain/team.js";
import { taskCard } from "../src/cards/task-card.js";
import { taskDetail } from "../src/dashboard/data/task-detail.js";
import { Task, TaskEvent, TaskReview, Team } from "../src/models/index.js";
import { BOT, db, git, makeRepo } from "./support/harness.mjs";
import { allTasks, commitIn } from "./support/tasks.mjs";

before(db);
const OK = { checks: { test: "node -e 0" } };
const MAJOR = { severity: "major", text: "Wrong total for an empty cart", file: "f1", line: 1 };
const head = (dir) => git(dir, "rev-parse", "HEAD");
const good = (r) => { assert.ok(!r.isError, r.text); return r; };

// Coder with one commit and a team. Every role has its own server, so its own session.
async function setup(t, { config = {}, tester = false } = {}) {
  const x = makeRepo(t);
  x.configure({ ...OK, ...config });
  const coder = await x.server();
  good(await coder.start("Cart total"));
  x.commit("f1");
  good(await coder.call("start_team", { agent: "coder-1", tester }));
  const other = await x.server({}, undefined, "codex");
  const task = async () => (await allTasks(x))[0];
  const join = (name = "rev-1", s = other) => s.call("join_team", { task: 1, role: "reviewer", agent: name });
  const review = (verdict, more = {}, s = other) => s.call("submit_review", { task: 1, agent: "rev-1", commit: head(x.dir), verdict, summary: "Read the diff", findings: verdict === "approve" ? [] : [MAJOR], ...more });
  return { x, coder, other, task, join, review };
}

test("rules: names, contradictions, a review counts for one commit", () => {
  assert.equal(nameKey("Coder-1"), nameKey(" coder 1"));
  assert.equal(nameKey("Ｃoder"), "coder", "full-width letters are the same letters");
  assert.match(contradiction({ verdict: "approve", findings: [MAJOR] }), /major/);
  assert.match(contradiction({ verdict: "changes_requested", findings: [] }), /finding lazmi/);
  assert.match(contradiction({ verdict: "approve", findings: [{ severity: "minor", line: 3 }] }), /file/);
  assert.equal(contradiction({ verdict: "approve", findings: [{ severity: "minor" }] }), null);
  assert.deepEqual([reviewState(null, "a"), reviewState({ commit: "b", verdict: "approve" }, "a"), reviewState({ commit: "a", verdict: "approve" }, "a"), reviewState({ commit: "a", verdict: "changes_requested" }, "a")],
    ["none", "stale", "approved", "changes_requested"]);
});

describe("team", { concurrency: 2 }, () => {
test("without the setting and without a team finish_task is as before", async (t) => {
  const x = makeRepo(t);
  x.configure(OK);
  const s = await x.server();
  await s.start();
  x.commit();
  assert.match(good(await s.call("finish_task", { summary: "s" })).text, /review ke liye ready[\s\S]*Ab user PR review/);
  assert.equal(x.db().prs[0].isDraft, false);
  assert.doesNotMatch(x.db().prs[0].body, /Agent review/);
  assert.equal((await s.call("join_team", { role: "reviewer", agent: "r" })).code, "NO_TEAM");
});
test("require_review: draft until the pushed commit is approved, and draft again after a new commit", async (t) => {
  const { x, coder, join, review, task } = await setup(t, { config: { require_review: true } });
  const first = good(await coder.call("finish_task", { summary: "s" }));
  assert.match(first.text, /DRAFT[\s\S]*require_review on hai/);
  assert.match(x.db().prs[0].body, /## Agent review\n⚠️ Not approved: no agent review has been recorded/);
  assert.equal((await task()).status, "in_progress");

  const j = good(await join());
  assert.equal(j.data.commit, head(x.dir));
  assert.deepEqual(j.data.files, [{ change: "A", file: "f1" }]);
  assert.match(j.text, /Reviewer ke qaide/);
  assert.match(good(await review("approve")).text, /Approved/);
  good(await coder.call("finish_task", { summary: "s" }));
  assert.equal(x.db().prs[0].isDraft, false);
  assert.match(x.db().comments.at(-1), /✅ Approved at `[0-9a-f]{7}` by "rev-1" \(round 1\)/);
  assert.deepEqual([(await task()).status, (await task()).team.pushed, (await task()).team.stale], ["review", true, false]);

  x.commit("f2");
  good(await coder.call("finish_task", { summary: "s" }));
  assert.equal(x.db().prs[0].isDraft, true, "a new commit ends the approval");
  assert.match(x.db().comments.at(-1), /Not approved: the last agent review .* covers/);
  assert.equal((await task()).team.stale, true);
  assert.ok(!x.db().prs.some((p) => p.state === "MERGED"));
});
test("a wrong setting stops finish_task, it is never read as off", async (t) => {
  const { x, coder } = await setup(t);
  for (const bad of [{ require_review: "yes" }, { max_review_rounds: 0 }]) {
    fs.writeFileSync(path.join(x.dir, ".taskbot.json"), JSON.stringify({ ...OK, ...bad }));
    assert.equal((await coder.call("finish_task", { summary: "s" })).code, "CONFIG_INVALID");
  }
  assert.equal(x.db().prs.length, 0);
});
test("one name has one role; a review needs a joined reviewer and the current commit", async (t) => {
  const { x, coder, other, join, review } = await setup(t);
  assert.equal((await join("Coder 1")).code, "ROLE_CONFLICT");
  assert.equal((await review("approve")).code, "NOT_REVIEWER");
  assert.equal((await review("approve", { agent: "coder-1" })).code, "NOT_REVIEWER");
  good(await join());
  assert.equal((await coder.call("start_team", { agent: "REV_1", tester: false })).code, "ROLE_CONFLICT");
  assert.equal((await other.call("join_team", { task: 1, role: "coder", agent: "third" })).code, "CLAIMED", "the coder's claim protects the role");
  assert.equal((await Team.findOne({ "members.name": "third" }).lean()), null, "a refused join keeps no name");
  const old = head(x.dir);
  x.commit("f2");
  const r = await review("approve", { commit: old });
  assert.equal(r.code, "REVIEW_OUTDATED");
  assert.ok(r.text.includes(head(x.dir)));
  assert.equal((await review("approve", { findings: [MAJOR] })).code, "REVIEW_INVALID");
  assert.equal((await review("changes_requested", { findings: [{ ...MAJOR, file: "nope.js" }] })).code, "FINDING_INVALID");
  assert.ok((await review("approve", { commit: "abc1234" })).isError, "a short sha is refused");
  assert.equal(await TaskReview.countDocuments({ commit: { $in: [old, head(x.dir)] } }), 0);
});
test("findings reach the coder cleaned, a repeated call stores nothing twice", async (t) => {
  const { x, coder, join, review, task } = await setup(t);
  good(await join());
  const secret = { findings: [{ ...MAJOR, text: "Total is wrong, API_TOKEN=abcdef123456 is logged for a@b.com" }] };
  good(await review("changes_requested", secret));
  assert.equal(good(await review("changes_requested", secret)).data.repeated, true);
  assert.equal((await review("changes_requested")).code, "REVIEW_EXISTS");
  const { _id } = await task();
  const rows = await TaskReview.find({ task: _id }).lean();
  assert.equal(rows.length, 1);
  assert.doesNotMatch(JSON.stringify(rows), /abcdef123456|a@b\.com/);
  assert.equal((await Team.findOne({ task: _id }).lean()).rounds_used, 1);
  const c = good(await coder.call("join_team", { role: "coder", agent: "coder-1" }));
  assert.match(c.text, /hukm nahi[\s\S]*\[major\] f1:1: Total is wrong/);
  assert.match(good(await coder.call("get_task_context")).text, /## Team[\s\S]*changes requested/);
  assert.doesNotMatch(JSON.stringify(x.db().comments), /Total is wrong/, "findings are not posted on GitHub, which may be public");
});
test("rounds are bounded: the last one blocks the task and only more_rounds opens it", async (t) => {
  const { x, coder, join, review, task } = await setup(t, { config: { max_review_rounds: 2 } });
  good(await join());
  assert.equal((await coder.call("start_team", { agent: "coder-1", tester: false, more_rounds: true })).code, "ROUNDS_LEFT");
  good(await review("changes_requested"));
  x.commit("f2");
  const last = good(await review("changes_requested"));
  assert.equal(last.data.blocked, true);
  assert.equal((await task()).status, "blocked");
  assert.ok(x.db().discord.sent.some((m) => /rounds khatam/.test(JSON.stringify(m))));
  good(await coder.call("update_task", { note: "go on", status: "in_progress" }));
  x.commit("f3");
  assert.equal((await review("approve")).code, "ROUNDS_EXHAUSTED");
  assert.equal((await join()).code, "ROUNDS_EXHAUSTED");
  assert.equal(good(await coder.call("start_team", { agent: "coder-1", tester: false, more_rounds: true })).data.rounds_allowed, 4);
  good(await review("approve"));
});
test("agents that join at the same moment all get in", async (t) => {
  const { x, other, join, task } = await setup(t);
  const third = await x.server();
  (await Promise.all([join("rev-1", other), join("rev-2", third), join("rev-3", other), join("rev-4", third)])).forEach(good);
  assert.equal((await Team.findOne({ task: (await task())._id }).lean()).members.length, 5);
});
test("two reviews at once: one counts", async (t) => {
  const { x, other, join, task } = await setup(t);
  good(await join());
  const third = await x.server();
  good(await join("rev-2", third));
  const send = (s, agent) => s.call("submit_review", { task: 1, agent, commit: head(x.dir), verdict: "changes_requested", summary: `by ${agent}`, findings: [MAJOR] });
  const r = await Promise.all([send(other, "rev-1"), send(third, "rev-2")]);
  assert.deepEqual(r.map((y) => y.code).sort(), ["REVIEW_EXISTS", undefined]);
  const { _id, team } = await task();
  assert.deepEqual([await TaskReview.countDocuments({ task: _id }), team.round], [1, 1]);
});
test("tester: own worktree, no own PR, the tests end with the coder's PR", async (t) => {
  const { x, coder, other, task } = await setup(t, { tester: true });
  const again = good(await coder.call("start_team", { agent: "coder-1" }));
  assert.deepEqual([again.data.tester_task, x.db().issues.length], [2, 2], "repeating makes no second subtask");
  const j = good(await other.call("join_team", { task: 1, role: "tester", agent: "tess" }));
  const dir = j.data.folder;
  assert.notEqual(path.resolve(dir), path.resolve(x.dir));
  assert.equal((await other.call("join_team", { task: 1, role: "reviewer", agent: "tess" })).code, "ROLE_CONFLICT");
  assert.equal((await coder.call("join_team", { task: 1, role: "tester", agent: "someone" })).code, "CLAIMED");
  git(dir, "merge", "-q", j.data.code_branch);
  commitIn(dir, "f1.test");
  assert.equal((await other.call("finish_task", { project_dir: dir, summary: "s" })).code, "TEAM_TESTS");
  assert.match(good(await coder.call("join_team", { role: "coder", agent: "coder-1" })).text, /kaam jari, 1 commit coder ki branch mein nahi/);

  assert.match(good(await coder.call("finish_task", { summary: "s" })).text, /1 commit is PR mein nahi/);
  let sub = (await allTasks(x))[1];
  assert.equal(sub.status, "in_progress");
  good(await other.call("update_task", { project_dir: dir, note: "done", completed_items: sub.checklist }));
  git(x.dir, "merge", "-q", j.data.branch);
  assert.match(good(await coder.call("finish_task", { summary: "s" })).text, /tests isi PR mein hain/);
  assert.match(x.db().prs[0].body, /^Closes #2\nCloses #1/);
  sub = (await allTasks(x))[1];
  assert.deepEqual([sub.status, sub.pr_url], ["review", x.db().prs[0].url]);

  x.edit((d) => { Object.assign(d.prs[0], { state: "MERGED", headRefOid: head(x.dir) }); d.issues.forEach((i) => { i.state = "CLOSED"; }); });
  await coder.call("task_status");
  assert.deepEqual((await allTasks(x)).map((k) => k.status), ["completed", "completed"]);
  good(await other.call("release_task", { task: 2 }));
  const plan = good(await coder.call("cleanup_task", { branch: j.data.branch }));
  assert.doesNotMatch(plan.text, /Rukawat/);
  assert.equal((await task()).status, "completed");
});
test("start_team interrupted before the subtask was linked uses the same subtask again", async (t) => {
  const { x, coder, task } = await setup(t, { tester: true });
  await Team.updateOne({ task: (await task())._id }, { $unset: { tester_task: 1 } });
  assert.equal(good(await coder.call("start_team", { agent: "coder-1" })).data.tester_task, 2);
  assert.equal(x.db().issues.length, 2);
  const two = await Promise.all([1, 2].map(() => coder.call("start_team", { agent: "coder-1" })));
  two.forEach(good);
  assert.equal((await allTasks(x)).length, 2);
});
test("same session is recorded; dashboard and card show the state", async (t) => {
  const { x, coder, join, review, task } = await setup(t, { tester: true });
  good(await join("rev-1", coder));
  const r = good(await review("approve", { findings: [{ severity: "minor", text: "Name could be clearer" }] }, coder));
  assert.equal(r.data.same_session, true);
  assert.match(r.text, /sabit nahi kar sakta/);
  const saved = await task();
  const d = await taskDetail({ projects: [saved.project] }, { id: String(saved._id) });
  assert.deepEqual(d.team.members.map((m) => [m.role, m.name]), [["coder", "coder-1"], ["reviewer", "rev-1"]]);
  assert.deepEqual([d.team.tester_task.number, d.team.reviews_total, d.team.reviews[0].current, d.team.reviews[0].same_session], [2, 1, true, true]);
  assert.deepEqual(JSON.parse(JSON.stringify(d.team)), d.team);
  assert.ok(!JSON.stringify(d.team).includes("sessions"));
  const field = (k) => taskCard(k, "demo").fields.find((f) => f.name === "Agent review").value;
  assert.match(field(saved), /✅ Approved \([0-9a-f]{7}\)$/);
  assert.match(field({ ...saved, team: { ...saved.team, stale: true } }), /dobara review/);
  assert.ok(await TaskEvent.exists({ task: saved._id, note: /Agent review 1\/3: approve/ }));
  assert.equal((await Task.findById(saved._id).lean()).status, "in_progress", "an approval changes no status");

  // A push without the bot after the approval.
  fs.writeFileSync(path.join(x.dir, ".taskbot.json"), JSON.stringify({ ...OK, require_review: true }));
  good(await coder.call("finish_task", { summary: "s" }));
  x.edit((d) => { d.prs[0].headRefOid = "f".repeat(40); });
  await coder.call("task_status");
  assert.equal((await task()).team.stale, true);
});
test("setup_project installs the subagents only when asked and never over the user's own", async (t) => {
  const x = makeRepo(t);
  const s = await x.server();
  const at = (f) => path.join(x.dir, ".claude", "agents", f);
  good(await s.call("setup_project"));
  assert.ok(!fs.existsSync(at("task-bot-reviewer.md")));
  fs.mkdirSync(path.dirname(at("x")), { recursive: true });
  fs.writeFileSync(at("task-bot-tester.md"), "mine");
  assert.match(good(await s.call("setup_project", { team_agents: true })).text, /project ki apni file/);
  assert.equal(fs.readFileSync(at("task-bot-tester.md"), "utf8"), "mine");
  assert.match(fs.readFileSync(at("task-bot-reviewer.md"), "utf8"), /^---\nname: task-bot-reviewer\ndescription: .+\ntools: .+\n---\n/);
  assert.equal(git(x.dir, "status", "--porcelain", "--", ".claude/agents/task-bot-reviewer.md"), "", "ignored by git");
  assert.doesNotMatch(fs.readFileSync(path.join(BOT, "templates/agents/task-bot-reviewer.md"), "utf8").match(/tools: .+/)[0], /Edit|Write/);
});
});
