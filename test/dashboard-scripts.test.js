import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { PassThrough } from "node:stream";
import { before, test } from "node:test";
import mongoose from "mongoose";
import { checkPassword } from "../src/dashboard/server/password.js";
import { readPassword } from "../src/dashboard/server/prompt.js";
import { createSession } from "../src/dashboard/server/sessions.js";
import { AuditLog, DashboardSession, User } from "../src/models/index.js";
import { readTarget } from "../scripts/seed/target.js";
import { BOT, db } from "./support/harness.mjs";

before(db);
const run = (script, args = [], { input = "", env = {} } = {}) => new Promise((resolve) => {
  const child = spawn(process.execPath, [path.join(BOT, script), ...args], { env: { ...process.env, ...env }, windowsHide: true });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { out += d; });
  child.on("close", (code) => resolve({ code, out }));
  child.stdin.on("error", () => {});
  child.stdin.end(input);
});
const user = (args, input) => run("scripts/dashboard-user.js", args, { input });
const hashOf = async (email) => (await User.findOne({ email }).select("+password_hash").lean())?.password_hash;

test("dashboard:user creates a user and resets the password from stdin", async () => {
  const made = await user(["First@Example.com", "--role", "owner"], "\uFEFFfirst long password\r\n");
  assert.equal(made.code, 0, made.out);
  const first = await User.findOne({ email: "first@example.com" }).select("+password_hash");
  assert.ok(first.role === "owner" && (await checkPassword("first long password", first.password_hash)));
  await createSession(first);
  const reset = await user(["first@example.com"], "second long password\n");
  assert.equal(reset.code, 0, reset.out);
  assert.ok(await checkPassword("second long password", await hashOf("first@example.com")));
  assert.equal(await DashboardSession.countDocuments({ user: first._id }), 0);
  assert.ok(!(made.out + reset.out).includes("long password"));
  assert.deepEqual((await AuditLog.find().sort({ _id: 1 }).lean()).map((a) => [a.action, a.actor]), [[`dashboard:user.create:${first._id}`, "cli"], [`dashboard:user.password:${first._id}`, "cli"]]);
});

test("dashboard:user has no default password and takes none as an argument", async () => {
  const before = await User.countDocuments();
  for (const [args, input] of [[["a@example.com", "--role", "owner"], ""], [["a@example.com", "--role", "owner"], "short\n"], [["a@example.com"], "a long password\n"], [["a@example.com", "--role", "boss"], "a long password\n"], [["nonsense", "--role", "owner"], "a long password\n"],
    [["a@example.com", "--role", "owner", "--password=TYPED-HERE"], ""], [["a@example.com", "TYPED-HERE", "--role", "owner"], "a long password\n"], [[], ""], [["first@example.com", "--role", "viewer"], "a long password\n"]]) {
    const r = await user(args, input);
    assert.ok(r.code === 1 && !r.out.includes("TYPED-HERE"), r.out);
  }
  assert.equal(await User.countDocuments(), before);
});

test("the prompt shows nothing of what is typed and asks twice", async () => {
  const type = async (...lines) => {
    const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {} });
    const output = new PassThrough();
    let shown = "";
    output.on("data", (d) => { shown += d; if (/: $/.test(String(d))) setImmediate(() => input.write(lines.shift())); });
    return [await readPassword({ input, output }).catch((e) => e.code), shown];
  };
  const [password, shown] = await type("hidden words\r", "hidden words\r");
  assert.deepEqual([password, /hidden|words/.test(shown)], ["hidden words", false]);
  assert.equal((await type("one\r", "two\r"))[0], "PASSWORD_MISMATCH");
  assert.equal((await type("\u0003"))[0], "CANCELLED");
});

test("the seed fills an empty demo database once, and refuses all others", async () => {
  for (const uri of ["", "mongodb://127.0.0.1:1", "mongodb://127.0.0.1:1/?replicaSet=x", "mongodb://127.0.0.1:1/taskbot", "mongodb://127.0.0.1:1/TaskBot?x=1", "mongodb://127.0.0.1:1/latest", "mongodb://127.0.0.1:1/shop"])
    assert.throws(() => readTarget(uri), { code: "SEED_REFUSED" }, uri);
  const MONGO_URI = `${process.env.TEST_MONGO}/seed_${process.pid}_demo?replicaSet=test`;
  const first = await run("scripts/seed-dashboard.js", [], { env: { MONGO_URI } });
  assert.equal(first.code, 0, first.out);
  const c = await mongoose.createConnection(MONGO_URI).asPromise();
  try {
    const count = async () => Object.fromEntries(await Promise.all(["projects", "tasks", "task_events", "notification_jobs", "operations", "test_runs", "task_memory", "agent_sessions", "audit_logs", "webhook_events", "users"].map(async (n) => [n, await c.db.collection(n).countDocuments()])));
    const rows = await count();
    assert.ok(Object.values(rows).every((n) => n > 0), JSON.stringify(rows));
    assert.deepEqual([rows.projects, rows.tasks, rows.users], [2, 42, 3]);
    assert.ok((await c.db.collection("tasks").distinct("created_at")).length > 20, "times are spread out");
    const second = await run("scripts/seed-dashboard.js", [], { env: { MONGO_URI } });
    assert.ok(second.code === 1 && /pehle se data/.test(second.out), second.out);
    assert.deepEqual(await count(), rows);
  } finally {
    await c.dropDatabase();
    await c.close();
  }
});

test("npm run dashboard starts, answers and says when the port is taken or the host is not allowed", async (t) => {
  const port = String(20_000 + (process.pid % 20_000));
  const env = { ...process.env, DASHBOARD_PORT: port, DASHBOARD_HOST: "", DASHBOARD_ORIGIN: "", DASHBOARD_ALLOW_REMOTE: "" };
  const child = spawn(process.execPath, [path.join(BOT, "dashboard-server.js")], { env, windowsHide: true });
  t.after(() => child.kill());
  let out = "";
  child.stderr.on("data", (d) => { out += d; });
  await new Promise((resolve, reject) => { child.stdout.on("data", (d) => { out += d; if (out.includes("Ctrl+C")) resolve(); }); child.on("exit", () => reject(new Error(out))); });
  assert.ok(out.includes(`http://127.0.0.1:${port}`));
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/session`)).status, 401);
  const busy = await run("dashboard-server.js", [], { env });
  assert.ok(busy.code === 1 && busy.out.includes("DASHBOARD_PORT"), busy.out);
  const open = await run("dashboard-server.js", [], { env: { ...env, DASHBOARD_HOST: "0.0.0.0" } });
  assert.ok(open.code === 1 && open.out.includes("DASHBOARD_ALLOW_REMOTE"), open.out);
});
