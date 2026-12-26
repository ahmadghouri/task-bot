import fs from "node:fs";
import { z } from "zod";
import { ciLine } from "../ci/report.js";
import { KIND_NAMES } from "../domain/kinds.js";
import { waitsForCi } from "../domain/pull-request.js";
import { isOpen } from "../domain/ready.js";
import { BotError } from "../errors.js";
import { ghRetry, git } from "../exec.js";
import { findConflicts } from "../git/conflicts.js";
import { hasOwnWorktree, listWorktrees, samePath } from "../git/worktrees.js";
import { findPr, issueBody } from "../github.js";
import { takeOver } from "../memory/take-over.js";
import { assertClean, baseBranch, currentBranch } from "../repo.js";
import { findByBranch, findById } from "../repositories/tasks.js";
import { checkClaim, claimLimit, claimTask } from "../services/claims.js";
import { openProject } from "../services/projects.js";
import { linesForTask } from "../services/show-lessons.js";
import { createTask, record, transition } from "../services/tasks.js";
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
    checkout_here: z.boolean().default(false).describe("Task ka apna worktree folder ghayab ho to branch isi folder mein checkout karo"),
    takeover: z.boolean().default(false).describe("Task doosre agent ke paas ho (CLAIMED) to us se le lo. Sirf jab user ne saaf kaha ho (only when the user explicitly said so)"),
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

// Returns the folder that holds the branch. Switches the current one only when no other worktree has it.
async function locate(repo, branch, head, task, checkoutHere) {
  if (branch === head) return repo.root;
  const at = (await listWorktrees(repo.root)).find((w) => w.branch === branch);
  if (at && !at.missing) return at.path;
  const recorded = task && hasOwnWorktree(task) && !fs.existsSync(task.worktree) && task.worktree;
  const gone = at?.path || recorded;
  if (gone && !checkoutHere)
    throw new BotError("WORKTREE_MISSING", `Is task ka worktree folder ab nahi hai: ${gone}\nBranch '${branch}' ke commits mehfooz hain. Folder kahin aur move kiya ho to wahan "git worktree repair" chalao.\nWarna branch isi folder (${repo.root}) mein kholne ke liye resume_task ko checkout_here: true ke saath chalao.`);
  await assertClean(repo, name);
  if (at) {
    const r = await git(repo.root, "worktree", "remove", at.path); // the folder is gone, this drops the registration
    if (!r.ok) throw new BotError("CHECKOUT_FAILED", `Purane worktree ki registration nahi hati:\n${r.out}`);
  }
  await switchTo(repo, branch);
  return repo.root;
}

async function conflictNote(root, { base }) {
  const fetched = await git(root, "fetch", "origin", `+refs/heads/${base}:refs/remotes/origin/${base}`);
  if (!fetched.ok) return `Conflict check nahi hua, origin/${base} fetch nahi hui`;
  try {
    const files = await findConflicts(root, base);
    return files.length ? `⚠️ origin/${base} ke saath merge conflict hoga: ${files.join(", ")}. finish_task se pehle origin/${base} ko is branch mein merge kar ke hal karo.` : "";
  } catch (e) {
    if (e.code !== "CONFLICT_CHECK_FAILED") throw e;
    return e.message;
  }
}

async function rebuild({ repo, project }, branch, worktree) {
  const m = branch.match(new RegExp(`^(${KIND_NAMES.join("|")})/(\\d+)-`));
  if (!m) throw new BotError("NO_TASK", `'${branch}' ka koi task record nahi. Naya kaam hai to start_task chalao.`);
  const r = await ghRetry(repo.root, "issue", "view", m[2], "--json", "number,title,url,state,createdAt");
  if (!r.ok) throw new BotError("ISSUE_FETCH_FAILED", "Issue nahi mila:\n" + r.out);
  const issue = JSON.parse(r.out);
  const pr = await findPr(repo.root, branch, "all");
  const fromPr = pr && { OPEN: pr.isDraft ? "in_progress" : "review", MERGED: "merged", CLOSED: "cancelled" }[pr.state];
  return createTask(project, {
    title: issue.title, kind: m[1], branch, base: await baseBranch(repo), worktree,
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

export async function handler({ project_dir, branch: wanted, reopen, checkout_here, takeover }, meta) {
  const ctx = await openProject(project_dir, meta);
  const { repo, project } = ctx;
  const head = await currentBranch(repo);
  const branch = wanted || head;
  const known = await findByBranch(project._id, branch);
  const claim = { limit: claimLimit(repo), takeover, client: meta.client };
  // Asked before any folder changes branch; the claim itself is taken below.
  const previous = isOpen(known) && (await checkClaim(known, meta.session, claim));
  const place = await locate(repo, branch, head, known, checkout_here);
  const elsewhere = !samePath(place, repo.root);
  const { _id } = known || (await rebuild(ctx, branch, place));
  meta.task = _id;

  const notes = await syncMerged(ctx);
  let task = await findById(_id);
  if (reopen && task.status === "cancelled")
    task = await transition(task, "in_progress", {
      set: { reopened_at: new Date() },
      unset: { pr_url: 1, pr_draft: 1, pr_state: 1, review: 1, ci: 1, tests_verified: 1, tests_summary: 1 },
      inc: { reopened: 1 },
      note: "Dobara khola gaya",
    });
  if (isOpen(task)) {
    task = await claimTask(_id, meta.session, claim);
    if (previous) notes.push("task doosre agent se le liya (history mein likha hai). User se kaho ke purana agent is par kaam na kare: us ka session band kar de");
    if (!task.worktree || !samePath(task.worktree, place)) task = await record(task, { set: { worktree: place }, note: `Kaam ka folder: ${place}` });
    const warning = task.base && (await conflictNote(place, task));
    if (warning) notes.push(warning);
  }

  if (task.active && (task.ci?.state === "failed" || waitsForCi(task, project))) notes.push(`CI: ${ciLine(task, project)}`);

  const memory = task.active && task.status !== "planning" ? await takeOver(repo, task, meta) : [];

  const body = task.issue ? await issueBody(repo.root, task.issue) : { ok: true, out: "" };
  const left = body.ok ? [...body.out.matchAll(/^\s*[-*] \[ \]\s*(.+?)\s*$/gm)].map((m) => `  ☐ ${m[1]}`) : ["  (checklist parhi nahi ja saki)"];
  const changes = (await git(place, "status", "--porcelain")).out;
  const since = task.started_at || task.created_at;

  return [
    "🔄 Task resume",
    `- Task: TB-${task.number} #${task.issue} "${task.title}" [${task.status}]${known ? "" : " (record GitHub se dobara banaya)"}`,
    `- Branch: ${branch}`,
    ...(elsewhere ? [`- Worktree: ${place}\n  Branch wahan checkout hai, is folder mein kuch nahi badla. Kaam wahin karo aur har task-bot tool ko project_dir: "${place}" do.`] : []),
    `- Shuru hua: ${since.toISOString()} (ab tak: ${humanDuration(Date.now() - since)})`,
    `- Uncommitted changes: ${changes ? "HAAN:\n" + changes : "nahi"}`,
    ...notes.map((n) => `- Note: ${n}`),
    ...memory,
    ...(isOpen(task) ? await linesForTask(task, place) : []),
    `\n👉 ${nextStep(task, left)}`,
  ].join("\n");
}
