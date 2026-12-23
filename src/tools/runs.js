import { z } from "zod";
import { connectDb } from "../db/connection.js";
import { runnerAvailable } from "../runner/available.js";
import { buildPlan } from "../runner/plan.js";
import { recoverRun } from "../runner/recover.js";
import { loadDeps } from "../runner/wiring.js";
import { BotError } from "../errors.js";
import { redact } from "../redact.js";
import { Task } from "../models/index.js";
import { expireRuns, findRun, listRuns, liveRuns, requestRun, stopRun } from "../services/runs.js";
import { openProject } from "../services/projects.js";
import { humanDuration } from "../util.js";
import { openTask, projectDir } from "./common.js";

const runId = z.string().trim().optional();

const STATE = {
  awaiting_approval: "user ki manzoori ka intezar", approved: "manzoor, runner ka intezar", running: "chal raha hai",
  needs_review: "khatam, user ka review baqi", failed: "fail", stopped: "roka gaya", timed_out: "waqt khatam",
  interrupted: "darmiyan mein toot gaya", expired: "expire",
};

export const request = {
  name: "request_run",
  config: {
    description: "Local runner se is task par kaam karwane ki DARKHWAST. Ye khud kuch nahi chalata aur manzoor nahi kar sakta: user apne terminal mein poora plan dekh kar manzoor karta hai. Task apne worktree mein aur sab changes committed hone chahiye. Sirf jab user ne kaha ho.",
    inputSchema: { project_dir: projectDir },
  },
  async handler({ project_dir }, meta, deps) {
    const { project, task } = await openTask(project_dir, meta);
    deps ||= await loadDeps();
    await buildPlan({ task: task._id, project: project._id }, deps); // a request that could never run is refused now
    const run = await requestRun(task);
    const now = await runnerAvailable(project, deps);
    return [
      `✅ Run ki darkhwast ban gayi (TB-${task.number}). Abhi kuch nahi chala.`,
      `- Run: ${run._id}`,
      "- User apne terminal mein, task-bot folder se, manzoor kare:",
      `  npm run approve-run -- ${run._id}`,
      `- Darkhwast ${run.expires_at.toLocaleString()} tak hai, manzoori ke baad 30 minute`,
      now.available ? "- Runner chal raha hai" : `- ${now.reason}`,
      "\nTask par tumhara apna claim ho to release_task chalao, warna runner intezar karega. Is worktree mein ab kuch na badlo: koi bhi tabdeeli manzoori khatam kar deti hai.",
    ].join("\n");
  },
};

function details(run) {
  const r = run.result;
  const list = (title, files) => (files?.length ? [`${title}:`, ...files.map((f) => `  ${f}`)] : []);
  return [
    ...(run.waiting && run.state === "approved" ? [`Intezar ki wajah: ${run.waiting}`] : []),
    ...(run.stop_requested && run.live ? ["Rokne ka kaha gaya hai"] : []),
    ...(run.attention ? [`⚠️ ${run.attention}`] : []),
    ...(run.worktree ? [`Folder: ${run.worktree}`] : []),
    ...(r ? [
      `Waqt: ${r.duration_ms === undefined ? "maloom nahi" : humanDuration(r.duration_ms)}, turns: ${r.turns ?? "maloom nahi"}, kharcha (andaza): ${r.cost_usd === undefined ? "maloom nahi" : `$${r.cost_usd}`}`,
      ...list(`Badli hui files (${r.files_total ?? 0})`, r.files),
      ...list("⚠️ In par khas nazar dalo", r.sensitive),
      ...list("⚠️ Ye git status mein nazar nahi aatin", r.hidden),
      ...(r.notes || []).map((n) => `⚠️ ${n}`),
      ...(r.summary ? ["Agent ka apna bayan (tasdeeq shuda nahi):", r.summary] : []),
    ] : []),
    ...(run.state === "needs_review" ? ["\nKuch commit nahi hua aur tests nahi chale. User tabdeeliyan dekhe, phir commit aur finish_task."] : []),
  ];
}
const line = (run, number) => `${run._id} TB-${number ?? "?"} [${run.state}] ${STATE[run.state]}${run.code ? ` (${run.code})` : ""}, ${run.created_at.toLocaleString()}`;

export const status = {
  name: "run_status",
  config: {
    description: "Local runner ki halat aur runs ki list. run_id do to us run ki tafseel: badli hui files, kharcha, nateeja.",
    inputSchema: { project_dir: projectDir, run_id: runId },
  },
  async handler({ project_dir, run_id }, meta, deps) {
    const { project } = await openProject(project_dir, meta);
    await expireRuns();
    if (run_id) {
      const run = await findRun(run_id);
      if (!run.project.equals(project._id)) throw new BotError("RUN_NOT_FOUND", `Run '${run_id}' is project ka nahi.`);
      return redact([line(run, (await Task.findById(run.task).lean())?.number), ...details(run)].join("\n"));
    }
    let runner;
    try {
      runner = await runnerAvailable(project, deps || (await loadDeps()));
    } catch (e) {
      if (!(e instanceof BotError)) throw e;
      runner = { reason: e.message };
    }
    const runs = await listRuns(project._id);
    const numbers = new Map((await Task.find({ _id: { $in: runs.map((r) => r.task) } }).select("number").lean()).map((t) => [String(t._id), t.number]));
    return redact([
      runner.available ? "Runner: chal raha hai" : `Runner: dastyab nahi. ${runner.reason}`, "",
      ...(runs.length ? runs.flatMap((r) => [line(r, numbers.get(String(r.task))), ...(r.live && r.attention ? [`  ⚠️ ${r.attention}`] : [])]) : ["Koi run nahi."]),
    ].join("\n"));
  },
};

// Works without an approval, a config or a running runner.
export async function stopRuns(runs, actor, deps, waitMs) {
  const recover = deps && ((run) => recoverRun(run, deps));
  const out = [];
  for (const { _id } of runs) {
    const run = await stopRun(_id, { actor, recover, waitMs });
    out.push(run.live
      ? `⏳ Run ${_id}: rokne ka kaha gaya, abhi band nahi hua. ${run.attention || "run_status se dekho"}`
      : `⏹️ Run ${_id}: ${STATE[run.state]}${run.result?.files_total ? `. ${run.result.files_total} files badli hui worktree mein hain` : ""}`);
  }
  return out.join("\n");
}

export const stop = {
  name: "stop_run",
  config: {
    description: "Local runner ka run foran roko, ya us ki darkhwast/manzoori wapas lo. run_id na do to is project ke sab chalte runs. Hamesha ijazat hai.",
    inputSchema: { project_dir: projectDir, run_id: runId },
  },
  async handler({ project_dir, run_id }, meta, deps) {
    let runs;
    if (run_id) {
      await connectDb();
      const run = await findRun(run_id);
      Object.assign(meta, { project: run.project, task: run.task });
      runs = [run];
    } else {
      const { project } = await openProject(project_dir, meta);
      runs = await liveRuns({ project: project._id });
      if (!runs.length) return "Koi run nahi chal raha.";
    }
    return stopRuns(runs, "agent", deps || (await loadDeps().catch(() => null)));
  },
};
