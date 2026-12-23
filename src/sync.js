import { findToSync } from "./repositories/tasks.js";
import { deliver } from "./services/notifications.js";
import { refreshTask } from "./services/refresh.js";

const HANDLED = ["STALE_TASK", "GITHUB_UNAVAILABLE"]; // someone else did it, or the next call tries again

// Runs whenever a tool is used, so merges are noticed without webhooks too.
export async function syncMerged({ repo, project }) {
  const notes = [];
  for (const task of await findToSync(project._id)) {
    try {
      const r = await refreshTask(task._id, { cwd: repo.root });
      if (r.cancelled) notes.push(`#${task.issue} ka PR bina merge band hua`);
      if (!r.merged) continue;
      await deliver(task._id, { force: true, wait: 5000 });
      notes.push(`#${task.issue} merged${r.issueOpen ? " (issue abhi khula hai)" : ""}`);
    } catch (e) {
      if (!HANDLED.includes(e.code)) throw e;
    }
  }
  return notes;
}
