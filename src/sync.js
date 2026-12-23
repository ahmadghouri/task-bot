import { ghRetry } from "./exec.js";
import { findToSync } from "./repositories/tasks.js";
import { deliver } from "./services/notifications.js";
import { transition } from "./services/tasks.js";
import { humanDuration } from "./util.js";

const viewState = async (root, kind, ref) => {
  const r = await ghRetry(root, kind, "view", String(ref), "--json", "state", "-q", ".state");
  return r.ok ? r.out : null;
};

// Runs whenever a tool is used; GitHub webhooks are Phase 4.
export async function syncMerged({ repo, project }) {
  const notes = [];
  for (const task of await findToSync(project._id)) {
    try {
      const note = await syncOne(repo.root, task);
      if (note) notes.push(note);
    } catch (e) {
      if (e.code !== "STALE_TASK") throw e; // another agent already handled it
    }
  }
  return notes;
}

async function syncOne(root, task) {
  let current = task;
  let note = "";
  if (task.status !== "merged") {
    const pr = await viewState(root, "pr", task.pr_url);
    if (pr === "CLOSED") {
      await transition(task, "cancelled", { note: "PR bina merge band hua" });
      return `#${task.issue} ka PR bina merge band hua`;
    }
    if (pr !== "MERGED") return "";
    const duration = humanDuration((task.finished_at || new Date()) - task.started_at);
    current = await transition(task, "merged", {
      set: { merged_at: new Date() },
      notify: {
        embed: {
          title: `🎉 Task #${task.issue} — Merged`,
          description: "PR merge ho gaya.",
          color: 0x9b59b6,
          fields: [
            { name: "Status", value: "✅ Merged", inline: true },
            { name: "Duration", value: duration, inline: true },
          ],
        },
      },
    });
    await deliver(task._id, { force: true, wait: 5000 });
    note = `#${task.issue} merged`;
  }
  // "Closes #N" does not work when the base is not the default branch, so check instead of assuming.
  if ((await viewState(root, "issue", task.issue)) === "CLOSED") await transition(current, "completed", { set: { completed_at: new Date() } });
  else if (note) note += " (issue abhi khula hai)";
  return note;
}
