// The runner process: takes one approved run at a time, watches it, and writes down what happened.
// It never commits, pushes, runs checks or opens a PR.
import { randomUUID } from "node:crypto";
import os from "node:os";
import { isDuplicateKey } from "../db/connection.js";
import { BotError } from "../errors.js";
import { Project, Runner } from "../models/index.js";
import { redact } from "../redact.js";
import { resolveRepo } from "../repo.js";
import { approvedRuns, audit, consumeApproval, expireRuns, finishRun, invalidate, markSpawned, noteWaiting, renewRun, savePid } from "../services/runs.js";
import { sleep } from "../util.js";
import { allowedProject, checkConfig, FRESH_MS } from "./available.js";
import { inspectRun } from "./inspect.js";
import { buildPlan } from "./plan.js";
import { clean } from "./prompt.js";
import { claimOwner, endProcess, recoverRuns } from "./recover.js";

// Reasons of ours to end an agent, and the state each one leads to.
const ENDS = {
  STOP_REQUESTED: "stopped", RUNNER_CLOSED: "stopped", RUNNER_OFF: "stopped", TIME_LIMIT: "timed_out",
  LEASE_LOST: "interrupted", CLAIM_LOST: "interrupted", DB_LOST: "interrupted", RUNNER_ERROR: "failed",
};
const exists = (pid) => {
  try {
    return process.kill(pid, 0);
  } catch (e) {
    return e.code === "EPERM";
  }
};

export function createRunner(deps, options = {}) {
  const o = { pollMs: 5000, beatMs: 5000, leaseMs: 30_000, graceMs: 15_000, saveMs: 5 * 60_000, host: os.hostname(), log: console.log, ...options };
  const id = randomUUID();
  let closing = false;
  let abortCurrent;
  let wake;
  let main;
  let lastError = "";

  const say = (text) => o.log(redact(text));
  const complain = (e) => {
    if (e.message !== lastError) say(`⚠️ ${e.message}`);
    lastError = e.message;
  };

  async function readConfig() {
    const config = await deps.loadRunnerConfig();
    checkConfig(config);
    return config;
  }

  // Tells runnerAvailable() that we are here. One runner per PC.
  async function seen(config) {
    const now = Date.now();
    const old = await Runner.findById(o.host).lean();
    const free = old && !exists(old.pid) ? { instance: old.instance } : { $or: [{ instance: id }, { last_seen_at: { $lte: new Date(now - FRESH_MS) } }] };
    try {
      await Runner.updateOne({ _id: o.host, ...free }, { $set: { instance: id, pid: process.pid, projects: (config?.projects || []).map((p) => p.key), last_seen_at: new Date(now) } }, { upsert: true });
    } catch (e) {
      throw isDuplicateKey(e) ? new BotError("RUNNER_EXISTS", "Is PC par ek runner pehle se chal raha hai.") : e;
    }
  }

  // One look for work. Returns true when a run was carried out.
  async function round() {
    await expireRuns();
    await recoverRuns(deps, { host: o.host });
    let config;
    try {
      config = await readConfig();
    } catch (e) {
      await seen(null); // still here, but available for nothing
      throw e;
    }
    await seen(config);
    for (const run of await approvedRuns(o.host)) {
      if (closing) return false;
      if (await attempt(run, config)) return true;
    }
    return false;
  }

  async function attempt(run, config) {
    const owner = claimOwner(run);
    let blocked = false;
    try {
      const { key } = await Project.findById(run.project).lean();
      const limit = deps.claimLimit(await resolveRepo(allowedProject(config, key).path));
      await deps.claimTask(run.task, owner, { limit, client: "local runner" });
    } catch (e) {
      if (!(e instanceof BotError)) throw e;
      await noteWaiting(run, e.code); // another agent still works on the task; the approval stays valid until it expires
      return false;
    }
    try {
      let plan;
      try {
        plan = await buildPlan(run, deps);
        if (plan.hash !== run.hash) throw new BotError("PLAN_CHANGED", "manzoori ke baad kuch badal gaya");
      } catch (e) {
        if (!(e instanceof BotError)) throw e;
        await invalidate(run, e.code);
        await audit("run_start", run, { ok: false, code: e.code, actor: "runner" });
        say(`Run ${run._id} shuru nahi hua, manzoori khatam: ${e.message}`);
        return false;
      }
      const taken = !closing && (await consumeApproval(run, plan, id, o.leaseMs));
      if (!taken) return false;
      await audit("run_start", taken, { actor: "runner" });
      say(`▶️ Run ${run._id}: TB-${plan.number} shuru`);
      await carryOut(taken, plan, owner);
      return true;
    } catch (e) {
      blocked = e.code === "AGENT_ALIVE";
      throw e;
    } finally {
      // Nobody else may have the task while the agent could still be writing. Recovery releases it.
      if (!blocked) await deps.releaseTask(run.task, owner).catch(complain); // else the claim expires by itself
    }
  }

  async function carryOut(run, plan, owner) {
    const control = new AbortController();
    const timeoutMs = plan.limits.maxMinutes * 60_000;
    let why; // our reason to end it; the first one counts
    let agent; // the process, once it is known
    let settled = false;
    let over = false;
    let beatTimer, beating, guard, limit, backup;

    let giveUp;
    const hung = new Promise((r) => { giveUp = r; });
    // Unknown counts as alive.
    const dead = () => (agent ? endProcess(agent, deps).catch((e) => { complain(e); return false; }) : false);
    const abort = (reason) => {
      if (why || settled) return;
      why = reason;
      control.abort();
      // runAgent should end its process by itself. If it hangs, we do it.
      backup = setTimeout(async () => { if (!settled) giveUp({ reason: "stopped", alive: !(await dead()) }); }, o.graceMs);
    };
    // Fires when the lease could not be renewed in time, even if a database call never returns.
    const armGuard = (from) => {
      clearTimeout(guard);
      guard = setTimeout(() => abort("DB_LOST"), Math.max(0, o.leaseMs * 0.8 - (Date.now() - from)));
    };
    const beat = async () => {
      const from = Date.now();
      try {
        const now = await renewRun(run._id, id, o.leaseMs);
        if (!now) return over || abort("LEASE_LOST");
        if (over) return;
        armGuard(from);
        if (now.stop_requested) abort("STOP_REQUESTED");
        let config;
        try {
          config = await readConfig();
        } catch (e) {
          if (!(e instanceof BotError)) throw e;
          abort("RUNNER_OFF"); // the owner switched it off
        }
        if ((await deps.renewClaims(owner)) === 0) abort("CLAIM_LOST");
        await seen(config);
      } catch (e) {
        if (e.code === "CLAIMED") abort("CLAIM_LOST");
        complain(e);
      }
      if (!over) beatTimer = setTimeout(() => { beating = beat(); }, o.beatMs);
    };

    abortCurrent = abort;
    if (closing) abort("RUNNER_CLOSED");
    armGuard(Date.now());
    beatTimer = setTimeout(() => { beating = beat(); }, o.beatMs);
    try {
      let end = { reason: "stopped" };
      if (!(await markSpawned(run._id, id))) abort("STOP_REQUESTED");
      if (!control.signal.aborted) {
        limit = setTimeout(() => abort("TIME_LIMIT"), timeoutMs + o.graceMs);
        const job = deps.runAgent({
          command: plan.command, args: plan.args, cwd: plan.worktree, prompt: plan.prompt, timeoutMs, signal: control.signal,
          // runAgent waits for this before it hands over the prompt: without the PID a crash could not be cleaned up
          onStart: async ({ pid, startedAt }) => {
            agent = { pid, startedAt, command: plan.command };
            try {
              if (!(await savePid(run._id, id, agent))) abort("LEASE_LOST");
            } catch {
              abort("DB_LOST");
            }
          },
        }).catch(async (e) => {
          complain(e);
          return { reason: "error", alive: Boolean(agent) && !(await dead()) };
        });
        end = await Promise.race([job, hung]);
      }
      settled = true;
      clearTimeout(limit);
      if (end.alive) throw new BotError("AGENT_ALIVE", `Agent ka process (PID ${agent?.pid ?? "maloom nahi"}) band nahi ho saka. Run band nahi mana jayega jab tak ye khatam na ho.`);
      await writeDown(run, plan, end, why);
    } finally {
      settled = over = true;
      abortCurrent = undefined;
      for (const t of [beatTimer, guard, limit, backup]) clearTimeout(t);
      await beating; // a late one would say that a closed runner is still here
    }
  }

  function outcome(end, why, gitOk) {
    if (!gitOk) return ["failed", "GIT_FILE_CHANGED"];
    if (end.reason === "timed_out") return ["timed_out", "TIME_LIMIT"];
    if (end.reason === "failed_to_start") return ["failed", "START_FAILED"];
    if (end.reason === "exited") {
      if (end.exitCode !== 0 || end.isError) return ["failed", "AGENT_FAILED"];
      return end.isError === false ? ["needs_review", undefined] : ["failed", "NO_RESULT"]; // exit code 0 alone is not success
    }
    const code = end.reason === "stopped" ? why || "STOP_REQUESTED" : "RUNNER_ERROR";
    return [ENDS[code], code];
  }

  async function writeDown(run, plan, end, why) {
    let seenAfter;
    try {
      seenAfter = await inspectRun({ dir: plan.worktree, git: plan.git, head: plan.head, before: plan.before });
    } catch (e) {
      seenAfter = { gitOk: true, failed: true, result: { notes: [redact(`Tabdeeliyan check nahi ho sakin, khud dekho: ${e.message}`).slice(0, 500)] } };
    }
    let [state, code] = outcome(end, why, seenAfter.gitOk);
    if (seenAfter.failed && state === "needs_review") [state, code] = ["failed", "INSPECT_FAILED"];
    const number = (n) => (Number.isFinite(n) ? n : undefined);
    const result = {
      ...seenAfter.result,
      exit_code: number(end.exitCode), duration_ms: number(end.durationMs), turns: number(end.turns), cost_usd: number(end.costUsd),
      summary: clean(redact(String(end.summary ?? ""))).slice(0, 2000) || undefined,
    };
    if (result.cost_usd > plan.limits.maxCostUsd) result.notes.push(`Kharcha ($${result.cost_usd}) had ($${plan.limits.maxCostUsd}) se zyada bataya gaya`);

    // The database may be away for a while. If it stays away, recovery ends the run later.
    let saved;
    for (const until = Date.now() + o.saveMs; ; ) {
      try {
        saved = await finishRun(run._id, id, state, { code, result });
        break;
      } catch (e) {
        if (Date.now() >= until) throw e;
        complain(e);
        await sleep(Math.min(1000, o.beatMs));
      }
    }
    if (!saved) return say(`Run ${run._id}: is dauran kisi aur ne sambhal liya, nateeja save nahi hua`);
    await audit("run_finish", saved, { ok: state === "needs_review", code, actor: "runner", ms: result.duration_ms });
    say(`⏹️ Run ${run._id}: ${state}${code ? ` (${code})` : ""}, ${result.files_total ?? "?"} files badlin. Dekho: ${plan.worktree}`);
  }

  async function work() {
    while (!closing) {
      try {
        const busy = await round();
        lastError = "";
        if (busy) continue;
      } catch (e) {
        if (e.code === "RUNNER_EXISTS") throw e;
        complain(e);
      }
      if (!closing) await new Promise((r) => { wake = r; setTimeout(r, o.pollMs); });
    }
  }

  return {
    round,
    async start() {
      await seen(await readConfig());
      main = work();
      return main;
    },
    // Ends a running agent too.
    async stop() {
      closing = true;
      abortCurrent?.("RUNNER_CLOSED");
      wake?.();
      await main?.catch(() => {});
      await Runner.updateOne({ _id: o.host, instance: id }, { $set: { last_seen_at: new Date(0) } }).catch(() => {});
    },
  };
}
