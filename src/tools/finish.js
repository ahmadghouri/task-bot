import { z } from "zod";
import { enqueue, flush, notify } from "../discord.js";
import { BotError } from "../errors.js";
import { gh, git, run, runShell, withBodyFile } from "../exec.js";
import { findPr } from "../github.js";
import { redact } from "../redact.js";
import { assertClean, CONFIG_FILE, currentBranch, projectConfig, resolveRepo } from "../repo.js";
import { loadState, updateState } from "../state.js";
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
async function runTests(repo, task, branch, fromAgent) {
  const configured = projectConfig(repo).test_command;
  const command = configured || fromAgent;
  if (!command) return { verified: false, label: "⚠️ NOT RUN", note: `⚠️ **NOT RUN**: project mein test_command set nahi (${CONFIG_FILE})` };

  const before = await head(repo.root);
  const t = await runShell(command, repo.root);
  const shown = redact(command);
  const time = `${Math.round(t.ms / 1000)}s`;
  if (!t.ok) {
    const why = t.timedOut ? "timeout" : `exit code ${t.code}`;
    // The output stays on this PC: it can hold secrets that no filter recognises.
    await notify(repo, branch, {
      embed: {
        title: `❌ Task #${task.issue} — Tests FAIL`,
        description: `PR block kar diya gaya.\n\`${shown.slice(0, 300)}\` → ${why}, ${time}`,
        color: 0xe74c3c,
      },
    });
    throw new BotError("TESTS_FAILED", `Tests FAIL, PR block. Fix karo, phir finish_task dobara chalao.\n\nCommand: ${shown}\nResult: ${why}, ${time}\n\n${redact(t.out).slice(-2000)}`);
  }
  if ((await head(repo.root)) !== before) throw new BotError("HEAD_MOVED", "Tests ke dauran naya commit hua. finish_task dobara chalao.");
  if (configured) return { verified: true, label: "✅ Passed", note: `✅ passed: \`${shown}\` (exit 0, ${time})` };
  return { verified: false, label: "⚠️ Agent command only", note: `⚠️ Agent ki di hui command pass hui: \`${shown}\` (exit 0, ${time}). Project ka test_command set nahi, is liye verified nahi.` };
}

async function publishPr({ root }, branch, task, { body, draft, note }) {
  const existing = await findPr(root, branch);
  if (!existing) {
    const args = ["pr", "create", "--head", branch, "--base", task.base, "--title", task.title];
    if (draft) args.push("--draft");
    const r = await withBodyFile(body, (f) => gh(root, ...args, "--body-file", f));
    if (!r.ok) throw new BotError("PR_CREATE_FAILED", `PR nahi bana (branch push ho chuki hai, finish_task dobara chala sakte ho):\n${r.out}${draft ? `\n\nAgar ye repo draft PR support nahi karti to user ${CONFIG_FILE} mein test_command set kare.` : ""}`);
    return r.out.split(/\s+/).pop();
  }
  if (existing.isDraft !== draft) {
    const r = await gh(root, "pr", "ready", existing.url, ...(draft ? ["--undo"] : []));
    if (!r.ok) throw new BotError("PR_UPDATE_FAILED", `PR ka draft status nahi badla: ${existing.url}\n${r.out}`);
  }
  await withBodyFile(`**Update**\n\n${note}`, (f) => gh(root, "pr", "comment", existing.url, "--body-file", f));
  return existing.url;
}

export async function handler({ project_dir, test_command, draft, ...input }) {
  const repo = await resolveRepo(project_dir);
  const { root } = repo;
  const summary = redact(input.summary);
  const branch = await currentBranch(repo);
  const task = loadState(repo).tasks[branch];
  if (!task) throw new BotError("NO_TASK", `Branch '${branch}' ka koi task nahi. start_task chalao (ya resume_task).`);
  if (!["in_progress", "review"].includes(task.status)) throw new BotError("TASK_CLOSED", `Task #${task.issue} pehle hi '${task.status}' hai.`);
  await assertClean(repo, name);

  await git(root, "fetch", "origin", `+refs/heads/${task.base}:refs/remotes/origin/${task.base}`);
  const ahead = await git(root, "rev-list", "--count", `origin/${task.base}..HEAD`);
  if (ahead.ok && ahead.out === "0") throw new BotError("NO_COMMITS", "Is branch par koi naya commit nahi, PR ke liye kuch nahi hai.");

  const tests = await runTests(repo, task, branch, test_command);

  // long timeout: the project's own pre-push hook may run its tests
  const push = () => run("git", ["-C", root, "push", "-u", "origin", `refs/heads/${branch}:refs/heads/${branch}`], { timeout: 10 * 60_000 });
  const pushed = await push();
  if (!pushed.ok) {
    const again = await push();
    if (!again.ok) throw new BotError("PUSH_FAILED", "Push fail (2 attempts):\n" + again.out);
  }

  const asDraft = draft || !tests.verified;
  const duration = humanDuration(Date.now() - new Date(task.started).getTime());
  const agent = task.agent || "AI agent";
  const footer = agent === "Claude Code" ? "🤖 Generated with [Claude Code](https://claude.com/claude-code)" : `🤖 Generated with ${agent}`;
  const url = await publishPr(repo, branch, task, {
    draft: asDraft,
    note: `${summary}\n\n${tests.note}`,
    body: `Closes #${task.issue}\n\n## Summary\n${summary}\n\n## Tests\n${tests.note}\n\n⏱️ Duration: ${duration}\n\n${footer}`,
  });

  await updateState(repo, (s) => {
    Object.assign(s.tasks[branch], { status: "review", pr_url: url, draft: asDraft, tests_verified: tests.verified, finished: new Date().toISOString(), duration });
    enqueue(s, branch, {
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
    });
  });
  const discord = await flush(repo);

  return [
    asDraft ? "📝 DRAFT PR ban gaya (review ready nahi)" : "✅ Task review ke liye ready",
    `- Tests: ${tests.note}`,
    `- PR: ${url}`,
    `- Duration: ${duration}`,
    `- Discord: ${discord}`,
    tests.verified ? "\nAb user PR review kar ke merge karega." : `\nUser ${CONFIG_FILE} mein test_command set kare, phir finish_task dobara chalao: tests pass hue to PR ready ho jayega.`,
  ].join("\n");
}
