import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { resetPassword } from "../src/dashboard/server/accounts.js";
import { createLimiter } from "../src/dashboard/server/limiter.js";
import { checkPassword, hashPassword } from "../src/dashboard/server/password.js";
import { revokeSessions } from "../src/dashboard/server/sessions.js";
import { AuditLog, DashboardSession, User } from "../src/models/index.js";
import { addUser, PASSWORD, startDashboard } from "./support/dashboard.mjs";
import { db } from "./support/harness.mjs";

before(db);
beforeEach(() => AuditLog.deleteMany({}));
const audit = async () => (await AuditLog.find({ action: /^dashboard:(?!user\.)/ }).sort({ _id: 1 }).lean()).map((a) => [a.action, a.code ?? "ok", a.actor]);

test("password hashes are salted, checked and survive only a right password", async () => {
  const [a, b] = [await hashPassword(PASSWORD), await hashPassword(PASSWORD)];
  assert.notEqual(a, b);
  assert.deepEqual([await checkPassword(PASSWORD, a), await checkPassword("wrong", a), await checkPassword(PASSWORD, undefined), await checkPassword(PASSWORD, "plain")], [true, false, false, false]);
  await assert.rejects(hashPassword("short"), { code: "PASSWORD_INVALID" });
});

test("login, session and logout; only a hash of the token is stored", async (t) => {
  const d = await startDashboard(t);
  const user = await addUser("member");
  const b = d.browser();
  assert.equal((await b.get("/api/session")).status, 401);
  const res = await b.login(`  ${user.email.toUpperCase()} `);
  assert.deepEqual([res.status, res.json.user], [200, { id: user.id, email: user.email, role: "member" }]);
  for (const line of res.headers["set-cookie"]) assert.match(line, /; Path=\/; Max-Age=\d+; HttpOnly; SameSite=Strict$/);
  assert.deepEqual((await b.get("/api/session")).json, res.json);
  const token = b.cookies.taskbot_session;
  const stored = JSON.stringify([await DashboardSession.find().lean(), await User.find().lean(), await AuditLog.find().lean()]);
  assert.ok(!stored.includes(token) && !stored.includes(PASSWORD) && !stored.includes("scrypt$") && !res.text.includes("scrypt$"));
  assert.equal((await b.send("POST", "/api/logout", {})).status, 200);
  assert.equal(b.cookies.taskbot_session, undefined);
  b.cookies.taskbot_session = token;
  assert.equal((await b.get("/api/session")).status, 401);
  const by = `dashboard:${user.id}`;
  assert.deepEqual(await audit(), [["dashboard:login", "ok", by], ["dashboard:logout", "ok", by]]);
});

test("unknown user, wrong password and disabled user get the same answer in similar time", async (t) => {
  const d = await startDashboard(t, { login: { perAccount: 50, perAddress: 500 } });
  const user = await addUser();
  const off = await addUser("owner", { disabled: true });
  const cases = { unknown: ["nobody@example.com", PASSWORD], wrong: [user.email, "wrong password"], disabled: [off.email, PASSWORD] };
  const seen = {};
  const times = {};
  await d.browser().login(...cases.wrong);
  for (let i = 0; i < 7; i++) for (const [name, args] of Object.entries(cases)) {
    const start = performance.now();
    const { status, text, headers } = await d.browser().login(...args);
    (times[name] ??= []).push(performance.now() - start);
    delete headers.date;
    seen[name] = JSON.stringify([status, text, headers]);
  }
  assert.equal(new Set(Object.values(seen)).size, 1);
  assert.match(seen.wrong, /^\[401,.*LOGIN_FAILED/);
  const median = (a) => a.sort((x, y) => x - y)[3];
  assert.ok(median(times.unknown) > median(times.wrong) / 3 && median(times.unknown) < median(times.wrong) * 3, JSON.stringify(times));
  assert.deepEqual([...new Set((await audit()).map((a) => a.join()))].sort(), [`dashboard:login,LOGIN_FAILED,dashboard:${off.id}`, `dashboard:login,LOGIN_FAILED,dashboard:${user.id}`, "dashboard:login,LOGIN_FAILED,dashboard:anonymous"].sort());
});

test("an email that is an object never reaches the database", async (t) => {
  const d = await startDashboard(t);
  await addUser();
  for (const body of [{ email: { $ne: null }, password: PASSWORD }, { email: "a@example.com" }, { email: "a@example.com", password: "x", role: "owner" }, []])
    assert.equal((await d.browser().send("POST", "/api/login", body)).status, 400);
});

test("rate limit: stops guessing, ends by itself, never blocks a browser that signed in before", async (t) => {
  const d = await startDashboard(t, { login: { perAccount: 3, perAddress: 100, windowMs: 2500 } });
  const user = await addUser();
  const owner = d.browser();
  await owner.login(user.email);
  const attacker = d.browser();
  const tries = await Promise.all(Array.from({ length: 8 }, () => attacker.login(user.email, "wrong password")));
  assert.equal(tries.filter((r) => r.status === 401).length, 3, "tries at the same time are counted too");
  const blocked = await attacker.login(user.email);
  assert.deepEqual([blocked.status, blocked.code, Number(blocked.headers["retry-after"]) <= 3], [429, "RATE_LIMITED", true]);
  assert.equal((await owner.login(user.email)).status, 200, "the owner's own browser still gets in");
  const forged = d.browser();
  forged.cookies.taskbot_device = owner.cookies.taskbot_device.replace(/.$/, (c) => (c === "A" ? "Q" : "A"));
  assert.equal((await forged.login(user.email)).status, 429);
  await new Promise((r) => setTimeout(r, 2600));
  assert.equal((await d.browser().login(user.email)).status, 200, "tries while blocked did not make it longer");
  assert.equal((await audit()).filter((a) => a[1] === "RATE_LIMITED").length, 1, "repeated refusals are logged once");
});

test("rate limit: many emails from one address, and a limiter that stays small", async (t) => {
  const d = await startDashboard(t, { login: { perAccount: 3, perAddress: 4 } });
  const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await d.browser().login(`x${i}@example.com`)).status);
  assert.deepEqual(codes, [401, 401, 401, 401, 429, 429]);
  const small = createLimiter({ max: 1, windowMs: 60_000, maxKeys: 2 });
  for (const k of ["a", "b", "c"]) small.add(k);
  assert.deepEqual(["a", "b", "c"].map((k) => small.wait(k) > 0), [false, true, true]);
});

test("a session ends at its expiry, on revocation and with a new password", async (t) => {
  const d = await startDashboard(t);
  const status = async (b) => (await b.get("/api/session")).status;
  const b = await d.signedIn("owner");
  const other = await d.signedIn("owner");
  await DashboardSession.updateMany({ user: b.user.id }, { $set: { expires_at: new Date(Date.now() - 1) } });
  assert.equal(await status(b), 401);
  await b.login(b.user.email);
  const second = d.browser();
  await second.login(b.user.email);
  assert.equal(await revokeSessions(b.user.id), 2 + (await DashboardSession.countDocuments({ user: b.user.id })));
  assert.deepEqual([await status(b), await status(second), await status(other)], [401, 401, 200]);

  await b.login(b.user.email);
  const [row] = await DashboardSession.find({ user: b.user.id }).lean();
  await resetPassword({ email: b.user.email, password: "another long password" });
  assert.equal(await status(b), 401);
  await DashboardSession.collection.insertOne(row); // a login that was saved just after the reset
  assert.equal(await status(b), 401);
  assert.equal((await b.login(b.user.email)).status, 401);
  assert.equal((await b.login(b.user.email, "another long password")).status, 200);
});

test("signing in again ends the old session of that browser", async (t) => {
  const d = await startDashboard(t);
  const b = await d.signedIn("owner");
  const old = b.cookies.taskbot_session;
  await b.login(b.user.email);
  assert.notEqual(b.cookies.taskbot_session, old);
  assert.equal((await d.send("GET", "/api/session", { headers: { Cookie: `taskbot_session=${old}` } })).status, 401);
});
