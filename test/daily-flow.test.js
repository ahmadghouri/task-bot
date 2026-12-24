// Tasks from the dashboard, next_task, the GitHub poll, the morning summary, screenshots and phone access.
import { edit, read } from "./support/in-process.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { routes } from "../src/dashboard/routes/tasks.js";
import { NotificationJob, Project, Task } from "../src/models/index.js";
import { pollGitHub } from "../src/services/poll.js";
import { morningSummary } from "../src/services/summary.js";
import { startDashboard } from "./support/dashboard.mjs";
import { BOT, db, git, makeRepo } from "./support/harness.mjs";
import { newProject } from "./support/history.mjs";

const HOUR = 3_600_000;
const box = fs.mkdtempSync(path.join(os.tmpdir(), "taskbot-flow-"));
before(db);
after(() => fs.rmSync(box, { recursive: true, force: true }));
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50)]);

let n = 100;
const put = async (project, more = {}) => {
  const number = ++n, at = new Date("2026-05-09T10:00:00Z");
  const doc = { project: project._id, number, issue: number, title: `t${number}`, title_key: `t${number}`, kind: "feat", priority: "medium", agent: "a", branch: `feat/${number}`, status: "in_progress", active: true, version: 3, checklist: [], created_at: at, updated_at: at, started_at: at, ...more };
  return { ...doc, _id: (await Task.collection.insertOne(doc)).insertedId };
};

test("a task from the dashboard waits in line until an agent takes it", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.call("get_project_context"); // makes the project known
  const project = await Project.findOne({ paths: fs.realpathSync.native(x.dir).replace(/\\/g, "/") }).lean();
  const d = await startDashboard(t, { routes }), b = await d.signedIn("owner");
  const add = (body, who = b) => who.send("POST", "/api/tasks", { project: String(project._id), ...body });
  // the dashboard runs in this process, so its GitHub is the shared fake file; the agent's is x's own
  const made = await add({ title: "Add a search box", description: "On the products page", checklist: ["Input", "Filter", "Input"], priority: "low" });
  assert.deepEqual([made.status, made.json.problem], [200, null], made.text);
  const urgent = await add({ title: "Fix the total", kind: "fix", priority: "high" });
  assert.equal(urgent.status, 200);
  const [first] = await Task.find({ project: project._id }).sort({ number: 1 }).lean();
  assert.deepEqual([first.status, first.issue, first.branch, first.checklist], ["backlog", made.json.issue, undefined, ["Input", "Filter"]]);
  const issue = read().issues.find((i) => i.number === first.issue);
  assert.match(issue.body, /On the products page[\s\S]*- \[ \] Filter/);
  const card = read().discord.sent[0];
  assert.match(JSON.stringify(card.embeds[0].fields), /Kaam shuru hone par banegi/);
  assert.ok(!/undefined/.test(JSON.stringify(card)));

  assert.deepEqual([(await add({ title: " add a  Search box" })).status, (await add({ title: "" })).status, (await add({ title: "a\nb" })).status, (await add({ title: "x", evil: 1 })).status], [409, 400, 400, 400]);
  assert.equal((await b.send("POST", "/api/tasks", { project: String(project._id), title: "y" }, { "X-CSRF-Token": "" })).status, 403);
  assert.equal((await b.send("POST", "/api/tasks", { project: String(project._id), title: "y" }, { Origin: "https://evil.test" })).status, 403);
  assert.equal((await add({ title: "x" }, await d.signedIn("member", { projects: [project._id] }))).status, 403);

  x.edit((f) => { f.issues = read().issues; f.discord.sent = [...read().discord.sent]; });
  const r = await s.call("next_task");
  assert.ok(!r.isError, r.text);
  assert.match(r.text, /Fix the total[\s\S]*Line mein 1 task aur hai/, "high priority first");
  assert.equal(git(x.dir, "branch", "--show-current"), `fix/${urgent.json.issue}-fix-the-total`);
  const taken = await Task.findOne({ project: project._id, title: "Fix the total" }).lean();
  assert.deepEqual([taken.status, taken.issue], ["in_progress", urgent.json.issue]);
  assert.equal(x.db().issues.length, 2, "no second issue");
  assert.match(x.db().discord.sent.at(-1).embeds[0].title, /Kaam shuru/, "the ticket is not posted twice");
  assert.equal((await s.call("next_task")).code, "TASK_UNFINISHED");

  x.commit();
  x.configure({ test_command: "exit 0" });
  await s.call("finish_task", { summary: "s" });
  assert.match((await s.call("next_task")).text, /Add a search box[\s\S]*On the products page[\s\S]*☐ Filter[\s\S]*Line mein 0/);
  assert.equal((await Task.findById(first._id)).agent, "test");
  x.commit();
  await s.call("finish_task", { summary: "s" });
  assert.match((await s.call("next_task")).text, /Line mein koi task nahi/);
});

test("without GitHub the task is kept; start_task makes the issue", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.call("get_project_context");
  const project = await Project.findOne({ paths: fs.realpathSync.native(x.dir).replace(/\\/g, "/") }).lean();
  const d = await startDashboard(t, { routes }), b = await d.signedIn("owner");
  edit((f) => { f.fail = { "issue list": "no network" }; });
  const r = await b.send("POST", "/api/tasks", { project: String(project._id), title: "Later" });
  edit((f) => { f.fail = {}; });
  assert.deepEqual([r.status, r.json.issue, r.json.problem], [200, null, "GITHUB_LATER"]);
  assert.match((await s.start("Later")).text, /Task shuru ho gaya/);
  const task = await Task.findById(r.json.id).lean();
  assert.deepEqual([task.status, task.issue, x.db().issues.length], ["in_progress", 1, 1]);
});

// switched off by the harness; servers started before this line keep that
const switchOn = () => { for (const name of ["TASKBOT_POLL_SECONDS", "TASKBOT_REMIND_HOURS", "TASKBOT_SUMMARY_HOUR"]) delete process.env[name]; };

test("poll: merges, hand-made PRs and closed issues are noticed; one process per round", async () => {
  switchOn();
  const now = new Date();
  const p = await newProject("polled");
  const [merged, byHand, closed, waiting] = [await put(p, { status: "review" }), await put(p), await put(p), await put(p, { status: "backlog", branch: undefined })];
  const url = (t) => `https://github.com/x/polled/pull/${t.number}`;
  await Task.updateOne({ _id: merged._id }, { pr_url: url(merged) });
  edit((d) => {
    d.issues = [merged, byHand, closed, waiting].map((t) => ({ number: t.issue, state: t === byHand ? "OPEN" : "CLOSED", closedAt: "2026-05-10T00:00:00Z" }));
    d.prs = [{ url: url(merged), head: merged.branch, state: "MERGED", mergedAt: "2026-05-10T00:00:00Z" }, { url: url(byHand), head: byHand.branch, state: "OPEN", isDraft: false }];
  });
  await Promise.all([pollGitHub(now), pollGitHub(now)]);
  const status = async (t) => (await Task.findById(t._id)).status;
  assert.deepEqual(await Promise.all([merged, byHand, closed, waiting].map(status)), ["completed", "review", "cancelled", "cancelled"]);
  assert.equal(await NotificationJob.countDocuments({ task: merged._id, "payload.embed.title": /Merged/ }), 1);
  assert.ok(!/undefined/.test(JSON.stringify(await NotificationJob.find({ task: waiting._id }).lean())));

  const late = await put(p);
  edit((d) => { d.issues.push({ number: late.issue, state: "CLOSED" }); });
  await pollGitHub(new Date(+now + 60_000));
  assert.equal(await status(late), "in_progress", "asked a minute ago");
  await pollGitHub(new Date(+now + 121_000));
  assert.equal(await status(late), "cancelled");
  process.env.TASKBOT_POLL_SECONDS = "0";
  const off = await put(p);
  edit((d) => { d.issues.push({ number: off.issue, state: "CLOSED" }); });
  await pollGitHub(new Date(+now + HOUR));
  delete process.env.TASKBOT_POLL_SECONDS;
  assert.equal(await status(off), "in_progress");
});

test("morning summary: once a day, one message per channel, only when there is something", async () => {
  switchOn();
  await Task.deleteMany({});
  await Project.deleteMany({});
  process.env.REPORT_TIMEZONE = "UTC";
  process.env.DISCORD_WEBHOOK_URL_SHOP = "http://discord.invalid/shop";
  const [shop, a, b, empty] = [await newProject("shop"), await newProject("alpha"), await newProject("beta"), await newProject("empty")];
  await put(shop, { title: "Pay *now*", status: "review", pr_url: "https://github.com/x/shop/pull/5" });
  await put(shop, { status: "completed", active: false, title: "Yesterday", merged_at: new Date("2026-05-09T15:00:00Z") });
  await put(shop, { status: "completed", active: false, title: "Long ago", merged_at: new Date("2026-05-01T15:00:00Z") });
  await put(a, { title: "Alpha work" });
  await put(b, { title: "Beta idea", status: "backlog" });
  edit((d) => { d.discord.sent = []; });
  const at = (time) => new Date(`2026-05-10T${time}:00Z`);
  const sent = () => read().discord.sent;
  await morningSummary(at("08:59"));
  await morningSummary(at("22:00"));
  assert.equal(sent().length, 0);

  edit((d) => { d.discord.status = 500; });
  await morningSummary(at("09:00"));
  edit((d) => { d.discord.status = 0; });
  await morningSummary(at("09:05"));
  assert.equal(sent().length, 0, "waits a little after a failure");
  await Promise.all([morningSummary(at("09:11")), morningSummary(at("09:11"))]);
  await morningSummary(at("12:00"));
  const at_shop = sent().filter((m) => m.hook === "/shop"), common = sent().filter((m) => m.hook === "/hook");
  assert.equal(at_shop.length, 1);
  const text = at_shop[0].embeds[0].description;
  assert.match(at_shop[0].embeds[0].title, /1 kaam aap ka/);
  assert.match(text, /Aap ka intezar[\s\S]*pull\/5\) Pay \\\*now\\\*[\s\S]*merge karein[\s\S]*Kal merge hue[\s\S]*Yesterday/);
  assert.ok(!text.includes("Long ago"));
  assert.match(common.map((m) => m.embeds[0].description).join(), /Alpha work[\s\S]*Beta idea|Beta idea[\s\S]*Alpha work/);
  assert.ok(!JSON.stringify(sent()).includes(empty.name));
  const count = sent().length;
  await morningSummary(new Date("2026-05-11T09:00:00Z"));
  assert.ok(sent().length > count, "the next day again");
  process.env.TASKBOT_SUMMARY_HOUR = "off";
  const all = sent().length;
  await morningSummary(new Date("2026-05-12T09:00:00Z"));
  assert.equal(sent().length, all);
  delete process.env.TASKBOT_SUMMARY_HOUR;
  delete process.env.DISCORD_WEBHOOK_URL_SHOP;
});

test("screenshots: Discord always, the pull request only when the repo is private", async (t) => {
  const file = path.join(box, "after.png");
  fs.writeFileSync(file, PNG);
  const shots = [{ file, caption: "Baad mein: [cart]" }];
  const run = async (visibility, config = {}) => {
    const x = makeRepo(t, { visibility }), s = await x.server();
    x.configure({ test_command: "exit 0", ...config });
    await s.start();
    x.commit();
    return { x, s, r: await s.call("finish_task", { summary: "s", screenshots: shots }) };
  };
  const { x, r } = await run("PRIVATE");
  assert.ok(!r.isError, r.text);
  assert.match(x.db().prs[0].body, /## Screenshots[\s\S]*!\[Baad mein:\s+cart\]\(https:\/\/github\.com\/x\/demo\/blob\/task-bot-screenshots\/task-1\/[\w-]+\.png\?raw=true\)/);
  const upload = x.db().api.find((c) => c.method === "PUT");
  assert.deepEqual([upload.input.branch, upload.input.content], ["task-bot-screenshots", PNG.toString("base64")]);
  assert.deepEqual(x.db().api.find((c) => c.url.endsWith("git/commits")).input.parents, [], "nothing in common with the code");
  assert.deepEqual(x.db().discord.sent.at(-1).files, [["1.png", PNG.length]]);

  const open = await run("PUBLIC");
  assert.match(open.r.text, /repo public hai/);
  assert.ok(!open.x.db().api && !/Screenshots/.test(open.x.db().prs[0].body));
  assert.equal(open.x.db().discord.sent.at(-1).files.length, 1);
  assert.match((await run("PUBLIC", { public_screenshots: true })).x.db().prs[0].body, /## Screenshots/);

  const y = makeRepo(t), s = await y.server();
  y.configure({ test_command: "exit 0" });
  await s.start();
  y.commit();
  const text = path.join(box, "secret.png");
  fs.writeFileSync(text, "not a picture");
  for (const bad of [text, path.join(BOT, "package.json"), path.join(box, "none.png"), box]) assert.equal((await s.call("finish_task", { summary: "s", screenshots: [{ file: bad, caption: "x" }] })).code, "SCREENSHOT_INVALID", bad);
  assert.equal(y.db().prs.length, 0);
  y.edit((d) => { d.fail = { "api --method": "boom" }; });
  const still = await s.call("finish_task", { summary: "s", screenshots: shots });
  assert.match(still.text, /PR mein nahi lagin/);
  assert.equal(y.db().prs.length, 1, "the pull request is made anyway");
});

test("phone: private Tailscale address only, and off again", () => {
  const fake = path.join(box, "tailscale.mjs"), log = path.join(box, "calls.json"), env = path.join(box, ".env"), state = path.join(box, "state.json");
  fs.writeFileSync(fake, `import fs from "node:fs"; const a = process.argv.slice(2); fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(a) + "\\n"); if (a[0] === "status") console.log(fs.readFileSync(${JSON.stringify(state)}, "utf8"));`);
  const run = (args = [], status = {}) => {
    fs.writeFileSync(log, "");
    fs.writeFileSync(state, JSON.stringify({ BackendState: "Running", Self: { DNSName: "my-pc.tail1.ts.net." }, CertDomains: ["my-pc.tail1.ts.net"], ...status }));
    const r = spawnSync(process.execPath, [path.join(BOT, "scripts/phone.js"), ...args], { env: { ...process.env, TASKBOT_TAILSCALE: fake, TASKBOT_ENV_FILE: env }, encoding: "utf8" });
    return { code: r.status, out: r.stdout + r.stderr, calls: fs.readFileSync(log, "utf8") };
  };
  fs.writeFileSync(env, "A=1\n");
  for (const status of [{ BackendState: "Stopped" }, { CertDomains: null }, { Self: { DNSName: "evil.example.com." } }]) {
    const r = run([], status);
    assert.equal(r.code, 1);
    assert.ok(!r.calls.includes("serve"));
  }
  assert.equal(fs.readFileSync(env, "utf8"), "A=1\n");
  const on = run();
  assert.equal(on.code, 0, on.out);
  assert.match(on.out, /https:\/\/my-pc\.tail1\.ts\.net/);
  assert.match(on.calls, /\["serve","--bg","http:\/\/127\.0\.0\.1:4781"\]/);
  assert.ok(!on.calls.includes("funnel"));
  assert.equal(fs.readFileSync(env, "utf8"), "A=1\nDASHBOARD_ORIGIN=https://my-pc.tail1.ts.net\nDASHBOARD_ALLOW_REMOTE=true\n");
  assert.equal(run(["--off"]).code, 0);
  assert.equal(fs.readFileSync(env, "utf8"), "A=1\n");
});
