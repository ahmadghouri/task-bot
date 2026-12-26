// Reminds the user of tasks nobody has touched for a while: finished but without a PR, waiting for a merge, blocked.
import { connectDb, inTransaction } from "../db/connection.js";
import { webhookOf } from "../discord.js";
import { setting } from "../env.js";
import { prOfBranch } from "../github.js";
import { mergeBlocker } from "../domain/pull-request.js";
import { NotificationJob, Project, Task } from "../models/index.js";
import { redact } from "../redact.js";
import { hourIn, reportZone } from "../reports/period.js";
import { findById } from "../repositories/tasks.js";
import { humanDuration } from "../util.js";
import { refreshTask } from "./refresh.js";
import { whereOf } from "./where.js";

const HOUR = 60 * 60_000;
const AGAIN = 24 * HOUR;
const MAX = 3; // per quiet period
const LOOK_EVERY = 10 * 60_000; // it asks GitHub
const DAY = { from: 9, to: 21 };

const quietMs = () => {
  const text = setting("TASKBOT_REMIND_HOURS").trim();
  const hours = text === "" ? 12 : Number(text);
  return hours > 0 ? hours * HOUR : 0; // 0 switches it off
};

const isDaytime = (now) => {
  const hour = hourIn(reportZone(), now);
  return hour >= DAY.from && hour < DAY.to;
};

const sent = (task) => (task.reminder?.at > task.updated_at ? task.reminder.count : 0);
export function isDue(task, now, quiet) {
  const count = sent(task);
  return count < MAX && now - (count ? task.reminder.at : task.updated_at) >= (count ? AGAIN : quiet);
}

const MERGE_STEP = {
  agent_review: "Agent review ne changes maange hain. Agent se kahein: resume_task, phir join_team (role: coder).",
  failed: "CI fail hai. Agent se kahein: resume_task, phir ci_status dekh kar theek kare.",
  pending: "CI abhi pass nahi hua. Us ke baad merge karein.",
  none: "CI ka koi nateeja nahi aaya. Agent se kahein: ci_status.",
  unknown: "CI ka nateeja maloom nahi. PR par khud dekhein.",
};

export function nextStep(task, project) {
  const left = (task.checklist || []).filter((i) => !(task.checklist_done || []).includes(i)).length;
  if (task.status === "blocked") return "Kaam ruka hua hai. Rukawat door kar ke agent se kahein: resume_task.";
  if (task.status === "testing_failed") return "Tests fail hain. Agent se kahein: resume_task, phir tests theek kare.";
  if (task.status === "review" && task.review === "changes_requested") return "PR par changes maange gaye hain. Agent se kahein: resume_task.";
  if (task.status === "review") return MERGE_STEP[mergeBlocker(task, project)] || "PR tayyar hai. Dekh kar merge karein.";
  if (task.pr_url) return "PR abhi draft hai. Agent se kahein: resume_task, phir finish_task.";
  if (task.checklist?.length && !left) return "Kaam mukammal hai lekin PR nahi bana. Agent se kahein: finish_task chala kar PR bana do.";
  return `Kaam adhoora hai${left ? ` (${left} step baqi)` : ""}. Agent se kahein: resume_task.`;
}

// The reminder is no progress: updated_at stays, so the task still counts as quiet.
async function remind(task, now, project) {
  await inTransaction(async (session) => {
    const next = await Task.findOneAndUpdate(
      { _id: task._id, version: task.version }, { $inc: { version: 1 }, $set: { reminder: { at: now, count: sent(task) + 1 } } },
      { returnDocument: "after", session, timestamps: false }
    ).lean();
    if (!next) return; // it changed, or another process was faster
    await NotificationJob.create([{
      project: task.project, task: task._id, seq: next.version,
      payload: redact({
        mention: true,
        embed: {
          title: `⏰ Task #${task.issue} — ${humanDuration(now - task.updated_at)} se koi kaam nahi hua`,
          description: `${task.title}\n\n👉 ${nextStep(task, project)}`.slice(0, 2000),
          color: 0xf1c40f,
          ...(task.pr_url && { fields: [{ name: "Pull Request", value: task.pr_url, inline: false }] }),
        },
      }),
    }], { session });
  });
}

// Queues the reminders that are due; the worker sends them.
export async function queueReminders(now = new Date()) {
  const quiet = quietMs();
  if (!quiet || !isDaytime(now)) return;
  await connectDb();
  const tasks = await Task.find({ active: true, issue: { $type: "number" }, status: { $in: ["in_progress", "testing_failed", "blocked", "review"] }, updated_at: { $lte: new Date(now - quiet) } })
    .sort({ updated_at: 1 }).limit(50).lean();
  for (const old of tasks.filter((t) => isDue(t, now, quiet))) {
    try {
      const project = await Project.findById(old.project).select("name key ci_required").lean();
      if (!project || !webhookOf(project.name)) continue;
      // It may have been merged or closed on GitHub meanwhile; that is then announced instead.
      const where = whereOf(project, old);
      // A PR opened without the bot: its merge closes the issue, which alone would look like a cancelled task.
      const prUrl = old.pr_url || !old.branch ? undefined : await prOfBranch(old.branch, where);
      await refreshTask(old._id, { ...where, prUrl, checkIssue: true });
      const task = await findById(old._id);
      if (task.active && isDue(task, now, quiet)) await remind(task, now, project);
    } catch (e) {
      console.error(`[task-bot] reminder TB-${old.number}: ${redact(e.message)}`); // the next round tries again
    }
  }
}

let last = 0;
export async function remindWaiting() {
  if (Date.now() - last < LOOK_EVERY) return;
  last = Date.now();
  await queueReminders();
}
