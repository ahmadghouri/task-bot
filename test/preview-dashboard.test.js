// The owner's side of previews: what is shown, who may start, and that only what was shown is started.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { before, beforeEach, test } from "node:test";
import { previewRoutes } from "../src/dashboard/routes/previews.js";
import { AuditLog, Preview, Task } from "../src/models/index.js";
import { startDashboard } from "./support/dashboard.mjs";
import { db } from "./support/harness.mjs";
import { setup } from "./support/previews.mjs";
import { commitIn } from "./support/tasks.mjs";

before(db);
beforeEach(() => Preview.deleteMany({}));
const PREVIEW = { services: [{ name: "web", command: "pnpm dev --key token=abcdef123456" }], env_file: "none.env", allow_public: true };
const withPreview = async (t, preview = { ...PREVIEW, env_file: undefined }) => {
  const s = await setup(t, preview);
  let started = 0;
  const d = await startDashboard(t, { routes: previewRoutes({ ensure: () => { started++; } }) });
  const b = await d.signedIn("owner");
  const url = `/api/tasks/${s.task._id}/preview`;
  return { ...s, d, b, url, started: () => started, get: async () => (await b.get(url)).json };
};

test("show, start, stop; the supervisor is asked for and everything is audited", async (t) => {
  const s = await withPreview(t);
  const seen = await s.get();
  assert.deepEqual([seen.problem, seen.preview, seen.settings.services[0].path, seen.settings.changed, seen.settings.allow_public], [null, null, "/", false, true]);
  assert.ok(!JSON.stringify(seen).includes("abcdef123456"));
  assert.ok(!JSON.stringify(seen).includes(s.x.box.split(/[\\/]/).pop()), "no local paths");
  const start = (body) => s.b.send("POST", `${s.url}/start`, body);
  assert.equal((await start({})).status, 400);
  assert.equal((await start({ hash: seen.settings.hash, command: "calc" })).status, 400);

  commitIn(s.dir, "b.txt");
  const old = await start({ hash: seen.settings.hash });
  assert.deepEqual([old.status, old.code, s.started()], [409, "PREVIEW_CHANGED", 0]);
  const { hash } = (await s.get()).settings;
  assert.equal((await start({ hash, phone: true, public: true })).status, 200);
  assert.equal(s.started(), 1);
  assert.equal((await start({ hash })).code, "PREVIEW_EXISTS");
  const doc = await s.now();
  assert.deepEqual([doc.state, doc.phone, doc.public, String(doc.requested_by)], ["requested", true, true, s.b.user.id]);
  const list = (await s.b.get("/api/previews")).json.items;
  assert.deepEqual(list.map((p) => [p.task, p.state]), [[String(s.task._id), "requested"]]);

  assert.equal((await s.b.send("POST", `${s.url}/stop`, {})).status, 200);
  assert.deepEqual([(await s.get()).preview.state, s.started()], ["stopped", 1]);
  await Preview.updateOne({ _id: doc._id }, { $set: { live: true, state: "running", slot: 1 } });
  await s.b.send("POST", `${s.url}/stop`, {});
  assert.deepEqual([(await s.get()).preview.stopping, s.started()], [true, 2], "a running one needs a supervisor to end it");
  const log = await AuditLog.find({ task: s.task._id }).sort({ _id: 1 }).lean();
  assert.deepEqual(log.map((a) => a.action), ["dashboard:preview.start+public+phone", "dashboard:preview.stop", "dashboard:preview.stop"]);
  assert.equal(log[0].actor, `dashboard:${s.b.user.id}`);
});

test("changed settings are pointed out, and problems say what to do", async (t) => {
  const s = await withPreview(t);
  await s.request();
  await Preview.updateOne({ task: s.task._id }, { $set: { live: false, state: "stopped" }, $unset: { slot: 1 } });
  const set = (preview) => s.x.configure({ preview });
  set({ ...PREVIEW, env_file: undefined, services: [{ name: "web", command: "other" }] });
  assert.equal((await s.get()).settings.changed, true);
  set(PREVIEW);
  assert.equal((await s.get()).problem.code, "PREVIEW_CONFIG_INVALID", "the env file is missing");
  set(undefined);
  assert.deepEqual((await s.get()).problem.code, "PREVIEW_NOT_CONFIGURED");
  set({ ...PREVIEW, env_file: undefined });
  await Task.updateOne({ _id: s.task._id }, { $set: { pr_state: "MERGED" } });
  assert.equal((await s.get()).problem.code, "PREVIEW_TASK_ENDED");
  await Task.updateOne({ _id: s.task._id }, { $set: { pr_state: "OPEN" }, $unset: { worktree: 1 } });
  const main = await s.get();
  assert.deepEqual([main.settings, main.problem.code], [null, "PREVIEW_NEEDS_WORKTREE"]);
  set(undefined);
  assert.equal((await s.get()).problem.code, "PREVIEW_NOT_CONFIGURED", "nothing to fix where previews are not used");
});

test("nobody but the owner sees or starts a preview", async (t) => {
  const s = await withPreview(t);
  const { hash } = (await s.get()).settings;
  for (const role of ["viewer", "member"]) {
    const b = await s.d.signedIn(role, { projects: [s.project._id] });
    for (const r of [await b.get(s.url), await b.get("/api/previews"), await b.send("POST", `${s.url}/start`, { hash }), await b.send("POST", `${s.url}/stop`, {})]) assert.equal(r.status, 403, role);
  }
  assert.equal((await s.b.get(`/api/tasks/${"0".repeat(24)}/preview`)).status, 404);
  assert.equal(await Preview.countDocuments(), 0);
});

test("a server without an address gets 127.0.0.1, one with an address keeps it", () => {
  const preload = fileURLToPath(new URL("../src/preview/loopback.cjs", import.meta.url));
  const code = `const net = require("node:net"), http = require("node:http");
    const at = (...a) => new Promise((r) => { const s = http.createServer(); s.on("listening", () => { r(s.address().address ?? s.address()); s.close(); }); s.listen(...a); });
    const cb = () => new Promise((r) => { const s = net.createServer(); s.listen(0, () => { r(s.address().address); s.close(); }); });
    (async () => console.log(JSON.stringify([await at(0), await at("0"), await at(0, undefined), await at(0, "0.0.0.0"), await at(0, "::"), await at({ port: 0 }), await at({ port: 0, host: "0.0.0.0" }), await at(0, 5), await at(0, "127.0.0.2"), await cb()])))();`;
  const r = spawnSync(process.execPath, ["--require", preload, "-e", code], { encoding: "utf8" });
  const local = "127.0.0.1";
  assert.deepEqual(JSON.parse(r.stdout || r.stderr), [local, local, local, local, local, local, local, local, "127.0.0.2", local]);
});

test("cleanup_task leaves the folder alone while a preview runs in it", async (t) => {
  const s = await setup(t, { services: [{ name: "web", command: "x" }] });
  await s.request();
  await Task.updateOne({ _id: s.task._id }, { $set: { status: "cancelled", active: false } });
  const mcp = await s.x.server();
  const clean = () => mcp.call("cleanup_task", { branch: s.task.branch, confirm: true });
  const blocked = await clean();
  assert.equal(blocked.code, "CLEANUP_BLOCKED", blocked.text);
  assert.match(blocked.text, /preview abhi chal raha hai/);
  await Preview.updateOne({ task: s.task._id }, { $set: { live: false, state: "stopped" } });
  const done = await clean();
  assert.ok(!done.isError, done.text);
});
