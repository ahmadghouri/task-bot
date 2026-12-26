import fs from "node:fs";
import { z } from "zod";
import { withLease } from "../db/lease.js";
import { BotError } from "../errors.js";
import { ghRetry, git } from "../exec.js";
import { findLinks, inspectFiles, removeWorktree } from "../git/remove-worktree.js";
import { hasOwnWorktree, isInside, listWorktrees, samePath } from "../git/worktrees.js";
import { Task } from "../models/index.js";
import { findByBranch, findById } from "../repositories/tasks.js";
import { openProject } from "../services/projects.js";
import { livePreview } from "../services/previews.js";
import { record } from "../services/tasks.js";
import { syncMerged } from "../sync.js";
import { projectDir } from "./common.js";

export const name = "cleanup_task";
export const config = {
  description:
    "Mukammal (merged) task ka worktree folder aur local branch hatao; cancelled task ka sirf worktree. Pehle confirm ke baghair chalao: sirf dikhata hai ke kya hatega aur kya rukawat hai. Remote branch kabhi nahi hatati.",
  inputSchema: {
    project_dir: projectDir,
    branch: z.string().trim().min(1).describe("Task wali branch, e.g. 'feat/12-add-login'"),
    confirm: z.boolean().default(false).describe("True = waqai hatao. Sirf jab user ne saaf kaha ho (only when the user explicitly said so)"),
  },
};

async function pullRequest(root, task) {
  const r = await ghRetry(root, "pr", "view", task.pr_url || task.branch, "--json", "state,headRefOid");
  try {
    if (r.ok) return JSON.parse(r.out);
  } catch {}
  return { error: r.out };
}

async function planWorktree({ repo }, task, trees, blockers) {
  if (!hasOwnWorktree(task)) return null;
  const dir = task.worktree;
  const entry = trees.find((w) => samePath(w.path, dir));
  const onDisk = fs.existsSync(dir);
  const plan = { dir, onDisk, registered: Boolean(entry), ignored: [], links: [] };
  if (samePath(dir, repo.mainRoot) || entry === trees[0]) {
    blockers.push("ye main working tree hai, isay hataya nahi ja sakta");
    return plan;
  }
  if (onDisk && [repo.root, process.cwd()].some((d) => isInside(d, dir)))
    blockers.push(`tool isi worktree ke andar se chal raha hai. project_dir: "${repo.mainRoot}" ke saath, bahar se chalao`);
  if (entry?.locked !== undefined) blockers.push(`worktree locked hai${entry.locked ? ` (${entry.locked})` : ""}`);
  if (!entry && onDisk) {
    const other = await git(dir, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir");
    const [top, common] = other.out.split(/\r?\n/);
    if (other.ok && samePath(top, dir) && !samePath(common, repo.commonDir)) blockers.push(`ye worktree doosri clone (${common}) ka hai, wahan se chalao`);
  }
  if (!entry || !onDisk) return plan;

  if (entry.branch !== task.branch) blockers.push(`worktree mein task ki branch nahi hai (${entry.branch || "detached HEAD, shayad rebase chal raha hai"})`);
  const { dirty, ignored, hidden } = await inspectFiles(dir);
  if (dirty.length) blockers.push(`uncommitted ya untracked files hain:\n${short(dirty)}`);
  if (hidden.length) blockers.push(`in files ki tabdeeli git ko nazar nahi aati (skip-worktree / assume-unchanged):\n${short(hidden)}`);
  plan.ignored = ignored;
  plan.links = (await findLinks(dir)).filter((l) => !isInside(l, dir)); // links that lead out of the folder
  return plan;
}

async function planBranch({ repo }, task, trees, blockers) {
  const ref = await git(repo.root, "rev-parse", "--verify", "--quiet", `refs/heads/${task.branch}`);
  if (!ref.ok) return null;
  const elsewhere = trees.find((w) => w.branch === task.branch && !(hasOwnWorktree(task) && samePath(w.path, task.worktree)));
  if (elsewhere) blockers.push(`branch ${elsewhere.path} mein checkout hai. Pehle wahan doosri branch par jao (git switch ${task.base || "main"})`);
  return { name: task.branch, sha: ref.out };
}

const isIn = async (root, sha, head) => sha === head || (/^[0-9a-f]{40,64}$/.test(head) && (await git(root, "merge-base", "--is-ancestor", sha, head)).ok);

// Everything that would be removed, and every reason not to. Changes nothing.
async function makePlan(ctx, task) {
  const blockers = [];
  if (task.active) return { blockers: [`TB-${task.number} abhi chal raha hai (${task.status}). Sirf merged ya cancelled task saaf hota hai`] };
  if (await livePreview(task._id)) blockers.push("is folder mein preview abhi chal raha hai. Task khatam hone par wo khud band hota hai, thori dair baad dobara chalao (dashboard khula ho)");
  const trees = await listWorktrees(ctx.repo.root);
  const worktree = await planWorktree(ctx, task, trees, blockers);
  if (task.status === "cancelled") return { blockers, worktree, keepBranch: true };

  const branch = await planBranch(ctx, task, trees, blockers);
  if (branch || worktree) {
    // A squash merge leaves the branch "unmerged" for git, so GitHub decides.
    const pr = await pullRequest(ctx.repo.root, task);
    if (pr.error !== undefined) blockers.push(`PR check nahi ho saka: ${pr.error}`);
    else if (pr.state !== "MERGED") blockers.push(`PR merged nahi hai (${pr.state})`);
    // The branch of a tester ends inside the coder's PR, so it is enough that the PR contains it.
    else if (branch && !(await isIn(ctx.repo.root, branch.sha, pr.headRefOid))) blockers.push(`local branch (${branch.sha.slice(0, 8)}) aur merge hue PR (${String(pr.headRefOid).slice(0, 8)}) ke commits alag hain, shayad kuch commits push nahi hue`);
  }
  return { blockers, worktree, branch };
}

const short = (items, max = 30) => items.slice(0, max).map((i) => `    ${i}`).join("\n") + (items.length > max ? `\n    ... aur ${items.length - max}` : "");

function describe({ worktree, branch, keepBranch }) {
  const out = [];
  if (worktree?.onDisk && worktree.registered) out.push(`- Worktree folder: ${worktree.dir}`);
  else if (worktree?.onDisk) out.push(`- Pehle se adhoora hata hua folder: ${worktree.dir} (sirf khali folders hatenge)`);
  else if (worktree?.registered) out.push(`- Worktree ki git registration: ${worktree.dir} (folder pehle se nahi hai. Kahin move kiya ho to pehle "git worktree repair" chalao)`);
  if (worktree?.ignored.length) out.push(`- ⚠️ Is folder ki ignored files bhi chali jayengi, ye git mein nahi hain:\n${short(worktree.ignored)}`);
  if (worktree?.links.length) out.push(`- Bahar jane wale links (sirf link hatega, asal folder nahi):\n${short(worktree.links)}`);
  if (branch) out.push(`- Local branch: ${branch.name} (${branch.sha.slice(0, 8)})`);
  if (keepBranch && worktree) out.push("- Branch nahi hategi (task cancelled hai, us ka kaam kahin aur merge nahi hua)");
  return out;
}

async function deleteBranch(root, { name: branch, sha }) {
  // With the old value given, git refuses if a commit was added in the meantime.
  const r = await git(root, "update-ref", "-d", `refs/heads/${branch}`, sha);
  if (!r.ok) throw new BotError("BRANCH_DELETE_FAILED", `Branch '${branch}' nahi hati. cleanup_task dobara chala sakte ho:\n${r.out}`);
  await git(root, "config", "--local", "--remove-section", `branch.${branch}`); // fails when there is none
}

async function clean(ctx, task) {
  const plan = await makePlan(ctx, task);
  if (plan.blockers.length) throw new BotError("CLEANUP_BLOCKED", `Kuch nahi hataya. Rukawat:\n${plan.blockers.map((b) => `- ${b}`).join("\n")}`);
  const root = ctx.repo.mainRoot;
  const { worktree, branch } = plan;
  if (worktree?.onDisk || worktree?.registered) await removeWorktree(root, worktree.dir);
  if (branch) await deleteBranch(root, branch);
  if (!worktree && !branch) return `✅ TB-${task.number} pehle se saaf hai, hatane ko kuch nahi.`;

  const done = [worktree && `worktree ${worktree.dir}`, branch && `local branch ${branch.name} (${branch.sha})`].filter(Boolean);
  await record(task, { type: "cleanup", ...(worktree && { unset: { worktree: 1 } }), note: `Hataya: ${done.join(", ")}` });
  return [
    `🧹 TB-${task.number} saaf ho gaya`,
    ...done.map((d) => `- Hataya: ${d}`),
    ...(branch ? [`- Wapas chahiye ho to: git branch ${branch.name} ${branch.sha}`] : []),
    "- Remote branch nahi chheri",
  ].join("\n");
}

export async function handler({ project_dir, branch, confirm }, meta) {
  const ctx = await openProject(project_dir, meta);
  await syncMerged(ctx);
  const found = await findByBranch(ctx.project._id, branch);
  if (!found) throw new BotError("NO_TASK", `Branch '${branch}' ka koi task record nahi. task_status mein sahi naam dekho.`);
  meta.task = found._id;
  if (confirm) return withLease(Task, found._id, "finish", {}, async () => clean(ctx, await findById(found._id)));

  const plan = await makePlan(ctx, found);
  const items = describe(plan);
  return [
    `🔎 Preview: TB-${found.number} "${found.title}" [${found.status}]. Abhi kuch nahi hataya.`,
    ...(items.length ? ["\nYe hatega:", ...items] : plan.blockers.length ? [] : ["\nHatane ko kuch nahi."]),
    ...(plan.blockers.length ? ["\n⛔ Rukawat (confirm karne par bhi nahi hatega):", ...plan.blockers.map((b) => `- ${b}`)] : []),
    ...(items.length && !plan.blockers.length ? ["\nUser se poocho. Wo haan kahe to cleanup_task confirm: true ke saath chalao."] : []),
  ].join("\n");
}
