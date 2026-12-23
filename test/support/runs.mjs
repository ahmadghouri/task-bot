// A task in its own worktree and stand-ins for the agent process and the claims. Nothing here starts an agent.
import fs from "node:fs";
import path from "node:path";
import { BotError } from "../../src/errors.js";
import { AgentRun, AuditLog, Project, Runner, Task } from "../../src/models/index.js";
import { approveRun } from "../../src/runner/approval.js";
import { buildPlan } from "../../src/runner/plan.js";
import { projectKey } from "../../src/services/projects.js";
import { requestRun } from "../../src/services/runs.js";
import { db, git, makeRepo } from "./harness.mjs";
import { slash, wtDir } from "./tasks.mjs";

export const wipe = async () => { await db(); await Promise.all([AgentRun, AuditLog, Runner].map((m) => m.deleteMany({}))); };

export async function setup(t, over = {}) {
  await db();
  const x = makeRepo(t);
  const dir = wtDir(x, "1-demo");
  fs.appendFileSync(path.join(x.dir, ".git", "info", "exclude"), "/ignored/\n/.env\n");
  git(x.dir, "worktree", "add", "-q", "--no-track", "-b", "feat/1-demo", dir);
  const key = projectKey(git(x.dir, "remote", "get-url", "origin"));
  const project = (await Project.create({ key, name: "demo" })).toObject();
  const task = (await Task.create({
    project: project._id, number: 1, title: "Demo", title_key: "demo", kind: "feat", status: "in_progress", active: true, version: 1,
    issue: 1, branch: "feat/1-demo", base: "main", worktree: slash(dir), description: "Do it", checklist: ["one", "two"], checklist_done: ["one"], ...over,
  })).toObject();

  const config = { enabled: true, confinementVerified: true, maxCostUsd: 2, maxMinutes: 5, projects: [{ key, path: x.dir }], claude: { command: "unused", args: [] } };
  const calls = { started: 0, killed: [], claimed: [], renewed: [], released: [] };
  const deps = {
    loadRunnerConfig: () => config,
    buildCommand: (c, { cwd, limits }) => ({ command: process.execPath, args: ["--fake-agent", cwd, String(limits.maxCostUsd)] }),
    runAgent: async (o) => { calls.started++; calls.last = o; o.onStart({ pid: 2 ** 30, startedAt: new Date() }); return done(); },
    processMatches: async () => false,
    killTree: async (pid) => { calls.killed.push(pid); },
    claimLimit: () => 3,
    claimTask: async (id, owner) => { calls.claimed.push([String(id), owner]); },
    renewClaims: async (owner) => { calls.renewed.push(owner); return 1; },
    releaseTask: async (id, owner) => { calls.released.push([String(id), owner]); },
  };
  const request = async () => { await buildPlan({ task: task._id, project: project._id }, deps); return requestRun(task); };
  const approve = (run, io = owner()) => approveRun(String(run._id), io, deps);
  return { x, dir, project, task, config, deps, calls, request, approve, approved: async () => { const r = await request(); await approve(r); return r; }, run: () => AgentRun.findOne({ task: task._id }).sort({ created_at: -1 }).lean() };
}

export const done = (over) => ({ reason: "exited", exitCode: 0, durationMs: 5, summary: "ok", turns: 2, costUsd: 0.5, isError: false, ...over });
export const claimed = () => { throw new BotError("CLAIMED", "someone else"); };

// The owner's terminal. `answer` gets the code that was shown.
export function owner(answer = (code) => code, over = {}) {
  const io = { interactive: true, env: {}, shown: "", write: (s) => { io.shown += s; }, ask: async (s) => answer(s.match(/Code: (\w+)/)[1]), ...over };
  return io;
}
export async function until(check, ms = 20_000) {
  for (const end = Date.now() + ms; ; ) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) throw new Error("waited too long");
    await new Promise((r) => setTimeout(r, 20));
  }
}
