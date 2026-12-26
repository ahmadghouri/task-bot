// Brings a task in line with its PR and issue on GitHub. Tool calls and webhooks both use it.
// It always asks for the current state, so a late, repeated or reordered event cannot bring an old one back.
import { failedNotice, passedNotice } from "../ci/notices.js";
import { ciOf, reviewOf, sameCi } from "../domain/pull-request.js";
import { BotError } from "../errors.js";
import { viewIssue, viewPr } from "../github.js";
import { Project } from "../models/index.js";
import { findById } from "../repositories/tasks.js";
import { humanDuration } from "../util.js";
import { record, transition } from "./tasks.js";

const TRIES = 5;

// where: { cwd } or { repo }, see github.js. Also from a webhook: prUrl, checkIssue, reopened, pr_at / issue_at (the answer must not be older).
// -> { merged, cancelled, issueOpen, error }
export async function refreshTask(id, where) {
  for (let i = 1; ; i++) {
    try {
      return await refresh(await findById(id), where);
    } catch (e) {
      if (e.code !== "STALE_TASK" || i === TRIES) throw e; // the task changed while GitHub was asked: ask again
    }
  }
}

// GitHub can answer from a copy that has not seen the event yet.
function fresh(answer, at) {
  if (at && new Date(answer.updatedAt) < at) throw new BotError("GITHUB_BEHIND", "GitHub ne abhi purani halat batayi");
  return answer;
}

// A PR of this branch from before the task was reopened.
const isOld = (pr, task) => pr?.state === "CLOSED" || (pr?.state === "MERGED" && task.reopened_at && new Date(pr.mergedAt) < task.reopened_at);

async function refresh(task, where) {
  if (task.status === "planning") return {};
  // The issue is read first: a merge closes it, and then the PR read after it is already merged.
  const issue = where.checkIssue ? fresh(await viewIssue(task.issue, where), where.issue_at) : null;
  const isMerged = ["merged", "completed"].includes(task.status);
  const url = task.pr_url || where.prUrl;
  let pr = url && !isMerged ? fresh(await viewPr(url, where), where.pr_at) : null;
  if (!task.pr_url && isOld(pr, task)) pr = null;

  if (task.status === "cancelled") return whileCancelled(task, issue, pr, url, where);
  if (isMerged) return afterMerge(task, issue, where);
  return whileActive(task, issue, pr, url, where);
}

function prChanges(task, pr, url, required) {
  const set = {};
  if (!task.pr_url) set.pr_url = url;
  if (pr.state !== (task.pr_state || "OPEN")) set.pr_state = pr.state;
  if (!task.pr_url || Boolean(pr.isDraft) !== Boolean(task.pr_draft)) set.pr_draft = Boolean(pr.isDraft);
  const review = reviewOf(pr);
  if (review !== (task.review || "none")) set.review = review;
  const ci = ciOf(pr, task.ci, required);
  if (!sameCi(ci, task.ci)) set.ci = ci;
  // Someone pushed after the agent review of the PR's head (services/team.js).
  if (task.team?.pushed && pr.headRefOid) {
    const stale = pr.headRefOid !== task.team.commit;
    if (stale !== Boolean(task.team.stale)) set.team = { ...task.team, stale };
  }
  return set;
}

const mergedCard = (task) => ({
  embed: {
    title: `🎉 Task #${task.issue} — Merged`,
    description: "PR merge ho gaya.",
    color: 0x9b59b6,
    fields: [
      { name: "Status", value: "✅ Merged", inline: true },
      { name: "Duration", value: humanDuration((task.finished_at || new Date()) - task.started_at), inline: true },
    ],
  },
});
const notice = (task, icon, title, description) => ({ embed: { title: `${icon} Task #${task.issue} — ${title}`, description, color: 0xf1c40f } });

async function whileActive(task, issue, pr, url, where) {
  const required = pr ? (await Project.findById(task.project).select("ci_required").lean())?.ci_required : undefined;
  const set = pr ? prChanges(task, pr, url, required) : {};
  if (pr?.state === "MERGED") {
    const merged = await transition(task, "merged", { exact: true, set: { ...set, merged_at: pr.mergedAt ? new Date(pr.mergedAt) : new Date() }, note: set.pr_url && `PR ${url}`, notify: mergedCard(task) });
    // The merge is saved and announced; a failure from here on must not hide that.
    try {
      return { merged: true, ...(await afterMerge(merged, null, where)) };
    } catch (error) {
      return { merged: true, issueOpen: true, error };
    }
  }
  if (pr?.state === "CLOSED") {
    await transition(task, "cancelled", { exact: true, set, note: "PR bina merge band hua" });
    return { cancelled: true };
  }

  let to = task.status;
  let note, notify;
  if (required && set.ci && (set.ci.state !== task.ci?.state || set.ci.sha !== task.ci?.sha)) {
    if (set.ci.state === "failed") notify = failedNotice(task, set.ci);
    if (set.ci.state === "passed" && !pr.isDraft && reviewOf(pr) !== "changes_requested") notify = passedNotice(task, set.ci, url);
  }
  if (set.pr_draft === true && to === "review") to = "in_progress";
  if (set.pr_draft === false && to === "in_progress") to = "review";
  if (set.pr_url) note = `PR ${url}${pr.isDraft ? " (draft)" : ""}`; // opened by hand; reports recognise this wording
  else if (set.pr_draft !== undefined) note = set.pr_draft ? "PR draft ho gaya" : "PR review ke liye ready";

  if (issue && issue.state !== (task.issue_state || "OPEN")) {
    set.issue_state = issue.state;
    const old = task.reopened_at && issue.closedAt && new Date(issue.closedAt) < task.reopened_at; // resume_task reopened the task after that
    if (issue.state === "CLOSED" && !old) {
      const working = task.pr_url || pr || task.status === "testing"; // finish_task may be creating the PR right now
      note = (note ? note + ". " : "") + (working ? "Issue band hua, PR abhi baqi hai" : "Issue band hua");
      notify = working
        ? notice(task, "⚠️", "Issue band ho gaya", "PR abhi merge nahi hua, is liye task chalta rahega. Kaam nahi chahiye to PR band karein.")
        : notice(task, "⚫", "Cancelled", task.branch ? `Issue GitHub par band kar diya gaya. Kaam jari rakhna ho to agent se kahein: resume_task, branch \`${task.branch}\`, reopen: true.` : "Issue GitHub par band kar diya gaya. Kaam shuru nahi hua tha.");
      if (!working) to = "cancelled";
    }
  }
  if (!Object.keys(set).length) return {};
  await (to === task.status ? record(task, { exact: true, type: "github", set, note, notify }) : transition(task, to, { exact: true, set, note, notify }));
  return { cancelled: to === "cancelled" };
}

// "Closes #N" does not work when the base is not the default branch, so check instead of assuming.
async function afterMerge(task, known, where) {
  const issue = known || (await viewIssue(task.issue, where));
  if (task.status === "merged" && issue.state === "CLOSED") {
    await transition(task, "completed", { exact: true, set: { completed_at: new Date(), issue_state: "CLOSED" } });
    return {};
  }
  if (task.status === "completed" && issue.state !== (task.issue_state || "CLOSED")) {
    const reopened = issue.state === "OPEN";
    await record(task, {
      exact: true, type: "github", set: { issue_state: issue.state }, note: reopened ? "Issue dobara khula" : "Issue band hua",
      notify: reopened ? notice(task, "🔁", "Issue dobara khul gaya", "Ye task mukammal hai aur mukammal hi rahega. Mazeed kaam ke liye naya task banayein.") : undefined,
    });
  }
  return { issueOpen: issue.state === "OPEN" };
}

// Reopening on GitHub never restarts the work by itself: another agent or branch may have taken over since.
async function whileCancelled(task, issue, pr, url, { reopened }) {
  const set = {};
  if (pr && pr.state !== (task.pr_state || "CLOSED")) Object.assign(set, { pr_state: pr.state, pr_url: url });
  if (issue && issue.state !== task.issue_state) set.issue_state = issue.state;
  if (!Object.keys(set).length) return {};

  const what = set.pr_state === "OPEN" ? "PR" : set.issue_state === "OPEN" && (task.issue_state || reopened) ? "Issue" : "";
  const how = `Task cancelled hai aur khud shuru nahi hota. Kaam jari rakhna ho to agent se kahein: resume_task, branch \`${task.branch}\`, reopen: true.`;
  let notify;
  if (what) notify = notice(task, "🔁", `${what} dobara khul gaya`, how);
  if (set.pr_state === "MERGED") notify = notice(task, "⚠️", "PR merge ho gaya", "Ye task pehle cancel ho chuka tha, is liye record mein cancelled hi rahega.");
  await record(task, { exact: true, type: "github", set, note: what ? `${what} dobara khula` : `GitHub: ${Object.entries(set).filter(([k]) => k !== "pr_url").map((e) => e.join(" ")).join(", ")}`, notify });
  return {};
}
