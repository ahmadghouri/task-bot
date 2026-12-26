import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { ownWebhook, webhookName, webhookOf } from "../discord.js";
import { BotError } from "../errors.js";
import { Task } from "../models/index.js";
import { qualityConfig } from "../quality/config.js";
import { detect } from "../quality/detect.js";
import { redact } from "../redact.js";
import { baseBranch, CONFIG_FILE, currentBranch, projectConfig } from "../repo.js";
import { clean } from "../reports/text.js";
import { openProject } from "../services/projects.js";
import { lessonLines, lessonsOfProject } from "../services/show-lessons.js";
import { projectDir } from "./common.js";

export const name = "get_project_context";
export const config = {
  description:
    "Naye project ya session ka pehla qadam: repo, base branch, stack, set checks, kaunsi instruction files maujood hain (unhein parho), chalte tasks. Kuch badalta nahi.",
  inputSchema: z.strictObject({ project_dir: projectDir }),
};

const INSTRUCTIONS = [
  "CLAUDE.md", "CLAUDE.local.md", ".claude/CLAUDE.md", "AGENTS.md", "GEMINI.md", ".cursorrules", ".cursor/rules",
  ".github/copilot-instructions.md", ".windsurfrules", "CONTRIBUTING.md", "README.md",
];
const MAX_TASKS = 20;

// A broken setting is shown, so the rest of the context still arrives.
async function attempt(fn) {
  try {
    return { value: await fn() };
  } catch (e) {
    if (!(e instanceof BotError)) throw e;
    return { problem: `[${e.code}] ${e.message}` };
  }
}

export async function handler({ project_dir }, meta) {
  const { repo, project } = await openProject(project_dir, meta);
  const active = { project: project._id, active: true };
  const [branch, base, quality, tasks, total, learned] = await Promise.all([
    currentBranch(repo), attempt(() => baseBranch(repo)), attempt(() => qualityConfig(projectConfig(repo))),
    Task.find(active).select("number title status agent issue branch pr_url").sort({ updated_at: -1 }).limit(MAX_TASKS).lean(), Task.countDocuments(active), lessonsOfProject(project._id),
  ]);
  const { stack } = detect(repo.root);
  const checks = redact(quality.value?.checks || {});
  const files = INSTRUCTIONS.filter((f) => fs.existsSync(path.join(repo.root, f)));
  const discord = Boolean(webhookOf(project.name));
  const problems = [base.problem, quality.problem].filter(Boolean).map((p) => redact(p));
  const list = tasks.map((t) => ({ task: t.number, title: clean(t.title, 200), status: t.status, agent: t.agent, issue: t.issue ?? null, branch: t.branch ?? null, pr_url: t.pr_url ?? null }));
  const data = {
    repository: project.key.startsWith("local:") ? project.name : project.key, // a local key is a folder path
    base_branch: base.value ?? null, current_branch: branch, stack, checks, test_check_set: Boolean(checks.test),
    instruction_files: files, discord_configured: discord, active_tasks: list, active_total: total, problems, lessons: learned.lessons, lessons_total: learned.total,
  };
  return {
    text: [
      `📁 ${data.repository}`,
      `- Base branch: ${data.base_branch ?? "maloom nahi"}`,
      `- Current branch: ${branch}`,
      `- Stack: ${stack.join(", ") || "pehchana nahi gaya"}`,
      `- Checks: ${Object.entries(checks).map(([c, command]) => `${c}: \`${command}\``).join(", ") || `koi set nahi (${CONFIG_FILE}, user badalta hai)`}`,
      ...(checks.test ? [] : ["- Note: checks.test set nahi, is liye PR sirf draft banega"]),
      `- Instruction files (parho): ${files.join(", ") || "koi nahi"}`,
      `- Discord: ${discord ? (ownWebhook(project.name) ? "apna channel" : "aam channel") : "set nahi"} (is project ka apna channel: .env mein ${webhookName(project.name)})`,
      ...problems.map((p) => `- ⚠️ ${p}`),
      `\nChalte tasks (${total}):`,
      ...(list.length ? list.map((t) => `- TB-${t.task} #${t.issue ?? "-"} [${t.status}] ${t.title} (${t.branch ?? "branch nahi bani"}, ${t.agent})`) : ["- koi nahi"]),
      ...(total > list.length ? [`- … aur ${total - list.length} (task_status dekho)`] : []),
      ...lessonLines(learned.lessons, `Is project ke ${learned.total} sabaq mein se sab se zyada dekhe gaye`),
    ].join("\n"),
    data,
  };
}
