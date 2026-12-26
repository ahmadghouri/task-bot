import { z } from "zod";
import { ciRequired } from "../ci/config.js";
import { withLease } from "../db/lease.js";
import { BotError } from "../errors.js";
import { gh, git, run, withBodyFile } from "../exec.js";
import { findConflicts } from "../git/conflicts.js";
import { findPr } from "../github.js";
import { Task } from "../models/index.js";
import { qualityConfig } from "../quality/config.js";
import { changesSection, failedNames, forAgent, forCard, forFailureCard, forHistory, forPr } from "../quality/report.js";
import { runChecks } from "../quality/run.js";
import { redact } from "../redact.js";
import { assertClean, CONFIG_FILE, projectConfig } from "../repo.js";
import { findById } from "../repositories/tasks.js";
import { forPullRequest, MAX_SHOTS, readShots } from "../screenshots.js";
import { learnFromTask } from "../services/learn.js";
import { claimTask, releaseTask } from "../services/claims.js";
import { deliver } from "../services/notifications.js";
import { handInTests, REVIEW_MISSING, reviewFor, reviewRequired } from "../services/team.js";
import { runOnce } from "../services/operations.js";
import { advance, transition } from "../services/tasks.js";
import { humanDuration } from "../util.js";
import { openTask, projectDir } from "./common.js";

export const name = "finish_task";
export const config = {
  description:
    "Task mukammal: project ke checks (lint, typecheck, test, build) chala kar verify karta hai (fail hon to PR block), branch push karta hai, PR banata hai (issue auto-link 'Closes #N'), Discord par message. Project mein test check set na ho to PR sirf DRAFT banta hai. Chalane se pehle sab changes COMMIT ho chuke hon.",
  inputSchema: {
    project_dir: projectDir,
    summary: z.string().describe("PR description: kya kiya, kaise test kiya, reviewer kya dekhe"),
    test_command: z.string().optional()
      .describe(`Sirf tab chalta hai jab ${CONFIG_FILE} mein test check na ho. Ye gate pass nahi karta: PR draft hi rehta hai.`),
    draft: z.boolean().default(false).describe("True ho to draft PR banega"),
    screenshots: z.array(z.object({
      file: z.string().min(1).describe("PNG, JPG ya WebP ka path (project ya temp folder mein)"),
      caption: z.string().trim().min(1).max(120).describe("e.g. 'Pehle: cart page' / 'Baad mein: cart page'"),
    })).max(MAX_SHOTS).default([]).describe("UI badli ho to pehle aur baad ki tasveerein. Sirf farzi/demo data wali: asli customer ka naam, number ya raqam nazar na aaye"),
  },
};

async function blockPr(task, checked) {
  const names = failedNames(checked.blocking);
  // The output is not stored or sent: it can hold secrets that no filter recognises.
  await transition(task, "testing_failed", {
    set: { tests_summary: redact(forCard(checked)), tests_verified: false },
    note: forHistory(checked),
    notify: {
      mention: true,
      embed: {
        title: `❌ Task #${task.issue} — ${names} FAIL`,
        description: `PR block kar diya gaya.\n${forFailureCard(checked)}`,
        color: 0xe74c3c,
      },
    },
  });
  await deliver(task._id, { force: true, wait: 10_000 });
  throw new BotError("TESTS_FAILED", `${names} FAIL, PR block. Fix karo, phir finish_task dobara chalao.\n\n${forAgent(checked)}`);
}

async function push(root, branch) {
  // long timeout: the project's own pre-push hook may run its tests
  const attempt = () => run("git", ["-C", root, "push", "-u", "origin", `refs/heads/${branch}:refs/heads/${branch}`], { timeout: 10 * 60_000 });
  const first = await attempt();
  if (first.ok) return;
  const again = await attempt();
  if (!again.ok) throw new BotError("PUSH_FAILED", "Push fail (2 attempts):\n" + again.out);
}

async function createPr(root, task, { body, draft }) {
  const args = ["pr", "create", "--head", task.branch, "--base", task.base, "--title", task.title];
  if (draft) args.push("--draft");
  const r = await withBodyFile(body, (f) => gh(root, ...args, "--body-file", f));
  if (!r.ok) throw new BotError("PR_CREATE_FAILED", `PR nahi bana (branch push ho chuki hai, finish_task dobara chala sakte ho):\n${r.out}${draft ? `\n\nAgar ye repo draft PR support nahi karti to user ${CONFIG_FILE} mein checks.test set kare.` : ""}`);
  return { url: r.out.split(/\s+/).pop() };
}

async function publishPr(root, task, { body, draft, note }) {
  const existing = await findPr(root, task.branch);
  if (!existing) {
    const find = async () => {
      const pr = await findPr(root, task.branch);
      return pr && { url: pr.url };
    };
    return (await runOnce({ key: `pr_create:${task._id}:${task.reopened}`, type: "pr_create", task, find, create: () => createPr(root, task, { body, draft }) })).url;
  }
  if (existing.isDraft !== draft) {
    const r = await gh(root, "pr", "ready", existing.url, ...(draft ? ["--undo"] : []));
    if (!r.ok) throw new BotError("PR_UPDATE_FAILED", `PR ka draft status nahi badla: ${existing.url}\n${r.out}`);
  }
  await withBodyFile(`**Update**\n\n${note}`, (f) => gh(root, "pr", "comment", existing.url, "--body-file", f));
  return existing.url;
}

export async function handler({ project_dir, test_command, draft, screenshots, ...input }, meta) {
  const { repo, task } = await openTask(project_dir, meta);
  return withLease(Task, task._id, "finish", {}, async () =>
    finish(repo, await findById(task._id), { summary: redact(input.summary), draft, agentCommand: test_command, screenshots, meta }));
}

async function finish(repo, task, { summary, draft, agentCommand, screenshots, meta }) {
  const { root } = repo;
  if (!task.active || task.status === "planning") throw new BotError("TASK_NOT_OPEN", `Task TB-${task.number} '${task.status}' hai, finish nahi ho sakta.`);
  if (task.status === "blocked") throw new BotError("TASK_BLOCKED", "Task blocked hai. Rukawat khatam ho to pehle update_task status: in_progress ke saath chalao.");
  const settings = projectConfig(repo);
  const needsReview = await reviewRequired(task, settings);
  // Work that is already done is not stopped by the agent limit.
  await claimTask(task._id, meta.session, { limit: Infinity, client: meta.client });
  await assertClean(repo, name);
  const shots = readShots(screenshots, root);

  await git(root, "fetch", "origin", `+refs/heads/${task.base}:refs/remotes/origin/${task.base}`);
  const ahead = await git(root, "rev-list", "--count", `origin/${task.base}..HEAD`);
  if (ahead.ok && ahead.out === "0") throw new BotError("NO_COMMITS", "Is branch par koi naya commit nahi, PR ke liye kuch nahi hai.");
  // Before the checks: they would have to run again after the conflict is resolved.
  const conflicts = await findConflicts(root, task.base);
  if (conflicts.length)
    throw new BotError("MERGE_CONFLICT", `origin/${task.base} ke saath conflict hai, PR nahi banaya:\n${conflicts.map((f) => `- ${f}`).join("\n")}\n\nIs branch mein "git merge origin/${task.base}" chalao, conflicts hal karke commit karo, phir finish_task dobara.`);

  const quality = qualityConfig(settings);
  const requireCi = ciRequired(settings);
  let current = Object.keys(quality.checks).length || agentCommand ? await transition(task, "testing") : task;
  try {
    const checked = await runChecks(root, current, quality, { agentCommand });
    if (checked.blocking.length) await blockPr(current, checked);
    const tests = forPr(checked);
    const allowedFailures = forHistory(checked); // the blocking ones never get here
    await push(root, task.branch);

    const review = await reviewFor(root, task, needsReview);
    const asDraft = draft || !checked.ready || !review.ready;
    const duration = humanDuration(Date.now() - task.started_at);
    const pictures = await forPullRequest(root, task, shots, { allowPublic: settings.public_screenshots === true });
    const extra = pictures.markdown ? `\n\n${pictures.markdown}` : "";
    const url = await publishPr(root, task, {
      draft: asDraft,
      note: `${summary}\n\n${tests}${review.pr}${extra}`,
      body: `Closes #${task.issue}\n\n## Summary\n${summary}\n\n## Tests\n${tests}${review.pr}${extra}\n\n${await changesSection(root, task.base)}⏱️ Duration: ${duration}`,
    });

    const head = (await git(root, "rev-parse", "HEAD")).out;
    const { ci } = await findById(task._id); // a webhook may already have stored the result for the new commit
    const waitCi = !asDraft && requireCi !== undefined && !(ci?.sha === head && ci.state === "passed"); // refresh.js tells the user when it passed
    // A draft is not ready for review, so the task stays in progress.
    current = await advance(current, asDraft ? "in_progress" : "review", {
      set: { pr_url: url, pr_draft: asDraft, pr_state: "OPEN", tests_verified: checked.verified, tests_summary: redact(forCard(checked)), finished_at: new Date(), ...review.set },
      ...(ci && ci.sha !== head && { unset: { ci: 1 } }),
      note: `PR ${url}${asDraft ? " (draft)" : ""}${allowedFailures && `. ${allowedFailures}`}`,
      notify: {
        mention: !asDraft && !waitCi,
        ...(shots.length && { files: shots.map(({ path, name }) => ({ path, name })) }),
        embed: {
          title: asDraft ? `📝 Task #${task.issue} — Draft PR` : waitCi ? `⏳ Task #${task.issue} — PR bana, CI ka intezar` : `✅ Task #${task.issue} — Review ready`,
          description: summary.slice(0, 800),
          color: asDraft ? 0x95a5a6 : 0x2ecc71,
          fields: [
            { name: "Pull Request", value: url, inline: false },
            { name: "Tests", value: forCard(checked), inline: false },
            { name: "Status", value: asDraft ? "📝 Draft" : "🟣 Review", inline: true },
            { name: "Duration", value: duration, inline: true },
          ],
          footer: { text: `Merge hote hi issue #${task.issue} auto-close ho jayega` },
        },
      },
    });
    const teamNotes = await handInTests(root, task, url, { draft: asDraft });
    if (!asDraft) await releaseTask(task._id, meta.session).catch(() => {}); // in review: another agent may handle the comments
    const discord = await deliver(task._id, { force: true, wait: 10_000 });
    // The pull request is there; a problem with lessons is only worth a line in the log.
    const learned = await learnFromTask(root, task).catch((e) => { console.error(`[task-bot] lessons: ${redact(e.message)}`); return []; });

    return [
      asDraft ? "📝 DRAFT PR ban gaya (review ready nahi)" : waitCi ? "⏳ PR ban gaya, magar CI pass hone tak merge ke liye tayyar NAHI" : "✅ Task review ke liye ready",
      `- PR: ${url}`,
      `- Duration: ${duration}`,
      `- Discord: ${discord}`,
      ...(learned.length ? [`- Sabaq: ${learned.map((n) => `L${n}`).join(", ")} (agle tasks ko dikhenge)`] : []),
      ...(pictures.note ? [`- Note: ${pictures.note}`] : []),
      ...teamNotes.map((n) => `- Team: ${n}`),
      `\nChecks:\n${tests}`,
      ...(review.ready ? [] : [REVIEW_MISSING]),
      waitCi ? "\nKuch minute baad ci_status chalao. FAIL ho to theek karo, commit karo, phir finish_task dobara. CI pass hone par user ko khud khabar jati hai." : checked.ready ? review.ready && "\nAb user PR review kar ke merge karega." : `\nUser ${CONFIG_FILE} mein checks.test set kare, phir finish_task dobara chalao: tests pass hue to PR ready ho jayega.`,
    ].filter((l) => l !== false).join("\n");
  } catch (e) {
    if (current.status === "testing" && e.code !== "TESTS_FAILED") await transition(current, "in_progress", { note: `finish_task ruk gaya: ${e.message}` }).catch(() => {});
    throw e;
  }
}
