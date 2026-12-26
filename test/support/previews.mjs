// A task in its own worktree with preview settings, and a supervisor that uses fake dev servers on free ports.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Preview, Project, Task } from "../../src/models/index.js";
import { buildPreviewPlan } from "../../src/preview/plan.js";
import { createSupervisor } from "../../src/preview/supervisor.js";
import { projectKey } from "../../src/services/projects.js";
import { requestPreview } from "../../src/services/previews.js";
import { db, git, makeRepo } from "./harness.mjs";
import { slash, wtDir } from "./tasks.mjs";

export const APP = slash(fileURLToPath(new URL("./fake-app.mjs", import.meta.url)));
export const app = (mode, value = "") => `node "${APP}" ${mode} "${slash(value)}"`;
export const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
export const FAST = { pollMs: 100, beatMs: 200, leaseMs: 20_000, lookMs: 400, addresses: [], log: () => {} };

// Four test files of other agents may run at the same time, so the range depends on the process.
process.env.PREVIEW_PORT = String(20_000 + (process.pid % 9000) * 4);

export async function until(check, ms = 180_000) {
  for (const end = Date.now() + ms; ; ) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) throw new Error("waited too long");
    await new Promise((r) => setTimeout(r, 50));
  }
}

let n = 0;
export async function setup(t, preview, over = {}) {
  await db();
  const supervisors = [];
  t.after(() => Promise.all(supervisors.map((v) => v.stop()))); // before makeRepo: a running preview keeps its folder busy
  const x = makeRepo(t);
  const number = ++n;
  const branch = `feat/${number}-demo`;
  const dir = wtDir(x, `${number}-demo`);
  git(x.dir, "worktree", "add", "-q", "--no-track", "-b", branch, dir);
  x.configure({ base_branch: "main", preview });
  const project = (await Project.create({ key: projectKey(git(x.dir, "remote", "get-url", "origin")), name: "My Shop", paths: [slash(x.dir)] })).toObject();
  const task = (await Task.create({
    project: project._id, number, title: `Demo ${number}`, title_key: `demo ${number}`, kind: "feat", status: "in_progress", active: true, version: 1,
    issue: number, branch, base: "main", worktree: slash(dir), ...over,
  })).toObject();
  const s = {
    x, dir, project, task,
    request: async (more = {}, plan) => requestPreview(task, plan ?? (await buildPreviewPlan(task, project)), { actor: undefined, phone: false, isPublic: false, ...more }),
    supervise: (options) => { const v = createSupervisor({ ...FAST, ...options }); supervisors.push(v); v.start(); return v; },
    now: () => Preview.findOne({ task: task._id }).sort({ created_at: -1 }).lean(),
    saved: () => Task.findById(task._id).lean(),
    state: (state) => until(async () => { const p = await s.now(); if (p.state === state) return p; if (!p.live) throw new Error(`${p.state} ${p.code}: ${p.message}\n${JSON.stringify(p.services)}`); }),
  };
  return s;
}

// Any Host and cookies, without following redirects.
export const ask = (port, url, { host, method = "GET", headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const req = http.request({ host: "127.0.0.1", port, path: url, method, agent: false, headers: { Host: host, ...headers } }, async (res) => {
    let text = "";
    for await (const d of res.setEncoding("utf8")) text += d;
    resolve({ status: res.statusCode, headers: res.headers, text, json: /json/.test(res.headers["content-type"]) ? JSON.parse(text) : null });
  });
  req.on("error", reject);
  req.end(body);
});

export function script(dir, name, code) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, code);
  return file;
}
