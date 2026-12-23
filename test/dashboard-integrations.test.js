import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import mongoose from "mongoose";
import { getIntegrations } from "../src/dashboard/data/integrations.js";
import { routes } from "../src/dashboard/routes/integrations.js";
import { db } from "./support/harness.mjs";

const uri = process.env.MONGO_URI;
const NAMES = ["DISCORD_WEBHOOK_URL", "DISCORD_BOT_TOKEN", "DISCORD_GUILD_ID", "DISCORD_ALLOWED_USERS", "DISCORD_ALLOWED_CHANNELS", "GITHUB_WEBHOOK_SECRET", "REPORT_TIMEZONE"];
before(db);
beforeEach(() => {
  for (const n of NAMES) process.env[n] = ""; // an empty value also hides a real .env
  process.env.MONGO_URI = uri;
});

const ctx = { projects: [new mongoose.Types.ObjectId()] };
const read = async () => {
  const r = await getIntegrations(ctx, {});
  return { r, ...Object.fromEntries(r.items.map((i) => [i.id, i])) };
};

test("nothing set", async () => {
  process.env.MONGO_URI = "";
  const { r, ...s } = await read();
  assert.deepEqual(r.items.map((i) => [i.id, i.configured, i.problem]), [
    ["mongodb", false, null], ["discord_webhook", false, null], ["discord_bot", false, null], ["github_webhook", false, null], ["report_timezone", false, null],
  ]);
  assert.deepEqual(s.mongodb.facts, { connection: "connected", uses_default: true });
  assert.deepEqual(s.report_timezone.facts, { zone: Intl.DateTimeFormat().resolvedOptions().timeZone, source: "system" });
  assert.equal(s.discord_webhook.facts.format_valid, null);
});

test("everything set: no value or part of one is returned", async () => {
  const user = "11111111111111111", user2 = "22222222222222222", channel = "33333333333333333", guild = "44444444444444444";
  Object.assign(process.env, {
    DISCORD_WEBHOOK_URL: "https://discord.com/api/webhooks/" + "5555555555/hook-part", DISCORD_BOT_TOKEN: "bot-part", DISCORD_GUILD_ID: guild,
    DISCORD_ALLOWED_USERS: `${user},${user2}`, DISCORD_ALLOWED_CHANNELS: channel, GITHUB_WEBHOOK_SECRET: "gh-part", REPORT_TIMEZONE: "Asia/Karachi",
  });
  const { r, ...s } = await read();
  assert.ok(r.items.every((i) => i.configured && i.problem === null));
  assert.equal(s.discord_webhook.facts.format_valid, true);
  assert.deepEqual(s.discord_bot.facts, { token_set: true, server_set: true, users_set: true, channels_set: true, allowed_users: 2, allowed_channels: 1, running: null });
  assert.deepEqual(s.report_timezone.facts, { zone: "Asia/Karachi", source: "setting" });
  assert.doesNotMatch(JSON.stringify(r), /1111|2222|3333|4444|5555|-part|discord\.com|mongodb:|127\.0\.0\.1|tb_/);
  assert.deepEqual(r, JSON.parse(JSON.stringify(r)));
});

test("wrong values are reported, not repeated", async () => {
  Object.assign(process.env, { DISCORD_WEBHOOK_URL: "wrong-hook", DISCORD_BOT_TOKEN: "wrong-token", DISCORD_GUILD_ID: "wrong-guild", REPORT_TIMEZONE: "wrong-zone", GITHUB_WEBHOOK_SECRET: "  " });
  const { r, ...s } = await read();
  assert.deepEqual([s.discord_webhook.problem, s.discord_bot.problem, s.report_timezone.problem], ["FORMAT_INVALID", "SETTINGS_INCOMPLETE", "TIMEZONE_INVALID"]);
  assert.deepEqual([s.discord_bot.configured, s.discord_bot.facts.users_set, s.report_timezone.facts.zone, s.github_webhook.configured], [false, false, null, false]);
  assert.doesNotMatch(JSON.stringify(r), /wrong/);
});

test("projects and params are checked", async () => {
  for (const bad of [undefined, {}, { projects: "all" }]) await assert.rejects(getIntegrations(bad, {}), { code: "PROJECTS_REQUIRED" });
  await assert.rejects(getIntegrations(ctx, { show: "token" }), { code: "PARAMS_INVALID" });
  assert.deepEqual(await getIntegrations({ projects: [] }), { items: [] });
});

test("route: owner only, no params", async () => {
  assert.equal(routes.length, 1);
  const [{ method, path, role, handler }] = routes;
  assert.deepEqual([method, path, role], ["GET", "/api/integrations", "owner"]);
  assert.equal((await handler({ ...ctx, actor: { role: "owner" } }, {})).items.length, 5);
  await assert.rejects(handler({ ...ctx, actor: { role: "owner" } }, { isOwner: true }), { code: "PARAMS_INVALID" });
});
