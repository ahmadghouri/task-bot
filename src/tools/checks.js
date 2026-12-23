import { withLease } from "../db/lease.js";
import { BotError } from "../errors.js";
import { git } from "../exec.js";
import { Task } from "../models/index.js";
import { qualityConfig } from "../quality/config.js";
import { forAgent } from "../quality/report.js";
import { runChecks } from "../quality/run.js";
import { CONFIG_FILE, projectConfig } from "../repo.js";
import { findById } from "../repositories/tasks.js";
import { openTask, projectDir } from "./common.js";

export const name = "run_task_checks";
export const config = {
  description:
    "Current branch ke task ke liye project ke checks (lint, typecheck, test, build) chalao aur nateeja save karo. Task ka status nahi badalta, push ya PR nahi hota. finish_task se pehle ghaltiyan pakarne ke liye.",
  inputSchema: { project_dir: projectDir },
};

export async function handler({ project_dir }, meta) {
  const { repo, task } = await openTask(project_dir, meta);
  const quality = qualityConfig(projectConfig(repo));
  if (!Object.keys(quality.checks).length)
    throw new BotError("NO_CHECKS", `Project mein koi check set nahi. User ${CONFIG_FILE} mein "checks" set kare, ya setup_project chalao.`);

  return withLease(Task, task._id, "finish", {}, async () => {
    const now = await findById(task._id);
    if (!now.active || now.status === "planning") throw new BotError("TASK_NOT_OPEN", `Task TB-${now.number} '${now.status}' hai, checks nahi chal sakte.`);
    const status = await git(repo.root, "status", "--porcelain");
    if (!status.ok) throw new BotError("GIT_FAILED", "git status fail:\n" + status.out);

    const run = await runChecks(repo.root, now, quality, { dirty: Boolean(status.out) });
    const notes = [];
    if (status.out) notes.push("Note: uncommitted changes bhi is mein shamil thay. finish_task se pehle commit karo.");
    if (!quality.checks.test) notes.push(`Note: checks.test set nahi, is liye PR draft banega (${CONFIG_FILE} user badalta hai).`);
    return [
      run.blocking.length ? "❌ Checks FAIL: finish_task PR block karega" : run.verified || !run.ready ? "✅ Jo checks set hain wo pass" : "⚠️ Kuch checks FAIL, magar user ki ijazat hai",
      forAgent(run),
      ...notes,
    ].join("\n\n");
  });
}
