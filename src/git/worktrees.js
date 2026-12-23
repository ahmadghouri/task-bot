import fs from "node:fs";
import path from "node:path";
import { BotError } from "../errors.js";
import { git, run } from "../exec.js";

const real = (p) => {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
};
const comparable = (p) => (process.platform === "win32" ? real(p).toLowerCase() : real(p));
export const samePath = (a, b) => comparable(a) === comparable(b);
export const isInside = (child, parent) => {
  const rel = path.relative(comparable(parent), comparable(child));
  return rel === "" || (rel.split(path.sep)[0] !== ".." && !path.isAbsolute(rel));
};

// <repo>-worktrees/<issue>-<slug>, next to the main working tree
export const worktreePath = (repo, branch) => `${repo.mainRoot}-worktrees/${branch.split("/").pop()}`;

// True for a folder the bot made for this task, not for the main tree or a worktree the user made.
export function hasOwnWorktree({ worktree, branch }) {
  if (!worktree || !branch) return false;
  return path.basename(worktree) === branch.split("/").pop() && path.basename(path.dirname(worktree)).endsWith("-worktrees");
}

// The first entry is the main working tree. `missing` = registered in git, but the folder is gone.
export async function listWorktrees(root) {
  const r = await git(root, "worktree", "list", "--porcelain", "-z");
  if (!r.ok) throw new BotError("GIT_FAILED", "git worktree list fail:\n" + r.out);
  return r.out.split("\0\0").filter(Boolean).map((block) => {
    const get = (key) => block.split("\0").find((l) => l === key || l.startsWith(key + " "))?.slice(key.length + 1);
    const dir = get("worktree");
    return { path: dir, branch: get("branch")?.replace(/^refs\/heads\//, ""), locked: get("locked"), missing: !fs.existsSync(dir) };
  });
}

// A big checkout can take minutes.
const slowGit = (dir, ...args) => run("git", ["-C", dir, ...args], { timeout: 10 * 60_000 });

// git keeps the lock reason "initializing" when it died while creating the worktree. Nobody has worked there yet.
async function completeInterrupted(root, { path: dir }, branch) {
  const top = await git(dir, "rev-parse", "--show-toplevel");
  if (!top.ok || !samePath(top.out, dir)) return { ok: false, out: `${dir} adhoora bana hai. Isay delete karo, phir "git worktree prune" chalao.` };
  for (const args of [["symbolic-ref", "HEAD", `refs/heads/${branch}`], ["reset", "-q", "--hard"]]) {
    const r = await slowGit(dir, ...args);
    if (!r.ok) return r;
  }
  return git(root, "worktree", "unlock", dir);
}

// Puts the task's branch in its own folder and returns that folder. Safe to repeat after a crash.
export async function addWorktree(root, { dir, branch, base }) {
  const failed = (out) => new BotError("WORKTREE_FAILED", `Worktree ${dir} nahi bana. start_task dobara chalane par wahi issue use hoga:\n${out}`);
  const known = (await listWorktrees(root)).find((w) => samePath(w.path, dir));
  if (known && !known.missing) {
    if (known.locked === "initializing") {
      const r = await completeInterrupted(root, known, branch);
      if (!r.ok) throw failed(r.out);
    } else if (known.branch !== branch) throw failed(`Is folder mein doosri branch hai: ${known.branch || "detached HEAD"}`);
    return dir;
  }
  if (known) {
    const r = await git(root, "worktree", "remove", dir); // only the registration is left
    if (!r.ok) throw failed(r.out);
  }
  const exists = (await git(root, "show-ref", "--verify", "--quiet", `refs/heads/${branch}`)).ok;
  // --no-track: otherwise a plain "git push" could target the base branch
  const r = await slowGit(root, "worktree", "add", ...(exists ? [dir, branch] : ["--no-track", "-b", branch, dir, `origin/${base}`]));
  if (!r.ok) throw failed(r.out);
  return dir;
}

// Copies the bot's private files. Returns notes for the agent. Secrets are never copied.
export async function copyPrivateFiles(from, to) {
  const notes = [];
  for (const file of ["CLAUDE.local.md", ".claude/settings.local.json", "AGENTS.md"]) {
    const src = path.join(from, file);
    const dst = path.join(to, file);
    if (!fs.existsSync(src) || fs.existsSync(dst)) continue; // a tracked file is there already
    if ((await git(from, "ls-files", "--error-unmatch", "--", file)).ok) continue;
    // Not ignored: the copy would be an uncommitted change and block finish_task.
    if (!(await git(to, "check-ignore", "-q", "--", file)).ok) {
      notes.push(`${file} copy nahi ki, kyunke git usay ignore nahi karta (setup_project chalao)`);
      continue;
    }
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst, fs.constants.COPYFILE_EXCL);
  }
  const secrets = fs.readdirSync(from).filter((f) => /^\.env(\.|$)/.test(f) && !/example|sample|template/.test(f) && !fs.existsSync(path.join(to, f)));
  if (secrets.length) notes.push(`${secrets.join(", ")} worktree mein copy NAHI ki (secrets). Zarurat ho to user khud rakhe`);
  return notes;
}
