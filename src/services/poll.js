// Notices merges, closed issues and pull requests opened by hand within minutes, without webhooks or a tunnel.
import { connectDb } from "../db/connection.js";
import { setting } from "../env.js";
import { prOfBranch } from "../github.js";
import { Project, Task } from "../models/index.js";
import { redact } from "../redact.js";
import { refreshTask } from "./refresh.js";
import { whereOf } from "./where.js";

const DAY = 24 * 60 * 60_000;
const IGNORED = ["STALE_TASK", "GITHUB_BEHIND"]; // the next round looks again

const everyMs = () => {
  const text = setting("TASKBOT_POLL_SECONDS").trim();
  const seconds = text === "" ? 120 : Number(text);
  return seconds > 0 ? Math.max(seconds, 30) * 1000 : 0; // 0 switches it off
};

const toLookAt = (project, now) => Task.find({
  project, issue: { $type: "number" },
  $or: [
    { status: { $in: ["backlog", "in_progress", "testing_failed", "blocked", "review"] } },
    { status: "merged", updated_at: { $gte: new Date(now - 7 * DAY) } }, // its issue is still open
  ],
}).sort({ updated_at: -1 }).limit(50).lean();

let lastError = "";
export async function pollGitHub(now = new Date()) {
  const every = everyMs();
  if (!every) return;
  await connectDb();
  const due = { $or: [{ polled_at: { $exists: false } }, { polled_at: { $lte: new Date(now - every) } }] };
  for (const { _id } of await Project.find(due).select("_id").lean()) {
    // Several windows can be open: whoever sets the time first does this round.
    const project = await Project.findOneAndUpdate({ _id, ...due }, { $set: { polled_at: now } }, { timestamps: false }).lean();
    if (!project) continue;
    for (const task of await toLookAt(_id, now)) {
      if (task.leases?.finish?.until > now) continue; // finish_task is at work on the same pull request
      try {
        const where = whereOf(project, task);
        const prUrl = task.pr_url || !task.branch ? undefined : await prOfBranch(task.branch, where);
        await refreshTask(task._id, { ...where, prUrl, checkIssue: !task.pr_url });
        lastError = "";
      } catch (e) {
        if (IGNORED.includes(e.code)) continue;
        if (e.message !== lastError) console.error(`[task-bot] GitHub check: ${redact(e.message)}`);
        lastError = e.message;
        break; // no network or no access: the other tasks of this project would fail too
      }
    }
  }
}
