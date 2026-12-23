import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { before, beforeEach, test } from "node:test";
import { pathToFileURL } from "node:url";
import { listAudit } from "../src/dashboard/data/audit.js";
import { listUsers, updateUser } from "../src/dashboard/data/users.js";
import { AREAS } from "../src/dashboard/server/areas.js";
import { allowedHosts, readDashboardConfig } from "../src/dashboard/server/config.js";
import { createRouter } from "../src/dashboard/server/routes.js";
import { BotError } from "../src/errors.js";
import { AuditLog, DashboardSession, Task, User } from "../src/models/index.js";
import { makeDist, startDashboard } from "./support/dashboard.mjs";
import { BOT, db } from "./support/harness.mjs";
import { addTask, newProject } from "./support/history.mjs";

before(db);
beforeEach(() => AuditLog.deleteMany({}));

const get = (route, handler, more = {}) => ({ method: "GET", path: route, role: "viewer", numbers: [], booleans: [], lists: [], handler, ...more });
const throws = (e) => async () => { throw e; };
const SECRET = "mongodb://root:hunter22@db.internal/x at C:\\Users\\someone\\app.js";
const routes = [
  get("/api/echo", async (_ctx, params) => params, { numbers: ["page"], booleans: ["ok"], lists: ["tag"] }),
  get("/api/echo/:id", async (_ctx, params) => params),
  get("/api/who", async ({ actor, projects }) => ({ actor, projects })),
  get("/api/tasks", async ({ projects }) => (await Task.find({ project: { $in: projects } }).lean()).map((x) => x.title)),
  get("/api/member", async () => "ok", { role: "member" }),
  get("/api/audit", listAudit, { role: "owner", booleans: ["ok"], numbers: ["page"] }),
  get("/api/users", listUsers, { role: "owner" }),
  { ...get("/api/users/:id", updateUser, { role: "owner" }), method: "PATCH" },
  { ...get("/api/things/:id", async (_ctx, params) => params), method: "PATCH" },
  ...["TASK_NOT_FOUND", "FORBIDDEN", "BAD_PARAMS", "INVALID_PARAMS", "PARAMS_INVALID", "DATE_INVALID", "LAST_OWNER", "QUERY_TOO_SLOW", "PROJECTS_REQUIRED", "DB_UNAVAILABLE"].map((code) =>
    get(`/api/fail/${code.toLowerCase().replaceAll("_", "-")}`, throws(new BotError(code, `why ${code}. ${SECRET}`)))),
  get("/api/fail/crash", throws(new TypeError(SECRET))),
];

test("nothing answers without a session, not even an unknown address", async (t) => {
  const d = await startDashboard(t, { routes });
  for (const p of ["/api/echo", "/api/nothing", "/api", "/api/session"]) assert.deepEqual([(await d.browser().get(p)).status, (await d.browser().get(p)).code], [401, "UNAUTHENTICATED"]);
  const b = await d.signedIn("owner");
  assert.deepEqual([(await b.get("/api/nothing")).status, (await b.send("PATCH", "/api/echo", {})).status, (await b.send("DELETE", "/api/echo")).status, (await b.get("/api/login")).status], [404, 405, 405, 405]);
});

test("each role reaches only what it may, and a refusal is logged", async (t) => {
  const d = await startDashboard(t, { routes });
  const seen = {};
  for (const role of ["viewer", "member", "owner"]) {
    const b = await d.signedIn(role);
    seen[role] = [];
    for (const p of ["/api/echo", "/api/member", "/api/audit", "/api/users"]) seen[role].push((await b.get(p)).status);
    seen[role].push((await b.send("PATCH", `/api/users/${b.user.id}`, { projects: [] })).status);
    if (role === "viewer") {
      await b.get("/api/audit");
      const rows = await AuditLog.find({ code: "FORBIDDEN", actor: `dashboard:${b.user.id}` }).lean();
      assert.deepEqual(rows.map((r) => r.action).sort(), ["dashboard:GET /api/audit", "dashboard:GET /api/member", "dashboard:GET /api/users", "dashboard:PATCH /api/users/:id"]);
    }
  }
  assert.deepEqual(seen, { viewer: [200, 403, 403, 403, 403], member: [200, 200, 403, 403, 403], owner: [200, 200, 200, 200, 200] });
});

test("a user sees only the projects on the list; an owner sees all", async (t) => {
  const d = await startDashboard(t, { routes });
  const [mine, other] = [await newProject("mine"), await newProject("other")];
  await addTask(mine, "my task", [["2026-01-01", { to: "in_progress" }]]);
  await addTask(other, "hidden task", [["2026-01-01", { to: "in_progress" }]]);
  const titles = async (role, projects) => (await (await d.signedIn(role, { projects })).get("/api/tasks")).json;
  assert.deepEqual([await titles("viewer", [mine._id]), await titles("member", []), await titles("owner", [])], [["my task"], [], ["my task", "hidden task"]]);
});

test("the actor is the stored user, without the password hash", async (t) => {
  const d = await startDashboard(t, { routes });
  const b = await d.signedIn("member");
  const { actor, projects } = (await b.get("/api/who")).json;
  assert.deepEqual([actor, projects], [{ _id: b.user.id, email: b.user.email, role: "member", projects: [], disabled: false }, []]);
});

test("disabling or a role change works on the next request; an old login does not come back", async (t) => {
  const d = await startDashboard(t, { routes });
  const owner = await d.signedIn("owner");
  const b = await d.signedIn("viewer");
  const change = (fields) => owner.send("PATCH", `/api/users/${b.user.id}`, fields);
  assert.equal((await b.get("/api/member")).status, 403);
  await change({ role: "member" });
  assert.equal((await b.get("/api/member")).status, 200);
  await User.collection.updateOne({ email: b.user.email }, { $set: { role: "admin" } });
  assert.equal((await b.get("/api/echo")).status, 403, "an unknown role may do nothing");
  await User.updateOne({ _id: b.user.id }, { role: "viewer" });
  assert.equal((await change({ disabled: true })).status, 200);
  assert.equal(await DashboardSession.countDocuments({ user: b.user.id }), 0);
  assert.equal((await b.get("/api/echo")).status, 401);
  await change({ disabled: false });
  assert.equal((await b.get("/api/echo")).status, 401);
});

test("query values are converted by the route's lists, everything else is refused", async (t) => {
  const b = await (await startDashboard(t, { routes })).signedIn("viewer");
  const ok = async (q) => (await b.get(q)).json;
  assert.deepEqual(await ok("/api/echo?page=2&ok=false&tag=a&tag=b&draft=true&number=7"), { page: 2, ok: false, tag: ["a", "b"], draft: "true", number: "7" });
  assert.deepEqual(await ok("/api/echo?tag=a"), { tag: ["a"] });
  assert.deepEqual(await ok("/api/echo/7?id=8"), { id: "7" });
  assert.ok((await b.get("/api/echo?__proto__=x")).text.includes("__proto__"));
  for (const q of ["page=x", "page=", "page=0x10", "page=1e3", "page=1&page=2", "ok=1", "x=1&x=2"]) assert.deepEqual([(await b.get(`/api/echo?${q}`)).status, (await b.get(`/api/echo?${q}`)).code], [400, "INVALID_PARAMS"], q);
});

test("a change needs the CSRF token, the right Origin and a small JSON object", async (t) => {
  const d = await startDashboard(t, { routes });
  const b = await d.signedIn("viewer");
  const other = await d.signedIn("viewer");
  const patch = async (headers, body = { a: 1 }, p = "/api/things/5") => { const r = await b.send("PATCH", p, body, headers); return [r.status, r.code ?? r.json]; };
  assert.deepEqual(await patch({}, { a: 1, id: "9" }), [200, { a: 1, id: "5" }]);
  assert.deepEqual(await patch({ "X-CSRF-Token": "" }), [403, "CSRF_FAILED"]);
  assert.deepEqual(await patch({ "X-CSRF-Token": other.csrf }), [403, "CSRF_FAILED"]);
  for (const Origin of ["http://evil.example", "null", `http://127.0.0.1:${d.port + 1}`, `http://localhost:${d.port}`, `https://127.0.0.1:${d.port}`]) assert.deepEqual(await patch({ Origin }), [403, "ORIGIN_REFUSED"], Origin);
  assert.deepEqual(await patch({ "Sec-Fetch-Site": "same-site" }), [403, "ORIGIN_REFUSED"]);
  assert.equal((await d.send("PATCH", "/api/things/5", { body: { a: 1 }, headers: { Cookie: `taskbot_session=${b.cookies.taskbot_session}`, "X-CSRF-Token": b.csrf, "Content-Type": "application/json" } })).code, "ORIGIN_REFUSED", "no Origin at all");
  assert.deepEqual(await patch({ "Content-Type": "text/plain" }), [415, "BODY_INVALID"]);
  assert.deepEqual(await patch({}, "{oops"), [400, "BODY_INVALID"]);
  assert.deepEqual(await patch({}, "[1]"), [400, "BODY_INVALID"]);
  assert.deepEqual(await patch({}, { a: "x".repeat(70_000) }), [413, "BODY_TOO_LARGE"]);
  assert.deepEqual(await patch({}, { a: 1 }, "/api/things/5?a=2"), [400, "INVALID_PARAMS"]);
  assert.equal((await b.send("POST", "/api/logout", {}, { "X-CSRF-Token": "" })).code, "CSRF_FAILED");
  assert.equal((await b.get("/api/echo", { "Sec-Fetch-Site": "cross-site" })).code, "ORIGIN_REFUSED");
  assert.equal((await d.browser().login(b.user.email, undefined, { Origin: "http://evil.example" })).code, "ORIGIN_REFUSED");
});

test("only the dashboard's own addresses are answered (DNS rebinding)", async (t) => {
  const d = await startDashboard(t, { routes, dist: makeDist(t).dist, config: { origin: "https://dash.example.com" } });
  const get = async (Host, p = "/") => (await d.send("GET", p, { headers: { Host } })).status;
  assert.deepEqual([await get(`127.0.0.1:${d.port}`), await get(`localhost:${d.port}`), await get(`[::1]:${d.port}`), await get("dash.example.com")], [200, 200, 200, 200]);
  for (const host of ["evil.example", `evil.example:${d.port}`, "127.0.0.1", `127.0.0.1:${d.port}.evil.example`]) for (const p of ["/", "/api/session"]) assert.equal(await get(host, p), 403, host);
  const noHost = await new Promise((resolve) => { let text = ""; net.connect(d.port, "127.0.0.1").on("data", (c) => { text += c; }).on("close", () => resolve(text)).end("GET / HTTP/1.0\r\n\r\n"); });
  assert.match(noHost, /^HTTP\/1\.1 403 /);
  const b = await d.signedIn("viewer");
  const res = await d.browser().login(b.user.email, undefined, { Host: "dash.example.com", Origin: "https://dash.example.com" });
  assert.ok(res.status === 200 && res.headers["set-cookie"].every((c) => c.endsWith("; Secure")));
});

test("errors keep their status and message, but never a secret, a path or the reason of a crash", async (t) => {
  const b = await (await startDashboard(t, { routes })).signedIn("viewer");
  const logged = [];
  t.mock.method(console, "error", (m) => logged.push(m));
  const want = { "task-not-found": 404, forbidden: 403, "bad-params": 400, "invalid-params": 400, "params-invalid": 400, "date-invalid": 400, "last-owner": 409, "query-too-slow": 503, "projects-required": 500, "db-unavailable": 500, crash: 500 };
  for (const [name, status] of Object.entries(want)) {
    const r = await b.get(`/api/fail/${name}`);
    assert.equal(r.status, status, name);
    assert.deepEqual([Object.keys(r.json), Object.keys(r.json.error)], [["error"], ["code", "message"]]);
    assert.ok(!/hunter22|someone|app\.js/.test(r.text), r.text);
    if (status === 500) assert.ok(r.code === "INTERNAL_ERROR" && !/why/.test(r.text));
    else assert.match(r.json.error.message, new RegExp(`^why ${r.code}`));
  }
  assert.ok(logged.length === 3 && !logged.join().includes("hunter22"));
});

test("static files: page, assets, fallback and headers", async (t) => {
  const { dist } = makeDist(t);
  const d = await startDashboard(t, { dist });
  const page = await d.send("GET", "/");
  assert.deepEqual([page.status, page.text, page.headers["content-type"], page.headers["cache-control"]], [200, "<h1>page</h1>", "text/html; charset=utf-8", "no-cache"]);
  assert.match(page.headers["content-security-policy"], /default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; /);
  const csp = new Map(page.headers["content-security-policy"].split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1).join(" ")]));
  assert.equal(csp.get("script-src"), "'self'", "no inline scripts and no eval");
  for (const name of ["object-src", "base-uri", "frame-ancestors"]) assert.equal(csp.get(name), "'none'", name);
  for (const name of ["font-src", "connect-src", "form-action"]) assert.equal(csp.get(name), "'self'", name);
  assert.deepEqual([page.headers["x-content-type-options"], page.headers["x-frame-options"], page.headers["referrer-policy"]], ["nosniff", "DENY", "same-origin"]);
  const asset = await d.send("GET", "/assets/app-1.js?v=1");
  assert.deepEqual([asset.text, /immutable/.test(asset.headers["cache-control"])], ["run()", true]);
  assert.equal((await d.send("GET", "/tasks/123")).text, page.text);
  assert.deepEqual([(await d.send("HEAD", "/")).status, (await d.send("HEAD", "/")).text, (await d.send("POST", "/")).status], [200, "", 405]);
  for (const p of ["/assets/gone.js", "/.secret.txt", "/notes.log"]) assert.equal((await d.send("GET", p)).status, 404, p);
  fs.writeFileSync(path.join(dist, "assets", "app-2.js"), "new()");
  await d.send("GET", "/");
  assert.equal((await d.send("GET", "/assets/app-2.js")).text, "new()", "a new build needs no restart");
});

test("no request reaches a file outside the build", async (t) => {
  const { box, dist } = makeDist(t);
  fs.symlinkSync(box, path.join(dist, "link"), "junction");
  const d = await startDashboard(t, { dist });
  const tries = ["/../outside.txt", "/assets/../../outside.txt", "/%2e%2e/outside.txt", "/..%2foutside.txt", "/..%5coutside.txt", "/..\\outside.txt", "/%252e%252e/outside.txt", "//outside.txt", "/link/outside.txt", `/${box.replaceAll("\\", "/")}/outside.txt`, "/outside.txt%00.html", "/%ff", "/index.html/../../outside.txt", "http://evil.example/../outside.txt"];
  for (const p of tries) {
    const r = await d.send("GET", encodeURI(decodeURI(p.replaceAll("%", "%25"))).replaceAll("%25", "%"));
    assert.ok([400, 404].includes(r.status) && !r.text.includes("OUTSIDE") && !r.text.includes("taskbot-dist"), `${p} ${r.status}`);
  }
});

test("a missing build says what to do, and the API still works", async (t) => {
  const d = await startDashboard(t, { routes, dist: path.join(BOT, "no-such-folder") });
  const r = await d.send("GET", "/");
  assert.ok(r.status === 503 && /docs\/DASHBOARD\.md/.test(r.text) && !r.text.includes("no-such-folder"));
  assert.equal((await (await d.signedIn("viewer")).get("/api/echo")).status, 200);
});

test("a route that breaks the contract stops the start", () => {
  const good = get("/api/x/:id", async () => 1);
  for (const bad of [{ role: undefined }, { role: "admin" }, { method: "DELETE" }, { path: "/x" }, { path: "/api/login" }, { handler: null }, { numbers: "page" }, { public: true }])
    assert.throws(() => createRouter([{ ...good, ...bad }]), /Dashboard route/, JSON.stringify(bad));
  assert.throws(() => createRouter([good, { ...good, path: "/api/x/:key" }]), /twice/);
  const match = createRouter([good, get("/api/x/all", async () => 2)]);
  assert.deepEqual([match("GET", "/api/x/all").route.path, match("GET", "/api/x/5").params, match("GET", "/api/x/")], ["/api/x/all", { id: "5" }, null]);
});

test("every file in src/dashboard/routes is registered", () => {
  const dir = path.join(BOT, "src/dashboard/routes");
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".js")).map((f) => f.slice(0, -3)) : [];
  assert.deepEqual([...AREAS].sort(), files.sort());
});

test("only this PC by default; more needs two settings and https", (t) => {
  const names = ["DASHBOARD_HOST", "DASHBOARD_PORT", "DASHBOARD_ALLOW_REMOTE", "DASHBOARD_ORIGIN"];
  t.after(() => names.forEach((n) => delete process.env[n]));
  const read = (...values) => { names.forEach((n, i) => { process.env[n] = values[i] ?? ""; }); return readDashboardConfig(); };
  assert.deepEqual(read(), { host: "127.0.0.1", port: 4781, origin: null });
  assert.deepEqual(read("0.0.0.0", "80", "true", "https://dash.example.com/"), { host: "0.0.0.0", port: 80, origin: "https://dash.example.com" });
  for (const bad of [["0.0.0.0"], ["192.168.1.5"], ["", "99999"], ["", "x"], ["", "", "true"], ["", "", "", "https://dash.example.com"], ["", "", "true", "http://dash.example.com"], ["", "", "true", "https://dash.example.com/x"]])
    assert.throws(() => read(...bad), { code: "DASHBOARD_CONFIG" }, bad.join());
  assert.deepEqual([...allowedHosts({ port: 5, origin: null }).keys()], ["127.0.0.1:5", "localhost:5", "[::1]:5"]);
});

const realDir = path.join(BOT, "src/dashboard/routes");
test("the router accepts every real route file", { skip: !fs.existsSync(realDir) && "no route files here yet" }, async () => {
  const all = await Promise.all(fs.readdirSync(realDir).map((f) => import(pathToFileURL(path.join(realDir, f)).href)));
  createRouter(all.flatMap((m) => m.routes));
});
