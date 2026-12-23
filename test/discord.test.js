import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { webhookName } from "../src/discord.js";
import { NotificationJob, Project } from "../src/models/index.js";
import { makeRepo } from "./support/harness.mjs";

describe("discord", { concurrency: 2 }, () => {
test("outage: every message is kept and delivered in order, in one ticket", async (t) => {
  const x = makeRepo(t), s = await x.server();
  x.edit((d) => { d.discord.status = 500; });
  assert.match((await s.start()).text, /queue/);
  await s.call("update_task", { note: "first" });
  assert.equal(await x.queued(), 2);
  x.edit((d) => { d.discord.status = 0; });
  await s.call("update_task", { note: "second" });
  const { sent } = x.db().discord;
  assert.deepEqual(sent.map((m) => m.embeds[0].description), ["desc", "first", "second"]);
  assert.deepEqual(sent.map((m) => m.thread), [null, "T1", "T1"]);
  assert.equal(await x.queued(), 0);
});
test("merge during an outage: announced once, later, by the worker", async (t) => {
  const x = makeRepo(t), s = await x.server();
  x.configure({ test_command: "exit 0" });
  await s.start();
  x.commit();
  await s.call("finish_task", { summary: "s" });
  x.edit((d) => { d.discord.status = 500; d.prs[0].state = "MERGED"; d.issues[0].state = "CLOSED"; });
  await Promise.all([s.call("task_status"), s.call("task_status")]);
  assert.equal((await x.tasks())[0].status, "completed");
  assert.equal(await x.queued(), 1);
  x.edit((d) => { d.discord.status = 0; });
  await NotificationJob.updateMany({ task: (await x.tasks())[0]._id }, { next_attempt_at: new Date(0) });
  await (await x.server({ TASKBOT_WORKER_SECONDS: "1" })).client.listTools(); // a fresh process, no tool call
  for (let i = 0; i < 50 && (await x.queued()); i++) await new Promise((r) => setTimeout(r, 200));
  assert.equal(x.db().discord.sent.filter((m) => /Merged/.test(m.embeds[0].title)).length, 1);
});
test("text channel works without threads; a bad webhook keeps the message", async (t) => {
  const x = makeRepo(t, { discord: { sent: [], text: true } }), s = await x.server();
  assert.match((await s.start()).text, /Discord: done/);
  x.edit((d) => { d.discord.status = 404; });
  assert.match((await s.call("update_task", { note: "n" })).text, /webhook check/);
  assert.equal(await x.queued(), 1);
});
test("the first card follows the task: checklist, tests, PR and status", async (t) => {
  const x = makeRepo(t), s = await x.server();
  const card = () => Object.fromEntries(x.db().discord.edits.at(-1).embeds[0].fields.map((f) => [f.name, f.value]));
  x.configure({ test_command: "exit 0" });
  await s.start();
  await s.call("update_task", { note: "n", completed_items: ["one"] });
  assert.equal(card()["Acceptance criteria"], "✅ one\n⬜ two");
  x.commit();
  await s.call("finish_task", { summary: "s" });
  assert.deepEqual([card().Status, card().Tests], ["🟣 Review", "Tests: ✅ passed"]);
  assert.match(card()["Pull Request"], /pull\/100/);
  assert.ok(x.db().discord.edits.every((e) => e.id === "M1" && e.thread === "T1"));
  x.edit((d) => { Object.assign(d.prs[0], { reviewDecision: "APPROVED", headRefOid: "c".repeat(40), statusCheckRollup: [{ name: "ci", status: "COMPLETED", conclusion: "FAILURE" }] }); });
  assert.match((await s.call("task_status")).text, /Review: ✅ Approved CI: ❌ Failed/); // without any webhook
});
test("a rejected message does not block the next ones", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.start();
  x.edit((d) => { d.discord.status = 400; });
  assert.match((await s.call("update_task", { note: "bad" })).text, /error 400/);
  x.edit((d) => { d.discord.status = 0; });
  assert.match((await s.call("update_task", { note: "good" })).text, /Discord: done/);
});
test("no webhook: GitHub part still works, nothing piles up", async (t) => {
  const x = makeRepo(t, { env: { DISCORD_WEBHOOK_URL: "" } }), s = await x.server();
  assert.match((await s.start()).text, /Discord skip/);
  assert.equal(await x.queued(), 0);
});
test("a project with its own webhook posts there, the others in the common channel", async (t) => {
  assert.equal(webhookName("my-shop.app"), "DISCORD_WEBHOOK_URL_MY_SHOP_APP");
  const x = makeRepo(t), common = await x.server();
  await common.call("get_project_context");
  const { name } = await Project.findById((await common.start(), (await x.tasks())[0].project)).lean();
  assert.equal(x.db().discord.sent[0].hook, "/hook");
  const y = makeRepo(t), s = await y.server({ DISCORD_WEBHOOK_URL: "", [webhookName(name)]: "http://discord.invalid/own" });
  assert.match((await s.start()).text, /Discord: done/, "no common channel is needed");
  await s.call("update_task", { note: "n" });
  assert.deepEqual(y.db().discord.sent.map((m) => m.hook), ["/own", "/own"]);
  assert.match((await s.call("get_project_context")).text, /Discord: apna channel/);
  const other = makeRepo(t), z = await other.server({ DISCORD_WEBHOOK_URL_SOMETHING_ELSE: "http://discord.invalid/else" });
  await z.start();
  assert.equal(other.db().discord.sent[0].hook, "/hook");
});
test("secrets in notes are hidden on GitHub and Discord", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.start();
  await s.call("update_task", { note: "used API_KEY=abc123xyz", completed_items: ["one"] });
  assert.ok(!JSON.stringify(x.db()).includes("abc123xyz"));
  assert.match(x.db().issues[0].body, /- \[x\] one\n- \[ \] two/);
});
});
