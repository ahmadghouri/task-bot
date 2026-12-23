import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { before, beforeEach, test } from "node:test";
import { createClient } from "../src/discord-bot/client.js";
import { commands, definitions } from "../src/discord-bot/commands.js";
import { readBotConfig } from "../src/discord-bot/config.js";
import { handleCommand } from "../src/discord-bot/handle.js";
import { splitMessage } from "../src/discord-bot/split.js";
import { AuditLog, NotificationJob, Project, Task, TaskEvent } from "../src/models/index.js";
import { BOT, db } from "./support/harness.mjs";
import { addTask, newProject } from "./support/history.mjs";

const id = (n) => String(n).repeat(18);
const GUILD = id(1), USER = id(2), CHANNEL = id(3);
const config = { guild: GUILD, users: new Set([USER]), channels: new Set([CHANNEL]) };
const SETTINGS = { DISCORD_BOT_TOKEN: "test-token", DISCORD_GUILD_ID: GUILD, DISCORD_ALLOWED_USERS: `${USER}, ${id(4)}`, DISCORD_ALLOWED_CHANNELS: CHANNEL };

before(db);
beforeEach(() => Promise.all([Project, Task, TaskEvent, AuditLog, NotificationJob].map((m) => m.collection.deleteMany({}))));

async function use(commandName, options = {}, over = {}) {
  const sent = [];
  const send = (how) => async (m) => { sent.push({ how, ...m }); };
  await handleCommand({
    commandName, guildId: GUILD, channelId: CHANNEL, user: { id: USER },
    options: { data: Object.entries(options).map(([name, value]) => ({ name, value })) },
    reply: send("reply"), deferReply: send("defer"), editReply: send("edit"), followUp: send("follow"), ...over,
  }, config);
  return { sent, text: sent.map((m) => m.content || "").join("\n").trim() };
}
const now = Date.now();
const ago = (hours) => new Date(now - hours * 3600_000);

test("settings: missing or wrong ones stop the bot, empty lists allow nobody", () => {
  Object.assign(process.env, SETTINGS);
  assert.deepEqual([...readBotConfig().users], [USER, id(4)]);
  for (const [name, value] of [["DISCORD_BOT_TOKEN", ""], ["DISCORD_GUILD_ID", ""], ["DISCORD_ALLOWED_USERS", ""], ["DISCORD_ALLOWED_USERS", " , "], ["DISCORD_ALLOWED_CHANNELS", ""], ["DISCORD_ALLOWED_CHANNELS", "general"]]) {
    process.env[name] = value;
    assert.throws(readBotConfig, (e) => e.code === "DISCORD_CONFIG" && e.message.includes(name), `${name}='${value}'`);
    process.env[name] = SETTINGS[name];
  }
  const r = spawnSync(process.execPath, [path.join(BOT, "discord-bot.js")], { encoding: "utf8", env: { ...process.env, DISCORD_ALLOWED_USERS: "" } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /DISCORD_ALLOWED_USERS khali hai/);
});
test("other users, channels, categories and servers are refused, privately and with an audit entry", async () => {
  await addTask(await newProject("hidden"), "Secret plan", [[ago(1), { to: "in_progress" }]]);
  const cases = [
    [{ user: { id: id(9) } }, "USER_NOT_ALLOWED"],
    [{ channelId: id(9) }, "CHANNEL_NOT_ALLOWED"],
    [{ channelId: id(9), channel: { isThread: () => false, parentId: CHANNEL } }, "CHANNEL_NOT_ALLOWED"],
    [{ guildId: id(9) }, "GUILD_NOT_ALLOWED"],
  ];
  for (const [over, code] of cases) {
    const { sent } = await use("tasks", {}, over);
    assert.equal(sent.length, 1);
    assert.deepEqual([sent[0].how, sent[0].flags], ["reply", 64], "ephemeral");
    assert.doesNotMatch(sent[0].content, /Secret|hidden/);
    const entry = await AuditLog.findOne().sort({ _id: -1 }).lean();
    assert.deepEqual([entry.action, entry.ok, entry.code, entry.actor], ["discord:/tasks", false, code, `discord:${over.user?.id || USER}`]);
  }
  assert.match((await use("tasks", {}, { channelId: id(9), channel: { isThread: () => true, parentId: CHANNEL } })).text, /Secret plan/, "a thread of an allowed channel");
  assert.equal((await AuditLog.findOne().sort({ _id: -1 }).lean()).ok, true);
});
test("every command answers sensibly without any data", async () => {
  for (const [name, expected] of [["tasks", /Koi task/], ["status", /Koi project/], ["blocked", /blocked nahi/], ["review", /intezar mein nahi/], ["today", /No projects are recorded/], ["weekly", /No projects are recorded/], ["resume", /TB-1 nahi mila/]])
    assert.match((await use(name, name === "resume" ? { task: 1 } : {})).text, expected, name);
});
test("commands show the right tasks", async () => {
  const a = await newProject("shop"), b = await newProject("blog");
  const open = await addTask(a, "Add *cart*", [[ago(5), { to: "in_progress" }]]);
  const stuck = await addTask(a, "Pay", [[ago(5), { to: "in_progress" }], [ago(2), { to: "blocked", note: "Client ka jawab, TOKEN=abcdef99" }]]);
  const pr = await addTask(b, "Feed", [[ago(4), { to: "review", note: "PR https://github.com/x/blog/pull/8" }]], { pr_url: "https://github.com/x/blog/pull/8" });
  await NotificationJob.create({ project: a._id, task: open._id, seq: 9, payload: {} });

  const tasks = (await use("tasks")).text;
  assert.ok([open, stuck, pr].every((t) => tasks.includes(`TB-${t.number}`)));
  assert.match(tasks, /shop \*\*TB-\d+\*\* #\d+ \[in_progress\] Add \\\*cart\\\*/);
  assert.doesNotMatch((await use("tasks", { project: "SHOP" })).text, /Feed/);
  assert.match((await use("tasks", { page: 5 })).text, /Safha 5 nahi hai, kul 1/);
  assert.match((await use("tasks", { project: "nope" })).text, /nahi mila. Maujood: blog, shop/);

  const status = (await use("status")).text;
  assert.match(status, /blog: review 1/);
  assert.match(status, /shop: in\\?_progress 1, blocked 1/);
  assert.match(status, /1 Discord message queue/);
  const blocked = (await use("blocked")).text;
  assert.match(blocked, /Pay\n {2}Wajah: Client ka jawab, TOKEN=.*REDACTED.* \(2h 0m se\)/);
  assert.doesNotMatch(blocked, /abcdef99|Feed|cart/);
  assert.match((await use("review")).text, /Feed \[PR #8\]\(https:\/\/github.com\/x\/blog\/pull\/8\)/);
  assert.match((await use("today")).text, /^# Daily report: all projects/);
  assert.match((await use("weekly", { project: "shop" })).text, /^# Weekly report: shop/);
  assert.match((await use("today", { date: "kal" })).text, /sahi nahi/);
});
test("/resume claims nothing and hides the folder", async () => {
  const p = await newProject("shop");
  const t = await addTask(p, "Cart", [[ago(1), { to: "in_progress" }]], { number: 7, branch: "feat/7-cart", worktree: "C:/Users/someone/shop-worktrees/7-cart" });
  const { text } = await use("resume", { task: 7 });
  assert.match(text, /Discord se kuch resume nahi hua/);
  assert.match(text, /```\nresume_task chalao, branch: "feat\/7-cart"\n```/);
  assert.doesNotMatch(text, /someone/);
  assert.equal((await Task.findById(t._id)).status, "in_progress");
  await addTask(p, "Gone", [[ago(1), { to: "cancelled" }]], { number: 8 });
  assert.match((await use("resume", { task: 8 })).text, /reopen: true/);
  await addTask(await newProject("blog"), "Other", [[ago(1), { to: "in_progress" }]], { number: 7 });
  assert.match((await use("resume", { task: 7 })).text, /kai projects mein hai: .*blog.*project: bhi/);
  assert.match((await use("resume", { task: 7, project: "blog" })).text, /Other/);
});
test("internal errors are not shown in Discord", async (t) => {
  t.mock.method(console, "error", () => {});
  t.mock.method(commands.tasks, "run", async () => { throw new Error("boom C:/Users/someone"); });
  assert.equal((await use("tasks")).text, "❌ Kuch ghalat ho gaya. Tafseel bot ke log mein hai.");
  assert.equal((await AuditLog.findOne().lean()).code, "INTERNAL");
});
test("answers fit Discord: page size, 2000 characters, few messages, no mentions", async () => {
  const p = await newProject("shop");
  for (let i = 0; i < 40; i++) await addTask(p, `@everyone ${i} ${"لمبا ".repeat(30)}`, [[ago(1), { to: "blocked", note: "x_".repeat(400) }]]);
  for (const name of ["tasks", "blocked", "today"]) {
    const { sent } = await use(name);
    const answers = sent.filter((m) => m.content);
    assert.ok(answers.length <= 4 && answers.every((m) => m.content.length <= 2000), name);
    assert.ok(answers.every((m) => m.allowedMentions.parse.length === 0));
    assert.deepEqual(answers.map((m) => m.how), ["edit", ...answers.slice(1).map(() => "follow")]);
  }
  assert.match((await use("tasks", { page: 2 })).text, /Safha 2\/4/);

  assert.deepEqual(splitMessage("a\nb"), ["a\nb"]);
  const long = splitMessage(Array.from({ length: 900 }, (_, i) => `line ${i} 😀`).join("\n") + "\n" + "😀".repeat(3000));
  assert.equal(long.length, 4);
  assert.ok(long.every((m) => m.length <= 2000 && m.isWellFormed()));
  assert.match(long[3], /baaqi yahan nahi samaya/);
  assert.ok(splitMessage("😀".repeat(1500)).every((m) => m.length <= 2000 && m.isWellFormed()));
  assert.deepEqual(splitMessage(""), ["(khali)"]);
});
test("command definitions follow Discord's rules and no privileged intent is requested", async () => {
  assert.deepEqual(definitions.map((d) => d.name).sort(), ["blocked", "resume", "review", "status", "tasks", "today", "weekly"]);
  for (const d of definitions) for (const x of [d, ...d.options]) assert.ok(/^[a-z]{1,32}$/.test(x.name) && x.description.length <= 100, x.name);
  const client = createClient(config);
  assert.deepEqual(client.options.intents.toArray(), ["Guilds"]);
  await client.destroy();
});
test("the MCP server never loads discord.js", () => {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, spec] of fs.readFileSync(file, "utf8").matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g)) {
      assert.notEqual(spec, "discord.js", file);
      if (spec.startsWith(".")) visit(path.resolve(path.dirname(file), spec));
    }
  };
  visit(path.join(BOT, "index.js"));
  assert.ok(seen.size > 30);
  assert.ok(![...seen].some((f) => f.includes("discord-bot")));
});
