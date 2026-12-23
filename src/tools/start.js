import path from "node:path";
import { z } from "zod";
import { enqueue, flush } from "../discord.js";
import { BotError } from "../errors.js";
import { ghRetry, git } from "../exec.js";
import { applyLabels, createIssue, editIssueBody, findOpenIssue, issueBody, mergeIssueBody } from "../github.js";
import { redact } from "../redact.js";
import { assertClean, baseBranch, resolveRepo } from "../repo.js";
import { loadState, updateState, withLock } from "../state.js";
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

const ACTIVE = new Set(["in_progress", "review"]);

function assertNotRunning(repo, matches) {
  const dup = Object.entries(loadState(repo).tasks).find(([, t]) => ACTIVE.has(t.status) && matches(t));
  if (dup)
    throw new BotError("DUPLICATE_TASK", `Ye task pehle se chal raha hai: #${dup[1].issue} "${dup[1].title}" (branch \`${dup[0]}\`, ${dup[1].status}).\nresume_task chalao. Alag kaam hai to title badlo.`);
}

async function assertNoBranchFor(root, issue) {
  const local = await git(root, "for-each-ref", "--format=%(refname:short)", `refs/heads/*/${issue}-*`);
  const remote = await git(root, "ls-remote", "--heads", "origin", `refs/heads/*/${issue}-*`);
  if (!local.ok || !remote.ok) throw new BotError("GIT_FAILED", "Branch check nahi ho saka:\n" + (local.ok ? remote.out : local.out));
  const found = local.out.split(/\s+/)[0] || remote.out.match(/refs\/heads\/(\S+)/)?.[1];
  if (found) throw new BotError("BRANCH_EXISTS", `Issue #${issue} ki branch \`${found}\` pehle se hai.\nresume_task ko branch: "${found}" ke saath chalao.`);
}

export async function handler(input) {
  const repo = await resolveRepo(input.project_dir);
  const { root } = repo;
  const { kind, priority } = input;
  const { title, description, checklist, agent, extra_labels = [] } = redact({ ...input, project_dir: undefined });
  await assertClean(repo, name);
  const notes = await syncMerged(repo);

  // One start at a time per repo, so two agents cannot create the same issue.
  return withLock(repo, "start", 120_000, async () => {
    await assertClean(repo, name);
    assertNotRunning(repo, (t) => titleKey(t.title) === titleKey(title));

    // Everything that can fail is checked before the issue is created.
    const base = await baseBranch(repo);
    const fetched = await git(root, "fetch", "origin", `+refs/heads/${base}:refs/remotes/origin/${base}`);
    if (!fetched.ok) throw new BotError("BASE_FETCH_FAILED", `origin/${base} fetch nahi hui, is liye issue nahi banaya:\n${fetched.out}`);

    let issue = await findOpenIssue(root, title);
    const reused = Boolean(issue);
    if (reused) {
      assertNotRunning(repo, (t) => t.issue === issue.number);
      await assertNoBranchFor(root, issue.number);
    } else issue = await createIssue(root, title, mergeIssueBody("", { description, checklist }));

    const branch = `${kind}/${issue.number}-${slugify(title)}`;
    // --no-track: otherwise a plain "git push" could target the base branch
    const co = await git(root, "checkout", "--no-track", "-b", branch, `origin/${base}`);
    if (!co.ok) throw new BotError("BRANCH_FAILED", `Branch nahi bani. Issue #${issue.number} maujood hai, start_task dobara chalane par wahi use hoga:\n${co.out}`);

    const labels = await applyLabels(root, issue.number, [KIND_LABEL[kind], `${priority} priority`, ...extra_labels]);
    const old = await issueBody(root, issue.number);
    const edited = old.ok && (await editIssueBody(root, issue.number, mergeIssueBody(old.out, { description, checklist, branch, agent })));
    if (!edited?.ok) notes.push("issue mein branch ka naam nahi likha ja saka");

    const project = (await ghRetry(root, "repo", "view", "--json", "name", "-q", ".name")).out || path.basename(root);
    const started = new Date().toISOString();
    await updateState(repo, (s) => {
      s.tasks[branch] = { issue: issue.number, issue_url: issue.url, title, base, agent, priority, kind, status: "in_progress", started };
      enqueue(s, branch, {
        content: "New development task",
        threadName: `#${issue.number} ${title}`,
        embed: {
          title: `#${issue.number} ${title}`,
          description: description.slice(0, 350),
          color: 0xe67e22,
          fields: [
            { name: "Project", value: project, inline: true },
            { name: "Agent", value: agent || "-", inline: true },
            { name: "Priority", value: priority[0].toUpperCase() + priority.slice(1), inline: true },
            { name: "Type", value: KIND_DISPLAY[kind], inline: true },
            { name: "Branch", value: "`" + branch + "`", inline: false },
            { name: "Status", value: "🟠 In Progress", inline: true },
            { name: "Started", value: new Date(started).toLocaleString(), inline: true },
            { name: "Issue", value: issue.url, inline: false },
          ],
        },
      });
    });
    const discord = await flush(repo);

    return [
      "✅ Task shuru ho gaya",
      `- Issue: #${issue.number} ${issue.url}${reused ? " (same title ka open issue mila, wahi use kiya)" : ""}`,
      `- Labels: ${labels.join(", ") || "koi nahi"}`,
      `- Branch: ${branch} (checkout ho chuki hai)`,
      `- Base: ${base}`,
      `- Discord: ${discord}`,
      ...notes.map((n) => `- Note: ${n}`),
      "\nAb is branch par kaam karo. Bare steps ke baad update_task, aur mukammal hone par finish_task chalao.",
    ].join("\n");
  });
}
