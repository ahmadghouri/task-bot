import { currentBranch, resolveRepo } from "../repo.js";
import { loadState } from "../state.js";
import { syncMerged } from "../sync.js";
import { humanDuration } from "../util.js";
import { projectDir } from "./common.js";

export const name = "task_status";
export const config = {
  description: "Is repo ke sab tasks ki list, durations, aur merged PRs ka Discord sync. Current branch ka task bhi dikhata hai.",
  inputSchema: { project_dir: projectDir },
};

export async function handler({ project_dir }) {
  const repo = await resolveRepo(project_dir);
  const notes = await syncMerged(repo);
  const current = await currentBranch(repo);
  const state = loadState(repo);
  const lines = Object.entries(state.tasks).map(([branch, t]) => {
    const time = t.duration || humanDuration(Date.now() - new Date(t.started).getTime());
    return `${branch === current ? "👉" : "  "} #${t.issue} [${t.status}${t.draft ? ", draft" : ""}] ${t.title} (${branch}) ⏱️ ${time}${t.pr_url ? " PR: " + t.pr_url : ""}`;
  });
  const out = [`Current branch: ${current}`, "", ...(lines.length ? lines : ["Koi task record nahi."])];
  if (notes.length) out.push("", `Sync: ${notes.join("; ")}`);
  if (state.discord_last_error) out.push("", `⚠️ Aakhri Discord error: ${state.discord_last_error.note} (${new Date(state.discord_last_error.ts).toLocaleString()})`);
  return out.join("\n");
}
