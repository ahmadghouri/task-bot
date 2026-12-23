import { z } from "zod";
import { withLease } from "../db/lease.js";
import { BotError } from "../errors.js";
import { git } from "../exec.js";
import { applyLabels, createIssue, editIssueBody, findOpenIssue, issueBody, mergeIssueBody } from "../github.js";
import { Project } from "../models/index.js";
import { redact } from "../redact.js";
import { assertClean, baseBranch } from "../repo.js";
import { findActiveByIssue, findActiveByTitle } from "../repositories/tasks.js";
import { deliver } from "../services/notifications.js";
import { runOnce } from "../services/operations.js";
import { openProject } from "../services/projects.js";
import { createTask, record, transition } from "../services/tasks.js";
import { syncMerged } from "../sync.js";
import { slugify, titleKey } from "../util.js";
import { projectDir } from "./common.js";

const KIND_LABEL = { feat: "enhancement", fix: "bug", docs: "documentation", chore: "chore", refactor: "refactor" };
const KIND_DISPLAY = { feat: "Feature", fix: "Bug fix", docs: "Docs", chore: "Chore", refactor: "Refactor" };

export const name = "start_task";
export const config = {
  description:
    "Naya kaam shuru karo: GitHub issue + checklist banata hai, feature branch bana kar checkout karta hai, Discord par ticket post karta hai. Koi bhi code change se PEHLE ye chalao. Duplicate task/branch se khud bachata hai.",
  inputSchema: {
    project_dir: projectDir,
    title: z.string().trim().min(1).max(200).describe("Task ka chhota clear title, e.g. 'Make navbar responsive'"),
    description: z.string().describe("Task ki tafseel: kya karna hai, kyun, approach"),
    checklist: z.array(z.string()).describe("Kaam ke steps (3-7 items)"),
    kind: z.enum(["feat", "fix", "chore", "docs", "refactor"]).default("feat").describe("Branch prefix ke liye task ki qisam"),
    priority: z.enum(["low", "medium", "high"]).default("medium").describe("Task ki priority"),
    agent: z.string().default("Claude Code").describe("Kaam karne wala agent (Claude Code / Codex / Cursor)"),
    extra_labels: z.array(z.string()).optional().describe("Mazeed labels, e.g. ['backend', 'ui']"),
  },
};

async function branchFor(root, issue) {
  const local = await git(root, "for-each-ref", "--format=%(refname:short)", `refs/heads/*/${issue}-*`);
  const remote = await git(root, "ls-remote", "--heads", "origin", `refs/heads/*/${issue}-*`);
  if (!local.ok || !remote.ok) throw new BotError("GIT_FAILED", "Branch check nahi ho saka:\n" + (local.ok ? remote.out : local.out));
  return local.out.split(/\s+/)[0] || remote.out.match(/refs\/heads\/(\S+)/)?.[1];
}

const isRunning = (t) => new BotError("DUPLICATE_TASK", `Ye task pehle se chal raha hai: TB-${t.number} "${t.title}" (issue #${t.issue}, branch \`${t.branch}\`, ${t.status}).\nresume_task chalao. Alag kaam hai to title badlo.`);

// Saves the plan first. If a later step fails, the same start_task call continues from here.
async function claim({ repo, project }, fields) {
  const { root } = repo;
  const earlier = await findActiveByTitle(project._id, titleKey(fields.title));
  if (earlier && earlier.status !== "planning") throw isRunning(earlier);

  // Everything that can fail is checked before the issue is created.
  const base = await baseBranch(repo);
  const fetched = await git(root, "fetch", "origin", `+refs/heads/${base}:refs/remotes/origin/${base}`);
  if (!fetched.ok) throw new BotError("BASE_FETCH_FAILED", `origin/${base} fetch nahi hui, is liye issue nahi banaya:\n${fetched.out}`);
  if (earlier) return { task: earlier, base };

  const found = await findOpenIssue(root, fields.title);
  if (found) {
    const other = await findActiveByIssue(project._id, found.number);
    if (other) throw isRunning(other);
    const branch = await branchFor(root, found.number);
    if (branch) throw new BotError("BRANCH_EXISTS", `Issue #${found.number} ki branch \`${branch}\` pehle se hai.\nresume_task ko branch: "${branch}" ke saath chalao.`);
  }
  return { task: await createTask(project, { ...fields, status: "planning", worktree: root }), base, found };
}

async function linkIssue(root, task, base, found) {
  if (task.issue) return { task, reused: true };
  let reused = Boolean(found);
  const issue = await runOnce({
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
  const set = { issue: issue.number, issue_url: issue.url, branch, base };
  return { task: await record(task, { type: "linked", set, note: `Issue #${issue.number}, branch ${branch}` }), reused };
}

async function checkout(root, { issue, branch, base }) {
  const exists = (await git(root, "show-ref", "--verify", "--quiet", `refs/heads/${branch}`)).ok; // from a crashed attempt
  // --no-track: otherwise a plain "git push" could target the base branch
  const r = exists ? await git(root, "switch", branch) : await git(root, "checkout", "--no-track", "-b", branch, `origin/${base}`);
  if (!r.ok) throw new BotError("BRANCH_FAILED", `Branch nahi bani. Issue #${issue} maujood hai, start_task dobara chalane par wahi use hoga:\n${r.out}`);
}

const startedCard = (task, projectName) => ({
  content: "New development task",
  threadName: `#${task.issue} ${task.title}`,
  embed: {
    title: `#${task.issue} ${task.title}`,
    description: task.description.slice(0, 350),
    color: 0xe67e22,
    fields: [
      { name: "Project", value: projectName, inline: true },
      { name: "Agent", value: task.agent, inline: true },
      { name: "Priority", value: task.priority[0].toUpperCase() + task.priority.slice(1), inline: true },
      { name: "Type", value: KIND_DISPLAY[task.kind], inline: true },
      { name: "Branch", value: "`" + task.branch + "`", inline: false },
      { name: "Status", value: "🟠 In Progress", inline: true },
      { name: "Started", value: new Date().toLocaleString(), inline: true },
      { name: "Issue", value: task.issue_url, inline: false },
    ],
  },
});

export async function handler(input, meta) {
  const ctx = await openProject(input.project_dir, meta);
  const { root } = ctx.repo;
  const { title, description, checklist, kind, priority, agent, extra_labels: labels = [] } = redact(input);
  await assertClean(ctx.repo, name);
  const notes = await syncMerged(ctx);

  // One start at a time per project, so two agents cannot create the same issue.
  return withLease(Project, ctx.project._id, "start", { wait: 90_000 }, async () => {
    await assertClean(ctx.repo, name);
    const plan = await claim(ctx, { title, description, checklist, kind, priority, agent: agent || "AI agent", labels });
    meta.task = plan.task._id;
    const { task, reused } = await linkIssue(root, plan.task, plan.base, plan.found);
    await checkout(root, task);

    const applied = await applyLabels(root, task.issue, [KIND_LABEL[task.kind], `${task.priority} priority`, ...task.labels]);
    const old = await issueBody(root, task.issue);
    const edited = old.ok && (await editIssueBody(root, task.issue, mergeIssueBody(old.out, task)));
    if (!edited?.ok) notes.push("issue mein branch ka naam nahi likha ja saka");

    await transition(task, "in_progress", { set: { started_at: new Date() }, notify: startedCard(task, ctx.project.name) });
    const discord = await deliver(task._id, { force: true, wait: 10_000 });

    return [
      "✅ Task shuru ho gaya",
      `- Task: TB-${task.number}`,
      `- Issue: #${task.issue} ${task.issue_url}${reused ? " (pehle se maujood tha, wahi use kiya)" : ""}`,
      `- Labels: ${applied.join(", ") || "koi nahi"}`,
      `- Branch: ${task.branch} (checkout ho chuki hai)`,
      `- Base: ${task.base}`,
      `- Discord: ${discord}`,
      ...notes.map((n) => `- Note: ${n}`),
      "\nAb is branch par kaam karo. Bare steps ke baad update_task, aur mukammal hone par finish_task chalao.",
    ].join("\n");
  });
}
