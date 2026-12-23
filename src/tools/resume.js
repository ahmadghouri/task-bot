import { z } from "zod";
import { BotError } from "../errors.js";
import { ghRetry, git } from "../exec.js";
import { findPr, issueBody } from "../github.js";
import { assertClean, baseBranch, currentBranch } from "../repo.js";
import { findByBranch, findById } from "../repositories/tasks.js";
import { openProject } from "../services/projects.js";
import { createTask, transition } from "../services/tasks.js";
import { syncMerged } from "../sync.js";
import { humanDuration } from "../util.js";
import { projectDir } from "./common.js";

export const name = "resume_task";
export const config = {
  description:
    "Agent restart/crash ke baad chalta task wapas uthao: current (ya di gayi) branch ka task, bachi hui checklist, PR status aur agla qadam batata hai. State record ghum ho to issue se rebuild kar leta hai.",
  inputSchema: {
    project_dir: projectDir,
    branch: z.string().optional().describe("Task wali branch (na do to current branch)"),
    reopen: z.boolean().default(false).describe("Cancelled task dobara kholo. Sirf jab user ne kaha ho"),
  },
};

async function switchTo(repo, branch) {
  await assertClean(repo, name);
  const exists = async (ref) => (await git(repo.root, "show-ref", "--verify", "--quiet", ref)).ok;
  let ok = !branch.startsWith("-") && (await exists(`refs/heads/${branch}`));
  if (!ok && !branch.startsWith("-")) {
    await git(repo.root, "fetch", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`);
    ok = await exists(`refs/remotes/origin/${branch}`);
  }
  if (!ok) throw new BotError("BRANCH_NOT_FOUND", `Branch '${branch}' nahi mili (local ya origin par).`);
  const r = await git(repo.root, "switch", branch);
  if (!r.ok) throw new BotError("CHECKOUT_FAILED", `Branch '${branch}' checkout nahi hui:\n${r.out}`);
}

async function rebuild({ repo, project }, branch) {
  const m = branch.match(/^(feat|fix|chore|docs|refactor)\/(\d+)-/);
  if (!m) throw new BotError("NO_TASK", `'${branch}' ka koi task record nahi. Naya kaam hai to start_task chalao.`);
  const r = await ghRetry(repo.root, "issue", "view", m[2], "--json", "number,title,url,state,createdAt");
  if (!r.ok) throw new BotError("ISSUE_FETCH_FAILED", "Issue nahi mila:\n" + r.out);
  const issue = JSON.parse(r.out);
  const pr = await findPr(repo.root, branch, "all");
  const fromPr = pr && { OPEN: pr.isDraft ? "in_progress" : "review", MERGED: "merged", CLOSED: "cancelled" }[pr.state];
  return createTask(project, {
    title: issue.title, kind: m[1], branch, base: await baseBranch(repo), worktree: repo.root,
    issue: issue.number, issue_url: issue.url, status: fromPr || (issue.state === "OPEN" ? "in_progress" : "cancelled"),
    started_at: new Date(issue.createdAt || Date.now()), ...(pr && { pr_url: pr.url, pr_draft: pr.isDraft }),
  }, { type: "imported", note: "Record GitHub se dobara banaya" });
}

const nextStep = (task, left) => ({
  completed: "Ye task mukammal ho chuka hai (PR merged). Naye kaam ke liye start_task.",
  merged: "PR merge ho chuka hai, lekin issue abhi khula hai. User se poocho.",
  cancelled: "Ye task band hai (issue ya PR bina merge close hua). User kahe to resume_task ko reopen: true ke saath chalao.",
  planning: "Task ka start adhoora reh gaya tha. start_task isi title ke saath dobara chalao, wahin se aage chalega.",
  blocked: "Task blocked hai. Rukawat khatam ho to update_task status: in_progress ke saath chalao.",
  testing: "finish_task abhi chal raha hai.",
  review: `PR review mein hai: ${task.pr_url}`,
}[task.status] || `Is branch par kaam jari rakho.${task.pr_url ? ` Draft PR: ${task.pr_url}` : ""}${left.length ? ` Bachi hui checklist:\n${left.join("\n")}` : ""}\nStep complete ho to update_task, sab mukammal ho to finish_task.`);

export async function handler({ project_dir, branch: wanted, reopen }, meta) {
  const ctx = await openProject(project_dir, meta);
  const { repo, project } = ctx;
  const head = await currentBranch(repo);
  const branch = wanted || head;
  const known = await findByBranch(project._id, branch);
  if (branch !== head) await switchTo(repo, branch);
  const { _id } = known || (await rebuild(ctx, branch));
  meta.task = _id;

  const notes = await syncMerged(ctx);
  let task = await findById(_id);
  if (reopen && task.status === "cancelled")
    task = await transition(task, "in_progress", { unset: { pr_url: 1, pr_draft: 1, tests_verified: 1 }, inc: { reopened: 1 }, note: "Dobara khola gaya" });

  const body = task.issue ? await issueBody(repo.root, task.issue) : { ok: true, out: "" };
  const left = body.ok ? [...body.out.matchAll(/^\s*[-*] \[ \]\s*(.+?)\s*$/gm)].map((m) => `  ☐ ${m[1]}`) : ["  (checklist parhi nahi ja saki)"];
  const changes = (await git(repo.root, "status", "--porcelain")).out;
  const since = task.started_at || task.created_at;

  return [
    "🔄 Task resume",
    `- Task: TB-${task.number} #${task.issue} "${task.title}" [${task.status}]${known ? "" : " (record GitHub se dobara banaya)"}`,
    `- Branch: ${branch}`,
    `- Shuru hua: ${since.toISOString()} (ab tak: ${humanDuration(Date.now() - since)})`,
    `- Uncommitted changes: ${changes ? "HAAN:\n" + changes : "nahi"}`,
    ...notes.map((n) => `- Note: ${n}`),
    `\n👉 ${nextStep(task, left)}`,
  ].join("\n");
}
