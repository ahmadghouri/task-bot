import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { before, beforeEach, test } from "node:test";
import { routes } from "../src/dashboard/routes/discord-channels.js";
import { webhookOf } from "../src/discord.js";
import { saveSetting } from "../src/env.js";
import { AuditLog, Project } from "../src/models/index.js";
import { startDashboard } from "./support/dashboard.mjs";
import { db } from "./support/harness.mjs";

const URL_1 = "https://discord.com/api/webhooks/" + "111/first-part", URL_2 = "https://discord.com/api/webhooks/" + "222/second-part";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "taskbot-env-"));
const file = path.join(dir, ".env");
let shop;
before(async () => {
  await db();
  shop = await Project.create({ key: "github.com/x/my-shop", name: "my-shop" });
});
beforeEach(() => {
  delete process.env.DISCORD_WEBHOOK_URL;
  process.env.TASKBOT_ENV_FILE = file;
  fs.writeFileSync(file, "# note\r\nDISCORD_WEBHOOK_URL=\r\nREPORT_TIMEZONE=Asia/Karachi\r\n");
});
process.on("exit", () => fs.rmSync(dir, { recursive: true, force: true }));

// Only Discord is faked; the dashboard itself is reached over HTTP.
const discord = (t, answer) => {
  const real = globalThis.fetch, asked = [];
  t.mock.method(globalThis, "fetch", (url, o) => (String(url).startsWith("https://discord.com/") ? (asked.push([String(url), o.method]), answer()) : real(url, o)));
  return asked;
};

test("saveSetting changes one line only", () => {
  saveSetting("DISCORD_WEBHOOK_URL", "a");
  saveSetting("NEW_ONE", "b");
  assert.equal(fs.readFileSync(file, "utf8"), "# note\r\nDISCORD_WEBHOOK_URL=a\r\nREPORT_TIMEZONE=Asia/Karachi\r\nNEW_ONE=b\r\n");
  saveSetting("NEW_ONE", null);
  assert.ok(!fs.readFileSync(file, "utf8").includes("NEW_ONE"));
  assert.throws(() => saveSetting("A", "x\nB=y"));
  fs.rmSync(file);
  saveSetting("A", "x");
  assert.equal(fs.readFileSync(file, "utf8"), "A=x\n");
});

test("an owner sets, changes and removes channels; no URL is ever returned", async (t) => {
  const asked = discord(t, async () => Response.json({ name: "Shop hook", token: "first-part" }));
  const d = await startDashboard(t, { routes }), b = await d.signedIn("owner");
  const list = async () => { const r = await b.get("/api/discord-channels"); assert.ok(!/-part|webhooks/.test(r.text), r.text); return [r.json.common, r.json.items.map((i) => [i.setting, i.channel])]; };
  const own = "DISCORD_WEBHOOK_URL_MY_SHOP";
  assert.deepEqual(await list(), [false, [[own, "none"]]]);
  assert.equal((await b.send("PATCH", "/api/discord-channels/common", { url: URL_1 })).status, 200);
  assert.deepEqual(await list(), [true, [[own, "common"]]]);
  const saved = await b.send("PATCH", `/api/discord-channels/${shop._id}`, { url: ` ${URL_2} ` });
  assert.deepEqual([saved.status, saved.json], [200, { webhook: "Shop hook" }]);
  assert.deepEqual(await list(), [true, [[own, "own"]]]);
  assert.deepEqual([webhookOf("my-shop"), webhookOf("other")], [URL_2, URL_1], "used at once, without a restart");
  assert.deepEqual(asked, [[URL_1, undefined], [URL_2, undefined]], "asked only, nothing posted");
  assert.equal((await b.send("PATCH", `/api/discord-channels/${shop._id}`, { url: null })).status, 200);
  assert.equal(webhookOf("my-shop"), URL_1);
  const log = await AuditLog.find({ action: /discord\.channel/ }).lean();
  assert.equal(log.length, 3);
  assert.ok(!/-part/.test(JSON.stringify(log)));
});

test("wrong addresses, a refusal by Discord, unknown projects and other roles change nothing", async (t) => {
  let status = 404;
  const asked = discord(t, async () => { if (!status) throw new Error("offline"); return Response.json({}, { status }); });
  const d = await startDashboard(t, { routes }), b = await d.signedIn("owner"), before = fs.readFileSync(file, "utf8");
  const put = async (url, id = shop._id, who = b) => { const r = await who.send("PATCH", `/api/discord-channels/${id}`, { url }); return [r.status, r.json.error?.code]; };
  for (const url of ["", "http://127.0.0.1/api/webhooks/1/a", "https://discord.com.evil.test/api/webhooks/1/a", "https://evil.test/?https://discord.com/api/webhooks/1/a", `${URL_1}\nMONGO_URI=x`])
    assert.deepEqual(await put(url), [400, "WEBHOOK_INVALID"], url);
  assert.equal(asked.length, 0);
  assert.deepEqual(await put(URL_1), [400, "WEBHOOK_REJECTED"]);
  status = 0;
  assert.deepEqual(await put(URL_1), [503, "DISCORD_UNREACHABLE"]);
  assert.deepEqual(await put(URL_1, "a".repeat(24)), [404, "PROJECT_NOT_FOUND"]);
  assert.equal((await put(URL_1, "nope"))[0], 400);
  for (const role of ["member", "viewer"]) {
    const other = await d.signedIn(role, { projects: [shop._id] });
    assert.deepEqual(await put(URL_1, shop._id, other), [403, "FORBIDDEN"]);
    assert.equal((await other.get("/api/discord-channels")).status, 403);
  }
  process.env.DISCORD_WEBHOOK_URL_MY_SHOP = "x";
  t.after(() => delete process.env.DISCORD_WEBHOOK_URL_MY_SHOP);
  assert.deepEqual(await put(URL_1), [409, "SETTING_LOCKED"]);
  assert.equal(fs.readFileSync(file, "utf8"), before);
});
