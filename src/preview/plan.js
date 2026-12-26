// What a preview would run, from the current state of the task, its folder and the owner's settings. Built when the owner
// looks at it and again by the supervisor: another hash means something changed in between.
import fs from "node:fs";
import path from "node:path";
import { BotError } from "../errors.js";
import { run } from "../exec.js";
import { hasOwnWorktree, isInside, samePath } from "../git/worktrees.js";
import { linkedWorktree } from "../runner/environment.js";
import { slugify } from "../util.js";
import { hashOf, loadPreviewConfig, readEnvFile } from "./config.js";

const refuse = (code, why) => new BotError(code, why);

// An agent works in this folder, so its git settings must not start a program here.
const git = async (dir, ...args) => {
  const r = await run("git", ["--no-optional-locks", "-C", dir, "-c", "core.fsmonitor=false", ...args]);
  if (!r.ok) throw refuse("PREVIEW_GIT_FAILED", `git ${args[0]} fail: ${r.out}`);
  return r.out;
};
export async function folderState(dir) {
  const [head, status] = await Promise.all([git(dir, "rev-parse", "HEAD"), git(dir, "status", "--porcelain")]);
  return { head, dirty: Boolean(status) };
}

// The main folder is refused: it holds the project's real .env and the user's own work.
async function worktreeOf(task, project) {
  if (!hasOwnWorktree(task)) throw refuse("PREVIEW_NEEDS_WORKTREE", "Preview sirf task ke apne worktree folder mein chalta hai. Ye task main folder mein hai: start_task ko worktree: true ke saath chalayein.");
  let found;
  try {
    found = linkedWorktree(task.worktree);
  } catch (e) {
    throw refuse("PREVIEW_NEEDS_WORKTREE", e.message);
  }
  if (!project.paths?.some((p) => samePath(p, found.mainRoot))) throw refuse("PREVIEW_NEEDS_WORKTREE", "Ye worktree is project ke folder ka nahi.");
  const branch = await git(found.dir, "rev-parse", "--abbrev-ref", "HEAD");
  if (branch !== task.branch) throw refuse("PREVIEW_WRONG_BRANCH", `Worktree mein task ki branch nahi (${branch}).`);
  return found;
}

export function serviceFolder(dir, cwd) {
  let real;
  try {
    real = fs.realpathSync.native(path.join(dir, cwd));
  } catch {
    throw refuse("PREVIEW_FOLDER_MISSING", `Folder ${cwd} is branch mein nahi.`);
  }
  if (!isInside(real, dir)) throw refuse("PREVIEW_FOLDER_MISSING", `Folder ${cwd} worktree se bahar jata hai.`);
  return real;
}

function hasSettings(root) {
  try {
    return Boolean(loadPreviewConfig(root));
  } catch {
    return true; // broken settings are reported later
  }
}

// null = the project has no preview settings.
export async function buildPreviewPlan(task, project) {
  // Without settings the folder of the task does not matter, so the owner is not told to change it.
  if (!hasOwnWorktree(task) && project.paths?.length && !project.paths.some(hasSettings)) return null;
  const { dir, mainRoot } = await worktreeOf(task, project);
  const config = loadPreviewConfig(mainRoot);
  if (!config) return null;
  const { head, dirty } = await folderState(dir);
  const config_hash = hashOf(config);
  return {
    config, config_hash, dir, mainRoot, head, dirty,
    fileValues: readEnvFile(config.env_file, mainRoot),
    label: `${slugify(project.name).slice(0, 40)}-${task.number}`,
    hash: hashOf([config_hash, dir, head]),
  };
}

export function assertStartable(task, plan) {
  if (!task.active || ["MERGED", "CLOSED"].includes(task.pr_state)) throw refuse("PREVIEW_TASK_ENDED", "Ye task khatam ho chuka hai.");
  if (plan.dirty) throw refuse("PREVIEW_DIRTY", "Worktree mein uncommitted changes hain. Preview ek maloom commit ka hota hai: pehle agent commit kare.");
}
