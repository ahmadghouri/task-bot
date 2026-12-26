import { z } from "zod";
import { ticket } from "../cards/task-card.js";
import { withLease } from "../db/lease.js";
import { KIND_NAMES, KINDS } from "../domain/kinds.js";
import { BotError } from "../errors.js";
import { git } from "../exec.js";
import { addWorktree, copyPrivateFiles, listWorktrees, samePath, worktreePath } from "../git/worktrees.js";
import { applyLabels, createIssue, editIssueBody, findOpenIssue, issueBody, mergeIssueBody } from "../github.js";
import { Project } from "../models/index.js";
import { redact } from "../redact.js";
import { assertClean, baseBranch } from "../repo.js";
import { findActiveByIssue, findActiveByTitle } from "../repositories/tasks.js";
import { checkRoom, claimLimit, claimTask, releaseTask } from "../services/claims.js";
import { deliver } from "../services/notifications.js";
import { adopt } from "../services/links.js";
import { rememberRequirements } from "../services/memory.js";
import { linesForTask } from "../services/show-lessons.js";
import { runOnce } from "../services/operations.js";
import { openProject } from "../services/projects.js";
import { createTask, record, transition } from "../services/tasks.js";
import { syncMerged } from "../sync.js";
import { slugify, titleKey } from "../util.js";
import { projectDir } from "./common.js";

export const name = "start_task";
export const config = {
  description:
    "Naya kaam shuru karo: GitHub issue + checklist banata hai, feature branch bana kar checkout karta hai, Discord par ticket post karta hai. Koi bhi code change se PEHLE ye chalao. Duplicate task/branch se khud bachata hai.",
  inputSchema: {
    project_dir: projectDir,
    title: z.string().trim().min(1).max(200).describe("Task ka chhota clear title, e.g. 'Make navbar responsive'"),
    description: z.string().describe("Task ki tafseel: kya karna hai, kyun, approach"),
    checklist: z.array(z.string()).describe("Kaam ke steps (3-7 items)"),
    kind: z.enum(KIND_NAMES).default("feat").describe("Branch prefix ke liye task ki qisam. hotfix = production ka fori masla"),
    priority: z.enum(["low", "medium", "high"]).optional().describe("Task ki priority (na do to medium, hotfix ke liye high)"),
    agent: z.string().default("Claude Code").describe("Kaam karne wala agent (Claude Code / Codex / Cursor)"),
    extra_labels: z.array(z.string()).optional().describe("Mazeed labels, e.g. ['backend', 'ui']"),
    worktree: z.boolean().default(false).describe("True = task apne alag folder (git worktree) mein, taake kai agents ek saath kaam kar sakein. Mojooda folder ki branch aur uncommitted changes nahi chherta"),
  },
};

export async function branchFor(root, issue) {
  const local = await git(root, "for-each-ref", "--format=%(refname:short)", `refs/heads/*/${issue}-*`);
  const remote = await git(root, "ls-remote", "--heads", "origin", `refs/heads/*/${issue}-*`);
  if (!local.ok || !remote.ok) throw new BotError("GIT_FAILED", "Branch check nahi ho saka:\n" + (local.ok ? remote.out : local.out));
  return local.out.split(/\s+/)[0] || remote.out.match(/refs\/heads\/(\S+)/)?.[1];
}

const isRunning = (t) => new BotError("DUPLICATE_TASK", `Ye task pehle se chal raha hai: TB-${t.number} "${t.title}" (issue #${t.issue}, branch \`${t.branch}\`, ${t.status}).\nresume_task chalao. Alag kaam hai to title badlo.`);

// Saves the plan first. If a later step fails, the same start_task call continues from here.
async function claim({ repo, project }, fields, links) {
  const { root } = repo;
  const earlier = await findActiveByTitle(project._id, titleKey(fields.title));
  if (earlier && !["planning", "backlog"].includes(earlier.status)) throw isRunning(earlier);

  // Everything that can fail is checked before the issue is created.
  const base = await baseBranch(repo);
  const fetched = await git(root, "fetch", "origin", `+refs/heads/${base}:refs/remotes/origin/${base}`);
  if (!fetched.ok) throw new BotError("BASE_FETCH_FAILED", `origin/${base} fetch nahi hui, is liye issue nahi banaya:\n${fetched.out}`);
  if (earlier) {
    // Written on the dashboard: this agent takes it over with what the user wrote there.
    const mine = earlier.status === "backlog" ? await record(earlier, { set: { agent: fields.agent, client: fields.client, worktree: root }, note: "Agent ne line se uthaya" }) : earlier;
    return { task: links ? await adopt(mine, links) : mine, base };
  }

  const found = await findOpenIssue(root, fields.title);
  if (found) {
    const other = await findActiveByIssue(project._id, found.number);
    if (other) throw isRunning(other);
    const branch = await branchFor(root, found.number);
    if (branch) throw new BotError("BRANCH_EXISTS", `Issue #${found.number} ki branch \`${branch}\` pehle se hai.\nresume_task ko branch: "${branch}" ke saath chalao.`);
  }
  return { task: await createTask(project, { ...fields, ...links, status: "planning", worktree: root }), base, found };
}

async function linkIssue(repo, task, base, found, separate) {
  const { root } = repo;
  if (task.issue && task.branch) return { task, reused: true };
  let reused = Boolean(found || task.issue);
  const issue = task.issue ? { number: task.issue, url: task.issue_url } : await runOnce({
    key: `issue_create:${task._id}`,
    type: "issue_create",
    task,
    find: async () => {
      const hit = found || (await findOpenIssue(root, task.title)); // may exist from a crashed attempt
      reused = Boolean(hit);
      return hit && { number: hit.number, url: hit.url };
    },
    create: () => createIssue(root, task.title, mergeIssueBody("", task)),
  });
  const branch = `${task.kind}/${issue.number}-${slugify(task.title)}`;
  const set = { issue: issue.number, issue_url: issue.url, branch, base, ...(separate && { worktree: worktreePath(repo, branch) }) };
  return { task: await record(task, { type: "linked", set, note: `Issue #${issue.number}, branch ${branch}` }), reused };
}

// Returns the folder that holds the task's branch.
async function checkout(repo, { issue, branch, base }, separate) {
  const { root } = repo;
  // A crashed attempt may have put the branch somewhere already; that place wins over the `worktree` input.
  const dir = worktreePath(repo, branch);
  const at = (await listWorktrees(root)).find((w) => w.branch === branch || samePath(w.path, dir));
  if (separate || (at && samePath(at.path, dir))) return at && !at.missing && !samePath(at.path, dir) ? at.path : addWorktree(root, { dir, branch, base });
  if (at && !at.missing && !samePath(at.path, root)) return at.path;

  const exists = (await git(root, "show-ref", "--verify", "--quiet", `refs/heads/${branch}`)).ok; // from a crashed attempt
  // --no-track: otherwise a plain "git push" could target the base branch
  const r = exists ? await git(root, "switch", branch) : await git(root, "checkout", "--no-track", "-b", branch, `origin/${base}`);
  if (!r.ok) throw new BotError("BRANCH_FAILED", `Branch nahi bani. Issue #${issue} maujood hai, start_task dobara chalane par wahi use hoga:\n${r.out}`);
  return root;
}

// A task from the dashboard has its ticket already.
const announce = (task) => (task.discord?.message_id ? { embed: { title: `🚀 Task #${task.issue} — Kaam shuru`, description: `${task.agent}, branch \`${task.branch}\``, color: 0xe67e22 } } : ticket(task));

// checkLinks: create_subtask uses it to check and return the parent and dependencies, inside the lease.
export async function handler(input, meta, checkLinks) {
  const ctx = await openProject(input.project_dir, meta);
  const { root } = ctx.repo;
  const { worktree: separate } = input;
  const limit = claimLimit(ctx.repo);
  const { title, description, checklist, kind, agent, extra_labels: labels = [], priority = kind === "hotfix" ? "high" : "medium" } = redact(input);
  if (!separate) await assertClean(ctx.repo, name);
  const notes = await syncMerged(ctx);
  let claimed;

  // One start at a time per project, so two agents cannot create the same issue.
  return withLease(Project, ctx.project._id, "start", { wait: 90_000 }, async () => {
    if (!separate) await assertClean(ctx.repo, name);
    // Before a task or issue is made. A subtask stays unclaimed, so it needs no room.
    if (!checkLinks) await checkRoom(ctx.project._id, meta.session, limit);
    const links = await checkLinks?.(ctx.project);
    const plan = await claim(ctx, { title, description, checklist, kind, priority, agent: agent || "AI agent", labels, client: meta.client }, links);
    meta.task = plan.task._id;
    // A new subtask stays free for whoever takes it with claim_task.
    if (plan.task.parent) notes.push(`ye subtask abhi kisi agent ke paas nahi. Khud kaam karna ho to pehle claim_task ko task: ${plan.task.number} do`);
    else claimed = await claimTask(plan.task._id, meta.session, { limit, client: meta.client });
    const { task, reused } = await linkIssue(ctx.repo, plan.task, plan.base, plan.found, separate);
    const place = await checkout(ctx.repo, task, separate);
    const elsewhere = !samePath(place, root);
    if (elsewhere) notes.push(...(await copyPrivateFiles(ctx.repo.mainRoot, place)));
    else if (separate) notes.push("task ki branch pehle se isi folder mein thi, is liye alag worktree nahi bana");

    await rememberRequirements(root, task, meta, { reused });

    const applied = await applyLabels(root, task.issue, [KINDS[task.kind].label, `${task.priority} priority`, ...task.labels]);
    const old = await issueBody(root, task.issue);
    const edited = old.ok && (await editIssueBody(root, task.issue, mergeIssueBody(old.out, task)));
    if (!edited?.ok) notes.push("issue mein branch ka naam nahi likha ja saka");

    await transition(task, "in_progress", { set: { started_at: new Date(), worktree: place }, notify: announce(task) });
    const discord = await deliver(task._id, { force: true, wait: 10_000 });

    return [
      "✅ Task shuru ho gaya",
      `- Task: TB-${task.number}`,
      `- Issue: #${task.issue} ${task.issue_url}${reused ? " (pehle se maujood tha, wahi use kiya)" : ""}`,
      `- Labels: ${applied.join(", ") || "koi nahi"}`,
      `- Branch: ${task.branch} (${elsewhere ? "alag worktree mein" : "checkout ho chuki hai"})`,
      ...(elsewhere ? [`- Worktree: ${place}`] : []),
      `- Base: ${task.base}`,
      `- Discord: ${discord}`,
      ...notes.map((n) => `- Note: ${n}`),
      ...(elsewhere ? [`\n👉 Saara kaam is folder mein karo: ${place}\nHar task-bot tool ko project_dir: "${place}" do. Pehle wale folder ki branch aur files nahi chheri gayin.\nDependencies wahan install NAHI hain: pehle install karo (e.g. npm install).`] : []),
      ...(await linesForTask(task)),
      "\nAb is branch par kaam karo. Bare steps ke baad update_task, aur mukammal hone par finish_task chalao.",
    ].join("\n");
  }).catch(async (e) => {
    if (claimed) await releaseTask(claimed._id, meta.session).catch(() => {}); // nothing to work on yet
    throw e;
  });
}
