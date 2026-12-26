import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { ownWebhook, webhookName, webhookOf } from "../discord.js";
import { BOT_DIR } from "../env.js";
import { BotError } from "../errors.js";
import { git } from "../exec.js";
import { CHECKS, qualityConfig } from "../quality/config.js";
import { detect } from "../quality/detect.js";
import { baseBranch, CONFIG_FILE, projectConfig } from "../repo.js";
import { loadProject, openProject } from "../services/projects.js";
import { atomicWrite, readJson } from "../util.js";
import { projectDir } from "./common.js";

export const name = "setup_project";
export const config = {
  description:
    "Kisi project mein Task Bot workflow install karo: private rules files, protected-branch hook (.claude/settings.local.json), git pre-push hook, quality checks (lint, typecheck, test, build khud detect hote hain). Sab kuch sirf is PC par rehta hai, repo mein kuch commit nahi hota. Har naye project mein ek dafa chalao.",
  inputSchema: {
    project_dir: projectDir,
    test_command: z.string().trim().min(1).optional().describe(`Project ka test command (${CONFIG_FILE} mein save hoga), e.g. 'npm test'`),
    team_agents: z.boolean().default(false).describe("True = Claude Code ke subagents task-bot-tester aur task-bot-reviewer bhi lagao (.claude/agents, sirf is PC par)"),
  },
};

const MATCHER = "Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell";
const HOOK_FILE = "hook-block-main.js";
const MARKER = "# task-bot pre-push";

function withGuardHook(settings) {
  const command = `node "${path.join(BOT_DIR, HOOK_FILE)}"`;
  const others = (settings.hooks?.PreToolUse || []).filter((h) => !JSON.stringify(h).includes(HOOK_FILE));
  return { ...settings, hooks: { ...settings.hooks, PreToolUse: [...others, { matcher: MATCHER, hooks: [{ type: "command", command }] }] } };
}

function prePushScript(branches) {
  const cases = branches.map((b) => `'refs/heads/${b.replace(/'/g, "'\\''")}'`).join("|");
  return `#!/bin/sh
${MARKER}
while read local_ref local_sha remote_ref remote_sha; do
  case "$remote_ref" in
    ${cases})
      echo "Task Bot: $remote_ref par direct push block hai. finish_task se PR banao." >&2
      exit 1;;
  esac
done
exit 0
`;
}

async function installPrePush(repo, branches) {
  const own = path.join(repo.commonDir, "hooks");
  const used = await git(repo.root, "rev-parse", "--path-format=absolute", "--git-path", "hooks");
  if (path.resolve(used.out) !== path.resolve(own))
    return `⚠️ pre-push hook INSTALL NAHI HUA: project apna hooks folder use karta hai (${used.out}, e.g. husky). Terminal se protected branch par push nahi rukega.`;
  const file = path.join(own, "pre-push");
  if (fs.existsSync(file) && !fs.readFileSync(file, "utf8").includes(MARKER))
    return `⚠️ pre-push hook INSTALL NAHI HUA: ${file} mein pehle se doosra hook hai.`;
  fs.mkdirSync(own, { recursive: true });
  fs.writeFileSync(file, prePushScript(branches), { mode: 0o755 });
  return `pre-push hook: ${branches.join(", ")} par direct push block`;
}

// A file of the same name that the bot did not write is left alone.
function installTeamAgents(root, mine) {
  return ["task-bot-tester.md", "task-bot-reviewer.md"].map((name) => {
    const f = `.claude/agents/${name}`;
    const dst = path.join(root, f);
    if (fs.existsSync(dst) && !fs.readFileSync(dst, "utf8").includes("<!-- task-bot team role -->")) return `${f}: project ki apni file hai, nahi chheri`;
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(path.join(BOT_DIR, "templates", "agents", name), dst);
    mine.push(f);
    return `${f}: lag gayi`;
  });
}

export async function handler({ project_dir, test_command, team_agents }, meta) {
  const { repo } = await openProject(project_dir, meta);
  const { root } = repo;

  // Read and check everything first, so a problem leaves the project untouched.
  const settingsFile = path.join(root, ".claude", "settings.local.json");
  let settings;
  try {
    settings = readJson(settingsFile) || {};
  } catch (e) {
    throw new BotError("SETTINGS_INVALID", `${settingsFile} valid JSON nahi (${e.message}). Bot ne isay chhera nahi. Pehle theek karein.`);
  }
  const cfg = projectConfig(repo);
  const set = qualityConfig(cfg).checks;
  if (test_command && set.test && set.test !== test_command)
    throw new BotError("TEST_COMMAND_LOCKED", `test_command pehle se set hai: "${set.test}". Badalna ho to user khud ${CONFIG_FILE} edit kare.`);
  cfg.base_branch ||= await baseBranch(repo);
  cfg.require_task ??= true;
  if (test_command && !set.test) cfg.test_command = set.test = test_command;
  const { stack, checks: proposed } = detect(root);
  const added = CHECKS.filter((c) => !set[c] && proposed[c]);
  if (added.length) cfg.checks = { ...cfg.checks, ...Object.fromEntries(added.map((c) => [c, proposed[c]])) };

  const done = [];
  const mine = ["CLAUDE.local.md", CONFIG_FILE, ".claude/settings.local.json"];
  for (const f of ["CLAUDE.local.md", "AGENTS.md"]) {
    const dst = path.join(root, f);
    const template = fs.readFileSync(path.join(BOT_DIR, "templates", f), "utf8");
    if (fs.existsSync(dst)) {
      const ours = fs.readFileSync(dst, "utf8").startsWith("# Task Bot Workflow");
      if (ours) fs.writeFileSync(dst, template);
      if (ours && f === "AGENTS.md") mine.push(f);
      done.push(ours ? `${f}: update ho gayi` : `${f}: project ki apni file hai, nahi chheri. Bot ke rules is mein nahi hain`);
    } else {
      fs.writeFileSync(dst, template);
      if (f === "AGENTS.md") mine.push(f);
      done.push(`${f}: ban gayi`);
    }
  }

  if (team_agents) done.push(...installTeamAgents(root, mine));

  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  atomicWrite(settingsFile, JSON.stringify(withGuardHook(settings), null, 2) + "\n");
  done.push("Claude hook: protected branch par edits/shell changes, force-push aur PR merge block");

  atomicWrite(path.join(root, CONFIG_FILE), JSON.stringify(cfg, null, 2) + "\n");
  done.push(`${CONFIG_FILE}: base_branch = ${cfg.base_branch}, stack = ${stack.join(", ") || "maloom nahi"}`);
  done.push(cfg.require_task ? `Claude hook: task ke baghair koi file change nahi hogi (band karna ho to user ${CONFIG_FILE} mein "require_task": false kare)` : `task lazmi nahi (${CONFIG_FILE} mein "require_task": false)`);
  const { checks } = qualityConfig(cfg);
  for (const c of CHECKS) {
    const missing = c === "test" ? "SET NAHI (PR sirf draft banenge)" : "set nahi";
    done.push(`check ${c}: ${checks[c] ? `${checks[c]}${added.includes(c) ? " (khud detect kiya, chala kar nahi dekha)" : ""}` : missing}`);
  }
  if (added.length) done.push(`Detect kiye checks fail hue to PR block hoga. Ghalat hon to user ${CONFIG_FILE} mein theek kare`);
  if (!cfg.setup_command) done.push("setup_command set nahi: check fail hone par ye maloom nahi hoga ke base branch par bhi fail hai ya nahi");

  // .git/info/exclude works like .gitignore but is never committed: colleagues see nothing.
  const exclude = path.join(repo.commonDir, "info", "exclude");
  const current = fs.existsSync(exclude) ? fs.readFileSync(exclude, "utf8") : "";
  const add = mine.map((f) => "/" + f).filter((l) => !current.split(/\r?\n/).includes(l));
  if (add.length) {
    fs.mkdirSync(path.dirname(exclude), { recursive: true });
    fs.writeFileSync(exclude, (current && !current.endsWith("\n") ? current + "\n" : current) + add.join("\n") + "\n");
  }
  done.push("private files: .git/info/exclude mein (repo mein kuch nahi jata)");

  const tracked = await git(root, "ls-files", "--", ...mine);
  if (tracked.out) done.push(`⚠️ Ye files pehle se repo mein commit hain: ${tracked.out.split(/\r?\n/).join(", ")}`);

  const branches = [...new Set(["main", "master", cfg.base_branch, ...(cfg.protected_branches || [])])];
  done.push(await installPrePush(repo, branches));
  const { name } = await loadProject(repo); // refresh the stored copy of the config
  const own = webhookName(name);
  done.push(ownWebhook(name) ? `Discord: is project ka apna channel (${own})` : `Discord: ${webhookOf(name) ? "aam channel" : "set nahi"}. Apna channel chahiye to user bot ki .env mein ${own} likhe`);
  return "✅ Project setup:\n- " + done.join("\n- ") + "\n\nClaude Code restart karein taake hook load ho.";
}
