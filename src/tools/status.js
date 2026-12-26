import { z } from "zod";
import { CI, REVIEW } from "../cards/task-card.js";
import { waitsForCi } from "../domain/pull-request.js";
import { hasOwnWorktree } from "../git/worktrees.js";
import { currentBranch } from "../repo.js";
import { countPending, lastFailed } from "../repositories/notifications.js";
import { listTasks } from "../repositories/tasks.js";
import { openProject } from "../services/projects.js";
import { syncMerged } from "../sync.js";
import { humanDuration } from "../util.js";
import { projectDir } from "./common.js";

export const name = "task_status";
export const config = {
  description: "Is project ke tasks ki list (chalte hue pehle), durations, aur merged PRs ka Discord sync. Current branch ka task bhi dikhata hai.",
  inputSchema: { project_dir: projectDir, page: z.number().int().min(1).default(1).describe("20 tasks fi page") },
};

const waiting = (t, project) => (waitsForCi(t, project) ? " ⏳ CI pass hone tak merge nahi" : "");
const github = (t) => (t.active ? `${REVIEW[t.review] ? ` Review: ${REVIEW[t.review]}` : ""}${t.ci ? ` CI: ${CI[t.ci.state]}` : ""}` : "");

function line(t, current, project) {
  const from = t.started_at || t.created_at;
  const time = humanDuration((t.finished_at || Date.now()) - from);
  return `${t.branch === current ? "👉" : "  "} TB-${t.number} #${t.issue ?? "-"} [${t.status}${t.pr_draft && t.active ? ", draft" : ""}] ${t.title} (${t.branch ?? "branch nahi bani"}) ⏱️ ${time}${t.pr_url ? " PR: " + t.pr_url : ""}${github(t)}${waiting(t, project)}${hasOwnWorktree(t) ? `\n     📁 ${t.worktree}` : ""}`;
}

export async function handler({ project_dir, page }, meta) {
  const ctx = await openProject(project_dir, meta);
  const project = ctx.project._id;
  const notes = await syncMerged(ctx);
  const current = await currentBranch(ctx.repo);
  const [{ tasks, total, pages }, queued, failed] = await Promise.all([listTasks(project, page), countPending({ project }), lastFailed(project)]);
  const out = [`Current branch: ${current}`, "", ...(tasks.length ? tasks.map((t) => line(t, current, ctx.project)) : ["Koi task record nahi."])];
  if (pages > 1) out.push("", `Page ${page}/${pages}, kul ${total} tasks`);
  if (notes.length) out.push("", `Sync: ${notes.join("; ")}`);
  if (queued) out.push("", `⏳ ${queued} Discord message queue mein`);
  if (failed) out.push("", `⚠️ Aakhri Discord error: ${failed.last_error} (${failed.updated_at.toLocaleString()})`);
  return out.join("\n");
}
