// The Claude Code command line for one edit-only run. The prompt is not here: it goes to stdin.
// Checked against code.claude.com/docs on 2026-12-24 (cli-reference, permissions, settings-reference, hooks).
// These options are documented to keep file tools inside the worktree. That is NOT proven by a real run, so the
// owner must set confinementVerified in the config first.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { BOT_DIR } from "../env.js";
import { BotError } from "../errors.js";
import { agentEnvironment, allowedWorktree } from "./environment.js";

// Older versions ignore the settings below without a word: reads (2.1.257), hook failure (2.1.295), writes (2.1.314).
export const MIN_CLAUDE = "2.1.314";

const TOOLS = "Read,Grep,Glob,Edit,Write";
const DENY = ["mcp__*", "Bash", "PowerShell", "WebFetch", "WebSearch", "Agent", "Read(.env)", "Read(.env.*)", "Edit(.git)"];

function settings() {
  const hook = path.join(BOT_DIR, "hook-block-main.js");
  if (!fs.existsSync(hook)) throw new BotError("RUNNER_GUARD_MISSING", `Guard hook nahi mila: ${hook}`);
  return {
    permissions: {
      blockReadsOutsideWorkingDirectories: true,
      blockWritesOutsideWorkingDirectories: true,
      disableBypassPermissionsMode: "disable",
    },
    disableClaudeAiConnectors: true,
    autoMemoryEnabled: false,
    // --restricted drops every settings file, so the guard is passed here. No shell, and a broken guard blocks.
    hooks: { PreToolUse: [{ matcher: "Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell", hooks: [{ type: "command", command: process.execPath, args: [hook], timeout: 60, onFailure: "block" }] }] },
  };
}

const older = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] < y[i];
};

function assertVersion({ command, args }) {
  let out = "";
  try {
    out = execFileSync(command, [...args, "--version"], { encoding: "utf8", timeout: 30_000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"], env: agentEnvironment(), cwd: BOT_DIR });
  } catch {}
  const version = out.match(/^(\d+\.\d+\.\d+)\b/)?.[1];
  if (!version) throw new BotError("RUNNER_CLAUDE_VERSION", `Claude Code ka version maloom nahi hua: ${command}`);
  if (older(version, MIN_CLAUDE)) throw new BotError("RUNNER_CLAUDE_VERSION", `Claude Code ${version} purana hai. Runner ko kam az kam ${MIN_CLAUDE} chahiye: "claude update" chalayein.`);
}

// limits may lower the owner's limits, never raise them: { maxCostUsd, maxTurns }
export function buildCommand(config, { cwd, limits = {} }) {
  if (!config?.enabled) throw new BotError("RUNNER_DISABLED", "Runner band hai (runner.config.json mein enabled nahi).");
  if (config.confinementVerified !== true)
    throw new BotError("RUNNER_UNCONFINED", "Ye sabit nahi hua ke agent apne folder se bahar ki files nahi parh sakta. User khud test karke confinementVerified set kare.");
  allowedWorktree(config, cwd);
  const cost = limits.maxCostUsd ?? config.maxCostUsd;
  if (!(config.maxCostUsd > 0) || !(cost > 0) || cost > config.maxCostUsd) throw new BotError("RUNNER_LIMIT_INVALID", `maxCostUsd ghalat hai: ${cost} (config: ${config.maxCostUsd})`);
  const turns = limits.maxTurns;
  if (turns !== undefined && !(Number.isInteger(turns) && turns > 0)) throw new BotError("RUNNER_LIMIT_INVALID", `maxTurns ghalat hai: ${turns}`);
  assertVersion(config.claude);

  return {
    command: config.claude.command,
    args: [
      ...config.claude.args,
      "--print",
      "--output-format", "json",
      "--restricted", // only our settings; repo and user settings, hooks and MCP servers stay out
      "--strict-mcp-config",
      "--disable-slash-commands",
      "--no-chrome",
      "--no-session-persistence",
      "--permission-mode", "dontAsk",
      "--tools", TOOLS,
      "--allowedTools", "Edit(*)", "Write(*)", // with (*) this means inside the working folder only
      "--disallowedTools", ...DENY,
      "--max-budget-usd", String(cost),
      ...(turns ? ["--max-turns", String(turns)] : []),
      "--settings", JSON.stringify(settings()),
    ],
  };
}
