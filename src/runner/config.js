// The owner's runner settings: runner.config.json in the bot's own folder. It is gitignored, and the guard hook
// stops agents from editing it. A missing file means the runner is off.
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { BOT_DIR } from "../env.js";
import { BotError } from "../errors.js";
import { isInside } from "../git/worktrees.js";
import { readJson } from "../util.js";

export const RUNNER_CONFIG = "runner.config.json";
export const MAX_MINUTES = 30;

const text = z.string().trim().min(1);
const Schema = z.strictObject({
  enabled: z.boolean().default(false),
  confinementVerified: z.boolean().default(false),
  maxCostUsd: z.number().positive().optional(), // no default: the owner must choose it
  maxMinutes: z.number().min(1).max(MAX_MINUTES).default(MAX_MINUTES),
  projects: z.array(z.strictObject({ key: text, path: text })).default([]),
  claude: z.strictObject({ command: text, args: z.array(text).default([]) }).optional(),
});

const invalid = (why) => new BotError("RUNNER_CONFIG_INVALID", `${RUNNER_CONFIG} theek nahi: ${why}`);

function realPath(p, label, kind) {
  if (!path.isAbsolute(p) || /^[\\/]{2}/.test(p)) throw invalid(`${label} is PC ka poora (absolute) path hona chahiye: ${p}`);
  let real, stat;
  try {
    real = fs.realpathSync.native(p);
    stat = fs.statSync(real);
  } catch {
    throw invalid(`${label} nahi mila: ${p}`);
  }
  if (kind === "folder" ? !stat.isDirectory() : !stat.isFile()) throw invalid(`${label} ${kind === "folder" ? "folder" : "file"} nahi hai: ${p}`);
  return real;
}

// Only a real program, or node plus one script. Extra flags are refused: they could switch off the limits in claude.js.
function executable({ command, args }) {
  const real = realPath(command, "claude.command", "file");
  if (process.platform === "win32" && !/\.exe$/i.test(real))
    throw invalid("claude.command .exe hona chahiye. npm ka .cmd ho to node.exe aur script ka path dein");
  if (!/^node(\.exe)?$/i.test(path.basename(real))) {
    if (args.length) throw invalid("claude.args sirf node ke sath script ka path ho sakta hai");
    return { command: real, args: [] };
  }
  if (args.length !== 1 || !/\.[cm]?js$/i.test(args[0])) throw invalid("node ke sath claude.args mein sirf ek script ka path dein");
  return { command: real, args: [realPath(args[0], "claude.args", "file")] };
}

export function loadRunnerConfig(file = path.join(BOT_DIR, RUNNER_CONFIG)) {
  let raw;
  try {
    raw = readJson(file);
  } catch (e) {
    throw invalid(`parhi nahi ja saki (${e.message})`);
  }
  if (raw === null) return { enabled: false };
  const parsed = Schema.safeParse(raw);
  if (!parsed.success) throw invalid(parsed.error.issues.map((i) => `${i.path.join(".") || "file"}: ${i.message}`).join("; "));
  const config = parsed.data;
  if (!config.enabled) return config; // nothing will run, so the rest may be unfinished

  if (config.maxCostUsd === undefined) throw invalid("maxCostUsd set karein, iski koi default value nahi hai");
  if (!config.projects.length) throw invalid("projects mein kam az kam ek project dein");
  if (!config.claude) throw invalid("claude.command set karein");
  const projects = config.projects.map((p) => ({ key: p.key, path: realPath(p.path, `project ${p.key}`, "folder") }));
  if (new Set(projects.map((p) => p.key)).size !== projects.length) throw invalid("ek project key do dafa hai");
  const claude = executable(config.claude);
  // An agent can edit its worktree, so the program must not live there.
  for (const file of [claude.command, ...claude.args])
    if (projects.some((p) => isInside(file, p.path) || isInside(file, `${p.path}-worktrees`))) throw invalid(`claude ka program project ke folder mein nahi ho sakta: ${file}`);
  return { ...config, projects, claude };
}
