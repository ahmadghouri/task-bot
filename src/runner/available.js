// Whether the local runner may, and can, work on a project. Any text that promises a run must ask here.
import os from "node:os";
import { BotError } from "../errors.js";
import { Runner } from "../models/index.js";

export const FRESH_MS = 60_000;
export const MAX_MINUTES = 30;

// Every condition the owner has to set. Returns the limits; throws the first thing that is missing.
export function checkConfig(config) {
  if (config?.enabled !== true) throw new BotError("RUNNER_OFF", "Local runner band hai (default). Isay sirf user runner.config.json mein khud on kar sakta hai. Dekhein docs/RUNNER.md.");
  if (config.confinementVerified !== true)
    throw new BotError("CONFINEMENT_NOT_VERIFIED", "Ye abhi sabit nahi ke agent apne worktree ke bahar ki files nahi parh sakta. Jab tak user khud jaanch kar runner.config.json mein confinementVerified: true na likhe, runner kuch nahi chalata. Dekhein docs/RUNNER.md.");
  const { maxCostUsd, maxMinutes = MAX_MINUTES } = config;
  if (!Number.isFinite(maxCostUsd) || maxCostUsd <= 0) throw new BotError("NO_COST_LIMIT", "Paise ki had set nahi. runner.config.json mein maxCostUsd user khud likhe, is ka koi default nahi.");
  if (!Number.isFinite(maxMinutes) || maxMinutes <= 0 || maxMinutes > MAX_MINUTES) throw new BotError("RUNNER_CONFIG_INVALID", `maxMinutes 0 se zyada aur ${MAX_MINUTES} tak hona chahiye.`);
  return { maxCostUsd, maxMinutes };
}

export function allowedProject(config, key) {
  const entry = config.projects?.find((p) => p.key === key);
  if (!entry) throw new BotError("PROJECT_NOT_ALLOWED", `Project ${key} runner.config.json ki list mein nahi. User khud shamil kare.`);
  return entry;
}

export async function runnerAvailable(project, { loadRunnerConfig }) {
  try {
    const config = await loadRunnerConfig();
    checkConfig(config);
    allowedProject(config, project.key);
  } catch (e) {
    if (!(e instanceof BotError)) throw e;
    return { available: false, code: e.code, reason: e.message };
  }
  const runner = await Runner.findOne({ _id: os.hostname(), projects: project.key, last_seen_at: { $gt: new Date(Date.now() - FRESH_MS) } }).lean();
  if (!runner) return { available: false, code: "RUNNER_NOT_RUNNING", reason: "Runner is waqt nahi chal raha. User task-bot folder mein npm run runner chalaye." };
  return { available: true };
}
