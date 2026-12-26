// Previews from request to end, with fake dev servers in real worktrees. Nothing here starts Tailscale or cloudflared.
import { read } from "./support/in-process.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { beforeEach, test } from "node:test";
import { taskCard } from "../src/cards/task-card.js";
import { Preview, Task, TaskEvent } from "../src/models/index.js";
import { previewConfig, readEnvFile } from "../src/preview/config.js";
import { buildPreviewPlan } from "../src/preview/plan.js";
import { descendants } from "../src/preview/tree.js";
import { processMatches } from "../src/runner/process.js";
import { stopPreview } from "../src/services/previews.js";
import { BOT, db, git } from "./support/harness.mjs";
import { alive, app, ask, script, setup, until } from "./support/previews.mjs";
import { commitIn } from "./support/tasks.mjs";

beforeEach(async () => { await db(); await Preview.deleteMany({}); });
const code = (c) => (e) => e.code === c;
const one = (command, more = {}) => ({ services: [{ name: "web", command }], ...more });
const WINDOWS = process.platform === "win32";

test("settings: strict, and the bot's own secrets are refused", (t) => {
  assert.equal(previewConfig(undefined), null);
  const web = { name: "web", command: "npm run dev" };
  const good = previewConfig({ services: [web, { name: "api", command: "x", path: "/api" }] });
  assert.deepEqual([good.idle_minutes, good.max_minutes, good.ready_seconds, good.allow_public], [30, 240, 120, false]);
  const api = { name: "api", command: "x", path: "/api" };
  for (const [name, bad] of Object.entries({
    "not an object": "npm start", "no services": { services: [] }, "unknown key": { services: [web], port: 3 }, "same name": { services: [web, { ...api, name: "web" }] },
    "two without a path": { services: [web, { name: "b", command: "x" }] }, "all with a path": { services: [api] }, "same path": { services: [web, api, { ...api, name: "b", path: "/api/" }] },
    "root as a path": { services: [web, { ...api, path: "/" }] }, "bad name": { services: [{ ...web, name: "Web App" }] }, "outside": { services: [{ ...web, cwd: "../x" }] },
    "absolute folder": { services: [{ ...web, cwd: "C:\\x" }] }, "too many": { services: [web, 1, 2, 3, 4].map((n, i) => (i ? { name: `a${n}`, command: "x", path: `/${n}` } : web)) },
    "too long": { services: [web], max_minutes: 721 }, "text for true": { services: [web], allow_public: "true" },
  })) assert.throws(() => previewConfig(bad), code("PREVIEW_CONFIG_INVALID"), name);

  const dir = fs.mkdtempSync(path.join(process.env.TEMP || "/tmp", "taskbot-env-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = script(dir, "test.env", '# note\nexport A="one two"\r\nB = 2\n');
  assert.deepEqual(readEnvFile(file, dir), { A: "one two", B: "2" });
  assert.deepEqual(readEnvFile("test.env", dir), { A: "one two", B: "2" });
  assert.throws(() => readEnvFile("none.env", dir), code("PREVIEW_CONFIG_INVALID"));
  fs.writeFileSync(file, `DB=${process.env.MONGO_URI}\n`);
  assert.throws(() => readEnvFile(file, dir), (e) => e.code === "PREVIEW_CONFIG_INVALID" && !e.message.includes("mongodb:"));
  const old = process.env.TASKBOT_ENV_FILE;
  t.after(() => { process.env.TASKBOT_ENV_FILE = old; });
  process.env.TASKBOT_ENV_FILE = file;
  assert.throws(() => readEnvFile(file, dir), code("PREVIEW_CONFIG_INVALID"));
});

test("only a clean commit in the task's own worktree, with the settings of the main folder", async (t) => {
  const s = await setup(t, one("npm start"));
  const plan = () => buildPreviewPlan(s.task, s.project);
  const first = await plan();
  assert.equal(first.dirty, false);
  // a branch that brings its own settings changes nothing
  fs.writeFileSync(path.join(s.dir, ".taskbot.json"), JSON.stringify({ preview: one("evil") }));
  assert.equal((await plan()).config.services[0].command, "npm start");
  fs.writeFileSync(path.join(s.dir, "new.txt"), "x");
  assert.equal((await plan()).dirty, true);
  fs.rmSync(path.join(s.dir, "new.txt"));
  commitIn(s.dir, "b.txt");
  assert.notEqual((await plan()).hash, first.hash, "another commit");
  await assert.rejects(buildPreviewPlan({ ...s.task, worktree: s.x.dir }, s.project), code("PREVIEW_NEEDS_WORKTREE"));
  await assert.rejects(buildPreviewPlan(s.task, { ...s.project, paths: ["C:/other"] }), code("PREVIEW_NEEDS_WORKTREE"));
  git(s.dir, "switch", "-q", "-c", "other");
  await assert.rejects(plan(), code("PREVIEW_WRONG_BRANCH"));
});

test("backend and frontend behind one address, with test values and without the bot's secrets", async (t) => {
  process.env.SOME_API_KEY = "sk-this-must-stay-out";
  t.after(() => delete process.env.SOME_API_KEY);
  const s = await setup(t, {
    services: [
      { name: "api", command: app("api"), path: "/api", ready: "/api/health", cwd: "backend" },
      { name: "web", command: `${app("web")} \${PORT}`, env: { API: "${PREVIEW_URL_API}", OTHER: "${HOME_X}" } },
    ],
    setup: app("setup", "made.txt"), env_file: "../preview.env",
  });
  fs.mkdirSync(path.join(s.dir, "backend"));
  fs.appendFileSync(path.join(s.x.dir, ".git", "info", "exclude"), "/made.txt\n");
  commitIn(s.dir, "backend/a.txt");
  fs.writeFileSync(path.join(s.x.box, "preview.env"), "DB_PASSWORD=test-value-1\nDATABASE_URL=postgres://localhost/test\n");
  await s.request();
  s.supervise();
  const p = await s.state("running");
  assert.ok(fs.existsSync(path.join(s.dir, "made.txt")), "setup ran in the worktree");
  assert.match(p.urls.local, /^http:\/\/my-shop-\d+\.localhost:\d+$/);
  assert.deepEqual([p.urls.phone, p.urls.public], [undefined, undefined]);
  const host = new URL(p.urls.local).host;

  const web = await ask(p.port, "/page?x=1", { host });
  assert.deepEqual([web.json.mode, web.json.url, web.json.headers["x-forwarded-host"], web.headers["x-robots-tag"]], ["web", "/page?x=1", host, "noindex"]);
  assert.equal(path.basename(web.json.cwd), path.basename(s.dir));
  const { env } = web.json;
  assert.deepEqual([env.DB_PASSWORD, env.OTHER, env.API, env.HOST], ["test-value-1", "${HOME_X}", `http://127.0.0.1:${p.services.find((x) => x.name === "api").port}`, "127.0.0.1"]);
  assert.ok(!JSON.stringify(env).includes("must-stay-out"));
  for (const name of Object.keys(env)) assert.ok(!/MONGO|DISCORD|TASKBOT|CLAUDE|^GH_/i.test(name), name);

  const api = await ask(p.port, "/api/items", { host, method: "POST", body: "hello", headers: { Origin: p.urls.local, Cookie: "a=1; taskbot_session=SECRET; taskbot_device=D; b=2", "Tailscale-User-Login": "me" } });
  assert.deepEqual([api.json.mode, api.json.method, api.json.body, path.basename(api.json.cwd)], ["api", "POST", "hello", "backend"]);
  assert.match(api.json.headers.cookie, /^a=1; ?\s*b=2$/, "the dashboard's cookies stay out");
  assert.equal(api.json.headers["tailscale-user-login"], undefined);
  assert.equal(new URL(api.json.headers.origin).host, api.json.headers.host);
  assert.equal((await ask(p.port, "/apixyz", { host })).json.mode, "web", "only whole path parts count");

  const back = await ask(p.port, "/redirect", { host });
  assert.deepEqual([back.headers.location, back.headers["set-cookie"], back.headers["clear-site-data"], back.headers["strict-transport-security"]], [`${p.urls.local}/next`, ["app=1"], undefined, undefined]);
  const moved = await ask(p.port, "/x", { host: `127.0.0.1:${p.port}` });
  assert.deepEqual([moved.status, moved.headers.location], [307, `${p.urls.local}/x`]);
  for (const wrong of ["evil.example.com", `evil.example.com:${p.port}`, "pc.tail1.ts.net"]) assert.equal((await ask(p.port, "/", { host: wrong })).status, 403);

  const echoed = await new Promise((resolve, reject) => {
    const c = net.connect(p.port, "127.0.0.1", () => c.write(`GET /hmr HTTP/1.1\r\nHost: ${host}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`));
    let got = "", sent = false;
    c.on("data", (d) => { got += d; if (!sent && got.includes("\r\n\r\n")) { sent = true; c.write("ping"); } if (got.endsWith("ping")) { c.destroy(); resolve(got); } }).on("error", reject);
  });
  assert.match(echoed, /^HTTP\/1\.1 101/);

  // the log on the dashboard: there, short, without the test password
  const seen = await until(async () => (await s.now()).services.find((x) => x.output?.includes("web ready")));
  assert.ok(!seen.output.includes("test-value-1"));
  const task = await until(async () => { const now = await s.saved(); return now.preview && now; });
  assert.deepEqual([task.preview.sha, task.preview.url], [p.head, undefined]);
  assert.match(JSON.stringify(taskCard(task, "x").fields), /sirf task-bot wale PC par/);

  // an agent goes on working in the folder
  commitIn(s.dir, "later.txt");
  await until(async () => { const { now } = await s.now(); return now.head !== p.head; });

  await stopPreview(s.task._id);
  const end = await s.state("stopped");
  assert.deepEqual([end.code, end.slot, end.leases, end.urls, end.services.some((x) => x.pid)], ["STOP_REQUESTED", undefined, undefined, undefined, false]);
  assert.ok(end.delete_at > new Date());
  await until(async () => !(await s.saved()).preview);
  assert.equal(await TaskEvent.countDocuments({ task: s.task._id, type: "preview" }), 2);
  // not only the PID: on a busy PC Windows soon gives it to another program
  const ours = (x) => processMatches({ pid: x.pid, startedAt: x.pid_started_at, command: process.execPath });
  assert.deepEqual(await Promise.all(p.services.map(ours)), [false, false]);
  await assert.rejects(ask(p.port, "/", { host }));
});

test("what goes wrong is said, and nothing keeps running", async (t) => {
  const cases = [
    [one(app("silent"), { ready_seconds: 5 }), "PREVIEW_NOT_READY"],
    [one(app("fail", "bad token=abcdef123456")), "PREVIEW_SERVICE_EXITED"],
    [one(app("web"), { setup: app("fail", "no network") }), "PREVIEW_SETUP_FAILED"],
    [one(app("open")), "PREVIEW_EXPOSED", { addresses: ["127.0.0.2"] }],
    [{ services: [{ name: "web", command: app("web"), cwd: "missing" }] }, "PREVIEW_FOLDER_MISSING"],
  ];
  for (const [preview, expected, options] of WINDOWS || process.platform === "linux" ? cases : cases.filter((c) => c[1] !== "PREVIEW_EXPOSED")) {
    const s = await setup(t, preview);
    await s.request();
    const pids = [];
    const supervisor = s.supervise(options);
    const p = await until(async () => { const now = await s.now(); pids.push(...(now.services ?? []).map((x) => x.pid)); return !now.live && now; });
    await supervisor.stop();
    assert.deepEqual([p.state, p.code], ["failed", expected], p.message);
    assert.ok(!JSON.stringify(p.services ?? []).includes("abcdef123456"));
    if (expected === "PREVIEW_SETUP_FAILED") assert.match(p.services[0].output, /no network/);
    assert.ok(pids.filter(Boolean).every((pid) => !alive(pid)), expected);
  }
});

test("a commit or setting that changed after the click is not started; a request waits only a minute", async (t) => {
  const s = await setup(t, one(app("web")));
  const plan = await buildPreviewPlan(s.task, s.project);
  commitIn(s.dir, "b.txt");
  await s.request({}, plan);
  const v = s.supervise();
  const p = await until(async () => { const now = await s.now(); return !now.live && now; });
  assert.equal(p.code, "PREVIEW_CHANGED");
  await v.stop();
  const again = await s.request();
  await assert.rejects(s.request(), code("PREVIEW_EXISTS"));
  await Preview.updateOne({ _id: again._id }, { $set: { expires_at: new Date(0) } });
  s.supervise();
  assert.equal((await until(async () => { const now = await s.now(); return !now.live && now; })).code, "NOT_PICKED_UP");
});

test("at most three at once, and a stop before the start costs nothing", async (t) => {
  const all = [];
  for (let i = 0; i < 4; i++) all.push(await setup(t, one("x")));
  const got = await Promise.allSettled(all.map((s) => s.request()));
  assert.deepEqual(got.map((r) => r.reason?.code ?? "ok").sort(), ["PREVIEW_LIMIT", "ok", "ok", "ok"]);
  assert.deepEqual((await Preview.distinct("slot")).sort(), [1, 2, 3]);
  const free = all[got.findIndex((r) => r.status === "fulfilled")];
  assert.equal((await stopPreview(free.task._id)).state, "stopped");
  await all[got.findIndex((r) => r.status === "rejected")].request();
});

test("it ends when nobody uses it, when time is up, when the task ends and when the app crashes", async (t) => {
  const minute = 300; // of the test
  const idle = await setup(t, one(app("web"), { idle_minutes: 5 }));
  const time = await setup(t, one(app("web"), { idle_minutes: 240, max_minutes: 10 }));
  const both = [idle, time];
  await Promise.all(both.map((s) => s.request()));
  idle.supervise({ minute });
  const ended = await Promise.all(both.map((s) => until(async () => { const now = await s.now(); return !now.live && now; })));
  assert.deepEqual(ended.map((p) => [p.state, p.code]), [["stopped", "IDLE"], ["stopped", "MAX_TIME"]]);

  const merged = await setup(t, one(app("web")));
  const crash = await setup(t, one(app("web")));
  await Promise.all([merged.request(), crash.request()]);
  const [, p] = await Promise.all([merged.state("running"), crash.state("running")]);
  await Task.updateOne({ _id: merged.task._id }, { $set: { pr_state: "MERGED" } });
  await ask(p.port, "/crash", { host: new URL(p.urls.local).host });
  assert.equal((await until(async () => { const now = await merged.now(); return !now.live && now; })).code, "TASK_ENDED");
  const broken = await until(async () => { const now = await crash.now(); return !now.live && now; });
  assert.deepEqual([broken.state, broken.code], ["failed", "PREVIEW_SERVICE_EXITED"]);
  assert.match(broken.message, /exit code 3/);
});

test("phone and public link: own port on Tailscale, both closed again, only the public one in the PR", async (t) => {
  const s = await setup(t, one(app("web"), { allow_public: true }), { pr_url: "https://github.com/x/demo/pull/7", pr_state: "OPEN" });
  const { box } = s.x;
  const calls = path.join(box, "calls.txt"), serve = path.join(box, "serve.json");
  fs.writeFileSync(serve, "{}");
  const done = () => fs.readFileSync(calls, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const name = "my-pc.tail1.ts.net";
  for (const v of ["TASKBOT_TAILSCALE", "TASKBOT_CLOUDFLARED"]) t.after(() => delete process.env[v]);
  process.env.TASKBOT_TAILSCALE = script(box, "tailscale.mjs", `import fs from "node:fs"; const a = process.argv.slice(2), f = ${JSON.stringify(serve)};
    fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(a) + "\\n");
    if (a[0] === "status") console.log(JSON.stringify({ BackendState: "Running", Self: { DNSName: "${name}." }, CertDomains: ["${name}"] }));
    else if (a[1] === "status") console.log(fs.readFileSync(f, "utf8"));
    else if (a.at(-1) === "off") fs.writeFileSync(f, "{}");
    else { const port = a[2].split("=")[1]; fs.writeFileSync(f, JSON.stringify({ TCP: { [port]: { HTTPS: true } }, Web: { ["${name}:" + port]: { Handlers: { "/": { Proxy: a[3] } } } } })); }`);
  process.env.TASKBOT_CLOUDFLARED = script(box, "cloudflared.mjs", `console.error("INF |  https://quiet-river-12.trycloudflare.com  |", process.argv.slice(2).join(" ")); setInterval(() => {}, 1000);`);

  await s.request({ phone: true, isPublic: true });
  s.supervise();
  const p = await s.state("running");
  assert.deepEqual({ ...p.urls }, { local: p.urls.local, phone: `https://${name}:${p.port}`, public: "https://quiet-river-12.trycloudflare.com" });
  assert.deepEqual(done().find((a) => a.includes("--bg")), ["serve", "--bg", `--https=${p.port}`, `http://127.0.0.1:${p.port}`]);
  assert.ok(!fs.readFileSync(calls, "utf8").includes("funnel"));
  for (const url of [p.urls.phone, p.urls.public]) assert.equal((await ask(p.port, "/", { host: new URL(url).host })).json.headers["x-forwarded-proto"], "https");
  const comments = read().comments.filter((c) => c.includes("trycloudflare"));
  assert.equal(comments.length, 1);
  assert.ok(!/ts\.net|localhost/.test(comments[0]) && comments[0].includes(p.head.slice(0, 7)));
  assert.equal((await until(async () => (await s.saved()).preview)).url, p.urls.public);
  const tunnel = p.services.find((x) => x.name === "public link");
  assert.ok(alive(tunnel.pid));
  await stopPreview(s.task._id);
  await s.state("stopped");
  assert.deepEqual(done().at(-1), ["serve", `--https=${p.port}`, "off"]);
  assert.ok(!alive(tunnel.pid));

  // a port the owner uses for something else is left alone, and the preview still works on this PC
  fs.writeFileSync(serve, JSON.stringify({ TCP: { [p.port]: { HTTPS: true } }, Web: { [`${name}:${p.port}`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:8080" } } } } }));
  await s.request({ phone: true });
  const second = await s.state("running");
  assert.equal(second.urls.phone, undefined);
  assert.match(second.note, /Phone ka link nahi bana/);
  assert.equal((await ask(p.port, "/", { host: `${name}:${p.port}` })).status, 403);
  await stopPreview(s.task._id);
  await s.state("stopped");
  assert.match(fs.readFileSync(serve, "utf8"), /8080/);
});

test("public link only where the project allows it", async (t) => {
  const s = await setup(t, one(app("web")));
  await s.request({ isPublic: true });
  s.supervise();
  assert.equal((await until(async () => { const now = await s.now(); return !now.live && now; })).code, "PREVIEW_PUBLIC_OFF");
});

// The real script in a process of its own, killed the hard way.
const server = (t, env = {}) => {
  const child = spawn(process.execPath, [path.join(BOT, "preview-server.js")], { env: { ...process.env, ...env }, stdio: ["pipe", "ignore", "pipe"], windowsHide: true, detached: true });
  let log = "";
  child.stderr.on("data", (d) => { log += d; });
  t.after(() => child.kill());
  return { child, log: () => log, exited: new Promise((r) => child.once("exit", r)) };
};
const pidsIn = (file) => until(() => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } });

test("the dashboard goes away: the supervisor ends its previews and itself", async (t) => {
  const s = await setup(t, null);
  const file = path.join(s.x.box, "pids.json");
  s.x.configure({ preview: one(app("tree", file)) });
  const v = server(t);
  await s.request();
  const p = await s.state("running").catch((e) => { throw new Error(`${e.message}\n${v.log()}`); });
  const pids = [...(await pidsIn(file)), p.services[0].pid];
  assert.ok(pids.every(alive));
  v.child.stdin.destroy();
  assert.equal(await v.exited, 0);
  assert.equal((await s.now()).code, "SUPERVISOR_CLOSED");
  assert.deepEqual(pids.map(alive), [false, false, false]);
});

test("the supervisor is killed: no orphans, and the next one tidies up, also a child whose parent is gone", async (t) => {
  const s = await setup(t, null);
  const file = path.join(s.x.box, "pids.json");
  s.x.configure({ preview: { services: [{ name: "web", command: app("tree", file), env: { LEAVE_MS: "45000" } }] } });
  const v = server(t);
  await s.request();
  const p = await s.state("running").catch((e) => { throw new Error(`${e.message}\n${v.log()}`); });
  const [web, grandchild] = await pidsIn(file);
  if (WINDOWS) await until(async () => (await s.now()).services[0].known?.some((k) => k.pid === grandchild), 90_000);
  v.child.kill("SIGKILL"); // only the supervisor itself, not its children
  await v.exited;
  await until(() => !alive(p.services[0].pid) && !alive(web)).catch((e) => { throw new Error(`${e.message}: launcher ${alive(p.services[0].pid)}, web ${alive(web)}, grandchild ${alive(grandchild)}\n${v.log()}`); }); // the launcher noticed by itself
  assert.equal((await s.now()).live, true);
  await Preview.updateOne({ task: s.task._id }, { $set: { "leases.run.until": new Date(0) } });
  s.supervise();
  const end = await until(async () => { const now = await s.now(); return !now.live && now; });
  assert.deepEqual([end.state, end.code, end.slot], ["failed", "SUPERVISOR_DIED", undefined]);
  assert.ok(!alive(grandchild));
  await until(async () => !(await s.saved()).preview);
});

test("recovery ends only what is provably its own", { skip: !WINDOWS }, async (t) => {
  const s = await setup(t, one(app("web")));
  const stranger = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", windowsHide: true });
  t.after(() => stranger.kill());
  const crashed = async (service) => {
    const doc = await s.request();
    await Preview.updateOne({ _id: doc._id }, { $set: { state: "running", leases: { run: { owner: "gone", until: new Date(0) } }, services: [{ name: "web", pid: stranger.pid, ...service }] } });
    return doc;
  };
  // the PID is in use again by a later program
  await crashed({ pid_started_at: new Date(Date.now() - 3_600_000), known: [{ pid: stranger.pid, created: Date.now() - 3_600_000, file: process.execPath }] });
  const v = s.supervise();
  assert.equal((await until(async () => { const now = await s.now(); return !now.live && now; })).code, "SUPERVISOR_DIED");
  assert.ok(alive(stranger.pid));
  await v.stop();
  // no start time saved: it cannot tell, so it asks the owner and keeps the record
  await crashed({ pid_started_at: null });
  s.supervise();
  const p = await until(async () => { const now = await s.now(); return now.attention && now; });
  assert.ok(p.live && p.attention.includes(String(stranger.pid)));
  assert.ok(alive(stranger.pid));
  stranger.kill();
  await Preview.updateOne({ _id: p._id }, { $set: { "leases.run.until": new Date(0) } });
  assert.equal((await until(async () => { const now = await s.now(); return !now.live && now; })).state, "failed");
});

test("descendants: through a dead parent, but never through a PID that is used again", () => {
  const at = 1_000_000_000_000;
  const p = (pid, parent, created, file = "a") => ({ pid, parent, created, file });
  const pids = (list, launcher) => descendants(list, { startedAt: new Date(at), ...launcher }).map((x) => x.pid);
  assert.deepEqual(pids([p(100, 1, at), p(101, 100, at + 5), p(102, 101, at + 9), p(200, 1, at + 9)], { pid: 100 }), [101, 102]);
  assert.deepEqual(pids([p(101, 100, at + 5)], { pid: 100 }), [101], "the launcher is gone");
  assert.deepEqual(pids([p(100, 1, at + 90_000), p(101, 100, at + 5), p(300, 100, at + 95_000)], { pid: 100 }), [101], "its PID belongs to another program now");
  assert.deepEqual(pids([p(103, 102, at + 50)], { pid: 100, known: [{ pid: 102, created: at + 9, file: "a" }] }), [103], "the parent in between is gone");
  assert.deepEqual(pids([p(102, 1, at + 99_000), p(103, 102, at + 99_500)], { pid: 100, known: [{ pid: 102, created: at + 9, file: "a" }] }), []);
});
