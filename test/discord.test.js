import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, test } from "node:test";
import { makeRepo } from "./support/harness.mjs";

describe("discord", { concurrency: 4 }, () => {
test("outage: every message is kept and delivered in order, in one ticket", async (t) => {
  const x = makeRepo(t), s = await x.server();
  x.edit((d) => { d.discord.status = 500; });
  assert.match((await s.start()).text, /queue/);
  await s.call("update_task", { note: "first" });
  assert.equal(x.tasks().discord_queue.length, 2);
  x.edit((d) => { d.discord.status = 0; });
  await s.call("update_task", { note: "second" });
  const { sent } = x.db().discord;
  assert.deepEqual(sent.map((m) => m.embeds[0].description), ["desc", "first", "second"]);
  assert.deepEqual(sent.map((m) => m.thread), [null, "T1", "T1"]);
  assert.equal(x.tasks().discord_queue.length, 0);
});
test("two merges during an outage: both messages survive", async (t) => {
  const pr = (n) => ({ url: "u" + n, state: "MERGED" });
  const x = makeRepo(t, { prs: [pr(1), pr(2)] }), s = await x.server();
  x.edit((d) => { d.discord.status = 500; });
  const task = (n) => ({ issue: n, title: "t" + n, status: "review", pr_url: "u" + n, started: new Date().toISOString() });
  fs.writeFileSync(x.state, JSON.stringify({ tasks: { "feat/1-a": task(1), "feat/2-b": task(2) } }));
  await s.call("task_status");
  assert.equal(x.tasks().discord_queue.length, 2);
  x.edit((d) => { d.discord.status = 0; });
  await Promise.all([s.call("task_status"), s.call("task_status")]);
  assert.equal(x.db().discord.sent.length, 2);
  assert.deepEqual(Object.values(x.tasks().tasks).map((y) => y.status), ["done", "done"]);
});
test("text channel works without threads; a bad webhook keeps the message", async (t) => {
  const x = makeRepo(t, { discord: { sent: [], text: true } }), s = await x.server();
  assert.match((await s.start()).text, /Discord: done/);
  x.edit((d) => { d.discord.status = 404; });
  assert.match((await s.call("update_task", { note: "n" })).text, /webhook check/);
  assert.equal(x.tasks().discord_queue.length, 1);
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
  assert.equal(x.tasks().discord_queue, undefined);
});
test("secrets in notes are hidden on GitHub and Discord", async (t) => {
  const x = makeRepo(t), s = await x.server();
  await s.start();
  await s.call("update_task", { note: "used API_KEY=abc123xyz", completed_items: ["one"] });
  assert.ok(!JSON.stringify(x.db()).includes("abc123xyz"));
  assert.match(x.db().issues[0].body, /- \[x\] one\n- \[ \] two/);
});
});
