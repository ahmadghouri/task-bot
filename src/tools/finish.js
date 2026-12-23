import { z } from "zod";
import { withLease } from "../db/lease.js";
import { BotError } from "../errors.js";
import { gh, git, run, runShell, withBodyFile } from "../exec.js";
import { findPr } from "../github.js";
import { Task, TestRun } from "../models/index.js";
import { redact } from "../redact.js";
import { assertClean, CONFIG_FILE, currentBranch, projectConfig } from "../repo.js";
import { findByBranch, findById } from "../repositories/tasks.js";
import { deliver } from "../services/notifications.js";
import { runOnce } from "../services/operations.js";
import { openProject } from "../services/projects.js";
import { advance, transition } from "../services/tasks.js";
import { humanDuration } from "../util.js";
import { projectDir } from "./common.js";

export const name = "finish_task";
export const config = {
  description:
    "Task mukammal: project ke tests chala kar verify karta hai (fail hon to PR block), branch push karta hai, PR banata hai (issue auto-link 'Closes #N'), Discord par message. Project mein test_command set na ho to PR sirf DRAFT banta hai. Chalane se pehle sab changes COMMIT ho chuke hon.",
  inputSchema: {
    project_dir: projectDir,
    summary: z.string().describe("PR description: kya kiya, kaise test kiya, reviewer kya dekhe"),
    test_command: z.string().optional()
      .describe(`Sirf tab chalta hai jab ${CONFIG_FILE} mein test_command na ho. Ye gate pass nahi karta: PR draft hi rehta hai.`),
    draft: z.boolean().default(false).describe("True ho to draft PR banega"),
  },
};

const head = async (root) => (await git(root, "rev-parse", "HEAD")).out;

// verified = the project's own configured command passed. Nothing an agent passes in can set it.
async function runTests(root, task, { command, configured }) {
  const commit = await head(root);
  const t = await runShell(command, root);
  const shown = redact(command);
  const time = `${Math.round(t.ms / 1000)}s`;
  await TestRun.create({
    project: task.project, task: task._id, command: shown, source: configured ? "project" : "agent", commit,
    passed: t.ok, exit_code: t.code ?? undefined, timed_out: t.timedOut, duration_ms: t.ms,
  });
  if (!t.ok) {
    const why = t.timedOut ? "timeout" : `exit code ${t.code}`;
    // The output is not stored or sent: it can hold secrets that no filter recognises.
    await transition(task, "testing_failed", {
      note: `${shown}: ${why}, ${time}`,
      notify: {
        embed: {
          title: `❌ Task #${task.issue} — Tests FAIL`,
          description: `PR block kar diya gaya.\n\`${shown.slice(0, 300)}\` → ${why}, ${time}`,
          color: 0xe74c3c,
        },
      },
    });
    await deliver(task._id, { force: true, wait: 10_000 });
    throw new BotError("TESTS_FAILED", `Tests FAIL, PR block. Fix karo, phir finish_task dobara chalao.\n\nCommand: ${shown}\nResult: ${why}, ${time}\n\n${redact(t.out).slice(-2000)}`);
  }
  if ((await head(root)) !== commit) throw new BotError("HEAD_MOVED", "Tests ke dauran naya commit hua. finish_task dobara chalao.");
  if (configured) return { verified: true, label: "✅ Passed", note: `✅ passed: \`${shown}\` (exit 0, ${time})` };
  return { verified: false, label: "⚠️ Agent command only", note: `⚠️ Agent ki di hui command pass hui: \`${shown}\` (exit 0, ${time}). Project ka test_command set nahi, is liye verified nahi.` };
}

const NOT_RUN = { verified: false, label: "⚠️ NOT RUN", note: `⚠️ **NOT RUN**: project mein test_command set nahi (${CONFIG_FILE})` };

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
  if (!r.ok) throw new BotError("PR_CREATE_FAILED", `PR nahi bana (branch push ho chuki hai, finish_task dobara chala sakte ho):\n${r.out}${draft ? `\n\nAgar ye repo draft PR support nahi karti to user ${CONFIG_FILE} mein test_command set kare.` : ""}`);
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

export async function handler({ project_dir, test_command, draft, ...input }, meta) {
  const { repo, project } = await openProject(project_dir, meta);
  const branch = await currentBranch(repo);
  const task = await findByBranch(project._id, branch);
  if (!task) throw new BotError("NO_TASK", `Branch '${branch}' ka koi task nahi. start_task chalao (ya resume_task).`);
  meta.task = task._id;
  return withLease(Task, task._id, "finish", {}, async () =>
    finish(repo, await findById(task._id), { summary: redact(input.summary), draft, agentCommand: test_command }));
}

async function finish(repo, task, { summary, draft, agentCommand }) {
  const { root } = repo;
  if (!task.active || task.status === "planning") throw new BotError("TASK_NOT_OPEN", `Task TB-${task.number} '${task.status}' hai, finish nahi ho sakta.`);
  if (task.status === "blocked") throw new BotError("TASK_BLOCKED", "Task blocked hai. Rukawat khatam ho to pehle update_task status: in_progress ke saath chalao.");
  await assertClean(repo, name);

  await git(root, "fetch", "origin", `+refs/heads/${task.base}:refs/remotes/origin/${task.base}`);
  const ahead = await git(root, "rev-list", "--count", `origin/${task.base}..HEAD`);
  if (ahead.ok && ahead.out === "0") throw new BotError("NO_COMMITS", "Is branch par koi naya commit nahi, PR ke liye kuch nahi hai.");

  const configured = projectConfig(repo).test_command;
  const command = configured || agentCommand;
  let current = command ? await transition(task, "testing") : task;
  try {
    const tests = command ? await runTests(root, current, { command, configured }) : NOT_RUN;
    await push(root, task.branch);

    const asDraft = draft || !tests.verified;
    const duration = humanDuration(Date.now() - task.started_at);
    const url = await publishPr(root, task, {
      draft: asDraft,
      note: `${summary}\n\n${tests.note}`,
      body: `Closes #${task.issue}\n\n## Summary\n${summary}\n\n## Tests\n${tests.note}\n\n⏱️ Duration: ${duration}`,
    });

    // A draft is not ready for review, so the task stays in progress.
    current = await advance(current, asDraft ? "in_progress" : "review", {
      set: { pr_url: url, pr_draft: asDraft, tests_verified: tests.verified, finished_at: new Date() },
      note: `PR ${url}${asDraft ? " (draft)" : ""}`,
      notify: {
        embed: {
          title: asDraft ? `📝 Task #${task.issue} — Draft PR` : `✅ Task #${task.issue} — Review ready`,
          description: summary.slice(0, 800),
          color: asDraft ? 0x95a5a6 : 0x2ecc71,
          fields: [
            { name: "Pull Request", value: url, inline: false },
            { name: "Tests", value: tests.label, inline: true },
            { name: "Status", value: asDraft ? "📝 Draft" : "🟣 Review", inline: true },
            { name: "Duration", value: duration, inline: true },
          ],
          footer: { text: `Merge hote hi issue #${task.issue} auto-close ho jayega` },
        },
      },
    });
    const discord = await deliver(task._id, { force: true, wait: 10_000 });

    return [
      asDraft ? "📝 DRAFT PR ban gaya (review ready nahi)" : "✅ Task review ke liye ready",
      `- Tests: ${tests.note}`,
      `- PR: ${url}`,
      `- Duration: ${duration}`,
      `- Discord: ${discord}`,
      tests.verified ? "\nAb user PR review kar ke merge karega." : `\nUser ${CONFIG_FILE} mein test_command set kare, phir finish_task dobara chalao: tests pass hue to PR ready ho jayega.`,
    ].join("\n");
  } catch (e) {
    if (current.status === "testing" && e.code !== "TESTS_FAILED") await transition(current, "in_progress", { note: `finish_task ruk gaya: ${e.message}` }).catch(() => {});
    throw e;
  }
}
