import fs from "node:fs";
import path from "node:path";
import { git, ghRetry } from "./exec.js";
import { BotError } from "./errors.js";
import { readJson } from "./util.js";

// root = this working tree. commonDir = shared .git (same for all worktrees). mainRoot = main working tree.
export async function resolveRepo(projectDir) {
  const dir = path.resolve(projectDir || process.cwd());
  if (!fs.existsSync(dir)) throw new BotError("PROJECT_NOT_FOUND", `project_dir nahi mila: ${dir}`);
  const r = await git(dir, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir");
  if (!r.ok)
    throw new BotError("NOT_A_REPO", `Ye git repo nahi hai: ${dir}. Pehle git init / clone karein, ya project_dir sahi dein.`);
  const [root, commonDir] = r.out.split(/\r?\n/);
  return { root, commonDir, mainRoot: mainRootOf(root, commonDir) };
}

export const mainRootOf = (root, commonDir) =>
  path.basename(commonDir) === ".git" ? path.dirname(commonDir) : root;

export const CONFIG_FILE = ".taskbot.json";

// The config is not committed, so a linked worktree falls back to the main working tree's copy.
export function projectConfig({ root, mainRoot }) {
  for (const dir of new Set([root, mainRoot])) {
    const file = path.join(dir, CONFIG_FILE);
    try {
      const cfg = readJson(file);
      if (cfg) return cfg;
    } catch (e) {
      throw new BotError("CONFIG_INVALID", `${file} parhi nahi ja saki (${e.message}). Isay theek karein.`);
    }
  }
  return {};
}

export async function baseBranch(repo) {
  const cfg = projectConfig(repo);
  if (cfg.base_branch) return cfg.base_branch;
  const r = await ghRetry(repo.root, "repo", "view", "--json", "defaultBranchRef", "-q", ".defaultBranchRef.name");
  if (r.ok && r.out) return r.out;
  const g = await git(repo.root, "symbolic-ref", "--short", "refs/remotes/origin/HEAD");
  if (g.ok && g.out) return g.out.replace(/^origin\//, "");
  throw new BotError("BASE_UNKNOWN", `Base branch maloom nahi hui. ${CONFIG_FILE} mein "base_branch" set karein.\n${r.out}`);
}

export const currentBranch = async (repo) => (await git(repo.root, "rev-parse", "--abbrev-ref", "HEAD")).out;

export async function assertClean(repo, action) {
  const s = await git(repo.root, "status", "--porcelain");
  if (!s.ok) throw new BotError("GIT_FAILED", "git status fail:\n" + s.out);
  if (s.out)
    throw new BotError("DIRTY_TREE", `Uncommitted changes hain. Pehle commit ya stash karo, phir ${action} dobara chalao.\n${s.out}`);
}
