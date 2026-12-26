import { edit, read, realFetch } from "./support/in-process.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { startServer } from "../src/http/start.js";
import { NotificationJob, Project, Task, TaskEvent, WebhookEvent } from "../src/models/index.js";
import { deliver } from "../src/services/notifications.js";
import { createTask, record, transition } from "../src/services/tasks.js";
import { syncMerged } from "../src/sync.js";
import { sleep } from "../src/util.js";
import { BOT, db } from "./support/harness.mjs";

const SECRET = (process.env.GITHUB_WEBHOOK_SECRET = "test-secret-1");
const sign = (raw, secret = SECRET) => "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");

let n = 0;
let app;
before(db);
after(() => app?.close());

// Every test gets its own GitHub repo, task and PR.
async function setup(t, { status = "review", pr = {}, card = false, ...fields } = {}) {
  app ||= await startServer({ port: 0 });
  const id = ++n;
  const repo = `x/demo${id}`;
  const url = `https://github.com/${repo}/pull/${id}`;
  const branch = `feat/${id}-login`;
  edit((d) => {
    d.issues.push({ number: id, state: "OPEN", updatedAt: "2026-01-01T00:00:00Z" });
    d.prs.push({ url, head: branch, state: "OPEN", isDraft: false, headRefOid: "a".repeat(40), updatedAt: "2026-01-01T00:00:00Z", reviews: [], statusCheckRollup: [], ...pr });
    d.fail = {};
    d.discord.status = 0; // a failed test must not take the next ones with it
  });
  const project = await Project.create({ key: `github.com/${repo}`, name: "demo" });
  const task = await createTask(project, {
    title: `Login ${id}`, kind: "feat", status, branch, base: "main", issue: id, issue_url: `https://github.com/${repo}/issues/${id}`,
    started_at: new Date(Date.now() - 3600_000), checklist: ["one", "two"], pr_url: url, pr_draft: false, ...fields,
    ...(card && { discord: { mode: "thread", thread_id: "T" + id, message_id: "CARD" + id } }),
  });
  const x = {
    id, project, task, url, branch, repo,
    pr: (change) => edit((d) => Object.assign(d.prs.find((p) => p.url === url), change)),
    issue: (change) => edit((d) => Object.assign(d.issues.find((i) => i.number === id), change)),
    now: () => Task.findById(task._id).lean(),
    sent: () => read().discord.sent.filter((m) => m.embeds?.[0].title.includes(`#${id} `)),
    edits: () => read().discord.edits.filter((m) => m.id === "CARD" + id),
    payload: (event, action, more = {}) => {
      const pull_request = { html_url: url, updated_at: "2026-01-01T00:00:00Z", head: { ref: branch, sha: "a".repeat(40), repo: { id } }, ...more.pull_request };
      const body = {
        pull_request: { pull_request },
        pull_request_review: { pull_request, review: { state: "approved", ...more.review } },
        issues: { issue: { number: id, updated_at: "2026-01-01T00:00:00Z", ...more.issue } },
        check_run: { check_run: { head_sha: more.sha || "a".repeat(40), check_suite: { head_branch: branch } } },
        check_suite: { check_suite: { head_sha: more.sha || "a".repeat(40), head_branch: branch } },
      }[event];
      return { action, repository: { id, clone_url: `https://github.com/${repo}.git` }, ...body };
    },
    hook: async (event, action, more = {}) => {
      const delivery = more.delivery || randomUUID();
      const r = await post(x.payload(event, action, more), { event, delivery });
      return { ...r, delivery, done: () => done(delivery) };
    },
  };
  return x;
}

async function post(payload, { event = "pull_request", delivery = randomUUID(), signature, at = app } = {}) {
  const raw = typeof payload === "string" ? payload : JSON.stringify(payload);
  const headers = { "content-type": "application/json", "x-github-event": event, "x-github-delivery": delivery, "x-hub-signature-256": signature ?? sign(raw) };
  if (signature === null) delete headers["x-hub-signature-256"];
  const r = await realFetch(at.url + "/webhooks/github", { method: "POST", headers, body: raw });
  return { status: r.status, body: await r.json() };
}

async function until(check, why = () => "timeout") {
  for (let i = 0; i < 200; i++) {
    const v = await check();
    if (v) return v;
    await sleep(50);
  }
  assert.fail(await why());
}
const event = (delivery_id) => WebhookEvent.findOne({ delivery_id }).lean();
const done = (delivery) => until(async () => { const e = await event(delivery); return e.status !== "received" && e; }, async () => JSON.stringify(await event(delivery)));
const settled = (x) => until(async () => !(await NotificationJob.exists({ task: x.task._id, status: "pending" })) && !(await x.now()).leases?.deliver);
const field = (embed, name) => embed.fields.find((f) => f.name === name)?.value;
const due = (delivery_id) => WebhookEvent.updateOne({ delivery_id }, { $set: { next_attempt_at: new Date(0) } });

describe("webhooks", () => {
test("only signed requests of a sane size get in", async (t) => {
  const x = await setup(t);
  const body = x.payload("pull_request", "closed");
  const count = await WebhookEvent.countDocuments();
  for (const signature of [null, "", "sha256=" + "0".repeat(64), sign(JSON.stringify(body), "other"), sign(JSON.stringify(body) + " ")]) {
    assert.deepEqual(await post(body, { signature }), { status: 401, body: { error: "unauthorized" } });
  }
  const big = "x".repeat(2 * 1024 * 1024 + 1);
  assert.equal((await post(big)).status, 413);
  const stream = new ReadableStream({ start(c) { for (let i = 0; i < 40; i++) c.enqueue(new Uint8Array(64 * 1024)); c.close(); } }); // no content-length
  const r = await realFetch(app.url + "/webhooks/github", { method: "POST", duplex: "half", body: stream, headers: { "x-hub-signature-256": sign("") } }).catch(() => ({ status: 413 }));
  assert.equal(r.status, 413);
  assert.equal((await post("not json")).status, 400);
  assert.equal((await post(body, { delivery: "bad id!" })).status, 400);
  assert.equal(await WebhookEvent.countDocuments(), count);
});
test("without a secret webhooks are off; other routes tell nothing", async (t) => {
  const x = await setup(t);
  process.env.GITHUB_WEBHOOK_SECRET = "";
  try {
    assert.equal((await post(x.payload("pull_request", "closed"), { signature: sign("x", "") })).status, 503);
  } finally {
    process.env.GITHUB_WEBHOOK_SECRET = SECRET;
  }
  const get = async (p) => { const r = await realFetch(app.url + p); return [r.status, await r.json()]; };
  assert.deepEqual(await get("/health"), [200, { ok: true }]);
  assert.equal((await get("/webhooks/github"))[0], 405);
  assert.equal((await get("/constructor"))[0], 404);
});
test("merge: announced once, issue checked, nothing but ids stored; a replay changes nothing", async (t) => {
  const x = await setup(t, { card: true });
  x.pr({ state: "MERGED", mergedAt: "2026-02-01T00:00:00Z" });
  x.issue({ state: "CLOSED" });
  const r = await x.hook("pull_request", "closed", { pull_request: { title: "private title", body: "private body" } });
  assert.deepEqual([r.status, r.body.result], [202, "accepted"]);
  assert.equal((await r.done()).status, "processed");
  await settled(x);
  assert.equal((await x.now()).status, "completed");
  assert.ok(!JSON.stringify(await event(r.delivery)).includes("private"));
  assert.equal((await x.hook("pull_request", "closed", { delivery: r.delivery })).body.result, "duplicate");
  await (await x.hook("pull_request", "closed")).done(); // the same event under a new id
  assert.equal(x.sent().filter((m) => /Merged/.test(m.embeds[0].title)).length, 1);
  assert.equal(field(x.edits().at(-1).embeds[0], "Status"), "✅ Completed");
});
test("ten concurrent copies of one delivery are stored and processed once", async (t) => {
  const x = await setup(t);
  x.pr({ state: "MERGED" });
  const delivery = randomUUID();
  const all = await Promise.all(Array.from({ length: 10 }, () => x.hook("pull_request", "closed", { delivery })));
  assert.equal(all.filter((r) => r.body.result === "accepted").length, 1);
  assert.equal(all.filter((r) => r.body.result === "duplicate").length, 9);
  assert.equal((await done(delivery)).attempts, 1);
});
test("webhook and tool sync at the same moment: one merge, one announcement", async (t) => {
  const x = await setup(t);
  x.pr({ state: "MERGED" });
  x.issue({ state: "CLOSED" });
  const sync = () => syncMerged({ repo: { root: BOT }, project: x.project });
  const hooks = await Promise.all([x.hook("pull_request", "closed"), x.hook("pull_request", "closed"), x.hook("issues", "closed"), sync(), sync(), sync()]);
  await Promise.all(hooks.slice(0, 3).map((h) => h.done()));
  await settled(x);
  assert.equal((await x.now()).status, "completed");
  assert.equal(x.sent().length, 1);
  assert.deepEqual((await TaskEvent.find({ task: x.task._id, type: "status" }).sort({ seq: 1 }).lean()).map((e) => e.to), ["merged", "completed"]);
});
test("late events do not undo a newer state", async (t) => {
  const x = await setup(t);
  // GitHub: closed, then reopened. The "closed" event arrives last.
  await (await x.hook("pull_request", "reopened")).done();
  await (await x.hook("pull_request", "closed")).done();
  assert.equal((await x.now()).status, "review");
  x.pr({ state: "MERGED" });
  await (await x.hook("pull_request", "closed")).done();
  await (await x.hook("pull_request", "converted_to_draft")).done();
  await (await x.hook("pull_request", "opened")).done();
  assert.equal((await x.now()).status, "merged");
});
test("an answer older than the event is not trusted, the event waits", async (t) => {
  const x = await setup(t);
  const r = await x.hook("pull_request", "closed", { pull_request: { updated_at: "2026-03-01T00:00:00Z" } });
  await until(async () => (await event(r.delivery)).last_error);
  assert.match((await event(r.delivery)).last_error, /GITHUB_BEHIND/);
  x.pr({ state: "MERGED", updatedAt: "2026-03-01T00:00:00Z" });
  await due(r.delivery);
  await x.hook("check_run", "completed"); // wakes the queue
  await r.done();
  assert.equal((await x.now()).status, "merged");
});
test("unknown repo, unknown branch, fork and another PR are ignored", async (t) => {
  const x = await setup(t);
  x.pr({ state: "MERGED" });
  const send = async (change) => { const p = x.payload("pull_request", "closed"); change(p); const delivery = randomUUID(); const r = await post(p, { delivery }); return r.body.result === "accepted" ? (await done(delivery)).status : r.body.result; };
  assert.equal(await send((p) => { p.repository.clone_url = "https://github.com/else/where.git"; }), "ignored");
  assert.equal(await send((p) => { p.pull_request.head.ref = "other"; }), "ignored");
  assert.equal(await send((p) => { p.pull_request.html_url += "9"; }), "ignored");
  assert.equal(await send((p) => { p.pull_request.head.repo.id = 999; }), "ignored");
  assert.equal(await send((p) => { p.action = "labeled"; }), "ignored");
  assert.equal((await post({ zen: "hi" }, { event: "ping" })).status, 202);
  assert.equal((await x.now()).status, "review");
});
test("draft and ready follow GitHub", async (t) => {
  const x = await setup(t);
  x.pr({ isDraft: true });
  await (await x.hook("pull_request", "converted_to_draft")).done();
  let now = await x.now();
  assert.deepEqual([now.status, now.pr_draft], ["in_progress", true]);
  x.pr({ isDraft: false });
  await (await x.hook("pull_request", "ready_for_review")).done();
  now = await x.now();
  assert.deepEqual([now.status, now.pr_draft], ["review", false]);
});
test("a PR opened by hand is linked, with the note the reports look for", async (t) => {
  const x = await setup(t, { status: "in_progress", pr_url: undefined, pr: { isDraft: true } });
  await (await x.hook("pull_request", "opened")).done();
  const now = await x.now();
  assert.deepEqual([now.pr_url, now.pr_draft, now.status], [x.url, true, "in_progress"]);
  assert.equal((await TaskEvent.findOne({ task: x.task._id }).sort({ seq: -1 }).lean()).note, `PR ${x.url} (draft)`);
});
test("a ready PR opened by hand moves the task to review", async (t) => {
  const x = await setup(t, { status: "in_progress", pr_url: undefined, pr_draft: undefined });
  await (await x.hook("pull_request", "opened")).done();
  const now = await x.now();
  assert.deepEqual([now.pr_url, now.pr_draft, now.status], [x.url, false, "review"]);
});
test("a PR merged before the task was reopened does not finish it", async (t) => {
  const x = await setup(t, { status: "in_progress", pr_url: undefined, reopened_at: new Date("2026-01-05T00:00:00Z"), pr: { state: "MERGED", mergedAt: "2026-01-02T00:00:00Z" } });
  await (await x.hook("pull_request_review", "submitted")).done();
  const now = await x.now();
  assert.deepEqual([now.status, now.pr_url], ["in_progress", undefined]);
});
test("a card refused while the thread was archived is sent after the next message", async (t) => {
  const x = await setup(t, { card: true });
  const task = await transition(x.task, "in_progress");
  await NotificationJob.updateOne({ task: task._id, seq: 0 }, { $set: { status: "failed" } });
  await record(task, { notify: { embed: { title: `Task #${x.id} — note` } } });
  assert.equal(await deliver(task._id, { force: true }), "done");
  assert.deepEqual([x.sent().length, x.edits().length], [1, 1]);
});
test("reviews: the last opinion of each reviewer counts", async (t) => {
  const x = await setup(t, { card: true });
  const review = (login, state, day) => ({ author: { login }, state, submittedAt: `2026-01-0${day}T00:00:00Z` });
  const reviewed = async (reviews, action = "submitted") => { x.pr({ reviews }); await (await x.hook("pull_request_review", action)).done(); return (await x.now()).review; };
  assert.equal(await reviewed([review("a", "APPROVED", 1)]), "approved");
  assert.equal(await reviewed([review("a", "APPROVED", 1), review("b", "CHANGES_REQUESTED", 2)]), "changes_requested");
  assert.equal(await reviewed([review("a", "APPROVED", 1), review("b", "DISMISSED", 2), review("a", "COMMENTED", 3)], "dismissed"), "approved");
  await settled(x);
  assert.equal(field(x.edits().at(-1).embeds[0], "Code review"), "✅ Approved");
});
test("CI: only checks of the newest commit count", async (t) => {
  const x = await setup(t, { card: true });
  const [a, b] = ["a".repeat(40), "b".repeat(40)];
  const check = (name, conclusion, startedAt = "2026-01-01T00:00:00Z") => ({ name, status: conclusion ? "COMPLETED" : "IN_PROGRESS", conclusion, startedAt });
  const ci = async (event, action, sha) => { await (await x.hook(event, action, { sha })).done(); const c = (await x.now()).ci; return c && [c.state, c.sha]; };
  x.pr({ statusCheckRollup: [check("lint", "SUCCESS"), check("test", null)] });
  assert.deepEqual(await ci("check_run", "completed", a), ["pending", a]);
  x.pr({ statusCheckRollup: [check("lint", "SUCCESS"), check("test", "FAILURE"), check("test", "SUCCESS", "2026-01-02T00:00:00Z")] });
  assert.deepEqual(await ci("check_suite", "completed", a), ["passed", a], "a re-run replaces the failure");
  const run = (id) => ({ workflowName: "CI", detailsUrl: `https://github.com/x/demo/actions/runs/${id}/job/1` });
  x.pr({ statusCheckRollup: [{ ...check("test", "FAILURE"), ...run(1) }, { ...check("test", "SUCCESS", "2026-01-02T00:00:00Z"), ...run(2) }] });
  assert.deepEqual(await ci("check_suite", "completed", a), ["failed", a], "push and pull_request runs are separate");
  x.pr({ headRefOid: b, statusCheckRollup: [] });
  assert.deepEqual(await ci("pull_request", "synchronize"), ["pending", b]);
  assert.deepEqual(await ci("check_suite", "completed", a), ["pending", b], "a late result for the old commit");
  x.pr({ statusCheckRollup: [check("test", "FAILURE"), check("lint", null)] });
  assert.deepEqual(await ci("check_run", "completed", b), ["failed", b]);
  await settled(x);
  assert.equal(field(x.edits().at(-1).embeds[0], "CI"), "❌ Failed (bbbbbbb)");
});
test("a closed PR cancels; reopening on GitHub only tells the user, once", async (t) => {
  const x = await setup(t);
  x.pr({ state: "CLOSED" });
  await (await x.hook("pull_request", "closed")).done();
  assert.equal((await x.now()).status, "cancelled");
  x.pr({ state: "OPEN" });
  await (await x.hook("pull_request", "reopened")).done();
  await (await x.hook("pull_request", "reopened")).done();
  await settled(x);
  assert.equal((await x.now()).status, "cancelled");
  assert.equal(x.sent().length, 1);
  assert.match(x.sent()[0].embeds[0].description, /resume_task.*reopen: true/);
});
test("issue closed: cancels a task without PR, only warns with an open PR; reopened: a note", async (t) => {
  const withPr = await setup(t);
  withPr.issue({ state: "CLOSED" });
  await (await withPr.hook("issues", "closed")).done();
  assert.equal((await withPr.now()).status, "review");
  const x = await setup(t, { status: "in_progress", pr_url: undefined });
  x.issue({ state: "CLOSED", closedAt: "2026-01-01T00:00:00Z" });
  await (await x.hook("issues", "closed")).done();
  assert.equal((await x.now()).status, "cancelled");
  x.issue({ state: "OPEN" });
  await (await x.hook("issues", "reopened")).done();
  assert.equal((await x.now()).status, "cancelled");
  await settled(x);
  assert.deepEqual(x.sent().map((m) => m.embeds[0].title.split("— ")[1]), ["Cancelled", "Issue dobara khul gaya"]);
  // resume_task reopened it: a late "closed" of the old issue or PR must not cancel it again
  x.issue({ state: "CLOSED" });
  x.pr({ state: "CLOSED" });
  await transition(await x.now(), "in_progress", { set: { reopened_at: new Date() } });
  await (await x.hook("issues", "closed")).done();
  await (await x.hook("pull_request", "closed")).done();
  assert.equal((await x.now()).status, "in_progress");
});
test("GitHub outage: the event is kept and works later", async (t) => {
  const x = await setup(t);
  x.pr({ state: "MERGED" });
  edit((d) => { d.fail["pr view"] = "HTTP 401 bad credentials"; });
  const r = await x.hook("pull_request", "closed");
  const waiting = await until(async () => { const e = await event(r.delivery); return e.last_error && e; });
  assert.equal(waiting.status, "received");
  assert.ok(waiting.next_attempt_at > new Date());
  edit((d) => { d.fail = {}; });
  await due(r.delivery);
  await x.hook("check_run", "completed");
  await r.done();
  assert.equal((await x.now()).status, "merged");
});
test("crash after receiving, or in the middle of the work: the next start finishes it, once", async (t) => {
  const x = await setup(t);
  x.pr({ state: "MERGED" });
  await app.close();
  const late = await WebhookEvent.create({ delivery_id: randomUUID(), event: "pull_request", action: "closed", repo: x.project.key, branch: x.branch, pr_url: x.url });
  // claimed by a process that died, and the claim has run out
  const half = await WebhookEvent.create({ delivery_id: randomUUID(), event: "pull_request", action: "closed", repo: x.project.key, branch: x.branch, pr_url: x.url, attempts: 1, next_attempt_at: new Date(Date.now() - 1) });
  const claimed = await WebhookEvent.create({ delivery_id: randomUUID(), event: "issues", action: "closed", repo: x.project.key, issue: x.id, attempts: 1, next_attempt_at: new Date(Date.now() + 60_000) });
  process.env.TASKBOT_WORKER_SECONDS = "3600";
  app = await startServer({ port: 0 });
  process.env.TASKBOT_WORKER_SECONDS = "0";
  await Promise.all([late, half].map((e) => done(e.delivery_id)));
  await settled(x);
  assert.equal((await x.now()).status, "merged");
  assert.equal(x.sent().length, 1);
  assert.equal((await event(claimed.delivery_id)).status, "received", "still claimed by another process");
  // Its worker may still be in the first round and would deliver the messages of the next test. The next setup starts one without a worker.
  await app.close();
  app = undefined;
});
test("card: many changes during an outage become one edit with the last state", async (t) => {
  const x = await setup(t, { card: true, status: "in_progress", pr_url: undefined });
  edit((d) => { d.discord.status = 500; });
  let task = x.task;
  for (const done of [["one"], ["one", "two"]]) task = await record(task, { set: { checklist_done: done } });
  task = await transition(task, "blocked");
  assert.match(await deliver(task._id, { force: true }), /Card ka update queue mein/);
  await transition(task, "in_progress");
  assert.equal(await NotificationJob.countDocuments({ task: task._id }), 1);
  edit((d) => { d.discord.status = 0; });
  assert.equal(await deliver(task._id, { force: true }), "done");
  assert.equal(x.edits().length, 1);
  assert.equal(x.edits()[0].thread, "T" + x.id);
  const [embed] = x.edits()[0].embeds;
  assert.equal(field(embed, "Acceptance criteria"), "✅ one\n✅ two");
  for (const name of ["Project", "Agent", "Priority", "Type", "Branch", "Status", "Duration", "Tests", "Pull Request", "Issue"]) assert.ok(field(embed, name), name);
});
test("card deleted on Discord: messages go on, the card is not tried again", async (t) => {
  const x = await setup(t, { card: true });
  edit((d) => { d.discord.gone = true; });
  const task = await transition(x.task, "in_progress", { notify: { embed: { title: `Task #${x.id} — note` } } });
  assert.equal(await deliver(task._id, { force: true }), "done");
  edit((d) => { d.discord.gone = false; });
  await transition(task, "blocked");
  assert.equal(await NotificationJob.countDocuments({ task: task._id, status: "pending" }), 0);
  assert.deepEqual([x.sent().length, x.edits().length], [1, 0]);
});
for (const order of ["before", "during", "after"]) test(`first card: remembered, shows the state at sending time, has a change made ${order} sending`, async (t) => {
  const x = await setup(t, { status: "in_progress", pr_url: undefined });
  await record(x.task, { notify: { card: true, content: "New development task", threadName: "ticket" } });
  await transition(await x.now(), "blocked");
  const change = () => record(x.task, { set: { checklist_done: ["one"] } });
  if (order === "before") await change();
  const [sending] = await Promise.all([deliver(x.task._id, { force: true }), order === "during" && sleep(5).then(change)]);
  if (order === "after") await change();
  assert.equal(sending, "done");
  await deliver(x.task._id, { force: true });
  assert.equal(field(x.sent()[0].embeds[0], "Status"), "⛔ Blocked");
  const { discord } = await x.now();
  assert.ok(discord.message_id && discord.thread_id);
  const last = read().discord.edits.filter((m) => m.id === discord.message_id).at(-1) || x.sent()[0];
  assert.match(field(last.embeds[0], "Acceptance criteria"), /✅ one/);
});
test("a task from before the live card keeps working without edits", async (t) => {
  const x = await setup(t, { discord: { mode: "thread", thread_id: "OLD" } });
  x.pr({ state: "MERGED" });
  await (await x.hook("pull_request", "closed")).done();
  await settled(x);
  assert.equal(x.sent()[0].thread, "OLD");
  assert.equal(await NotificationJob.countDocuments({ task: x.task._id }), 1);
});
test("server.js runs on its own", async (t) => {
  const child = spawn(process.execPath, ["server.js"], { cwd: BOT, env: { ...process.env, PORT: "0" }, stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => child.kill());
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  const url = await until(() => out.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]);
  await until(async () => (await realFetch(url + "/health")).status === 200);
  assert.equal((await post("{}", { signature: null, at: { url } })).status, 401);
  assert.ok(!out.includes(SECRET));
});
});
