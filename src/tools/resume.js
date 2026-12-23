import { z } from "zod";
import { BotError } from "../errors.js";
import { ghRetry, git } from "../exec.js";
import { findPr, issueBody } from "../github.js";
import { assertClean, baseBranch, currentBranch, resolveRepo } from "../repo.js";
import { loadState, updateState } from "../state.js";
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

async function rebuild(repo, branch) {
  const m = branch.match(/^(feat|fix|chore|docs|refactor)\/(\d+)-/);
  if (!m) throw new BotError("NO_TASK", `'${branch}' ka koi task record nahi. Naya kaam hai to start_task chalao.`);
  const r = await ghRetry(repo.root, "issue", "view", m[2], "--json", "number,title,url,state,createdAt");
  if (!r.ok) throw new BotError("ISSUE_FETCH_FAILED", "Issue nahi mila:\n" + r.out);
  const issue = JSON.parse(r.out);
  const pr = await findPr(repo.root, branch, "all");
  const status = pr ? { OPEN: "review", MERGED: "done", CLOSED: "closed" }[pr.state] : issue.state === "OPEN" ? "in_progress" : "closed";
  const task = {
    issue: issue.number, issue_url: issue.url, title: issue.title, kind: m[1], base: await baseBranch(repo),
    status, started: issue.createdAt || new Date().toISOString(), rebuilt: true, ...(pr && { pr_url: pr.url }),
  };
  await updateState(repo, (s) => { s.tasks[branch] ||= task; });
}

export async function handler({ project_dir, branch: wanted }) {
  const repo = await resolveRepo(project_dir);
  const head = await currentBranch(repo);
  const branch = wanted || head;
  const known = loadState(repo).tasks[branch];
  if (branch !== head) await switchTo(repo, branch);
  if (!known) await rebuild(repo, branch);

  const notes = await syncMerged(repo);
  const task = loadState(repo).tasks[branch];
  const body = await issueBody(repo.root, task.issue);
  const left = body.ok ? [...body.out.matchAll(/^\s*[-*] \[ \]\s*(.+?)\s*$/gm)].map((m) => `  ☐ ${m[1]}`) : ["  (checklist parhi nahi ja saki)"];
  const changes = (await git(repo.root, "status", "--porcelain")).out;

  const next = {
    done: "Ye task mukammal ho chuka hai (PR merged). Naye kaam ke liye start_task.",
    closed: "Ye task band hai (issue ya PR bina merge close hua). Aage kya karna hai, user se poocho.",
    review: `PR ${task.draft ? "draft hai" : "review mein hai"}: ${task.pr_url}`,
  }[task.status] || `Is branch par kaam jari rakho.${left.length ? ` Bachi hui checklist:\n${left.join("\n")}` : ""}\nStep complete ho to update_task, sab mukammal ho to finish_task.`;

  return [
    "🔄 Task resume",
    `- Task: #${task.issue} "${task.title}" [${task.status}]${known ? "" : " (record GitHub se dobara banaya)"}`,
    `- Branch: ${branch}`,
    `- Shuru hua: ${task.started} (ab tak: ${humanDuration(Date.now() - new Date(task.started).getTime())})`,
    `- Uncommitted changes: ${changes ? "HAAN:\n" + changes : "nahi"}`,
    ...notes.map((n) => `- Note: ${n}`),
    `\n👉 ${next}`,
  ].join("\n");
}
