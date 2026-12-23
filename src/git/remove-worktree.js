import fs from "node:fs";
import path from "node:path";
import { BotError } from "../errors.js";
import { git, run } from "../exec.js";
import { listWorktrees, samePath } from "./worktrees.js";

const TIMEOUT = 10 * 60_000;

// What is in the folder that is not safe in git. Uses its own flags, because a user setting such as
// status.showUntrackedFiles=no makes git (and "git worktree remove") overlook files.
export async function inspectFiles(dir) {
  const scan = (...args) => run("git", ["-C", dir, ...args], { timeout: TIMEOUT });
  const [status, index] = await Promise.all([
    scan("status", "--porcelain", "--branch", "-z", "--untracked-files=all", "--ignored=matching", "--ignore-submodules=none"),
    scan("ls-files", "-v", "-z"),
  ]);
  if (!status.ok || !index.ok) throw new BotError("GIT_FAILED", `${dir} check nahi ho saka:\n${status.ok ? index.out : status.out}`);
  const dirty = [];
  const ignored = new Set();
  const lines = status.out.split("\0").filter(Boolean).slice(1); // the first one is the branch
  for (let i = 0; i < lines.length; i++) {
    const code = lines[i].slice(0, 2);
    const file = lines[i].slice(3);
    if (code === "!!") ignored.add(file.replace(/(^|\/)node_modules\/.*$/, "$1node_modules/"));
    else dirty.push(`${code} ${file}`);
    if (/[RC]/.test(code)) i++; // the old name follows
  }
  // assume-unchanged (lower case) and skip-worktree (S): git does not report edits to these
  const hidden = index.out.split("\0").filter((l) => /^[a-zS] /.test(l)).map((l) => l.slice(2)).filter((f) => fs.existsSync(path.join(dir, f)));
  return { dirty, ignored: [...ignored], hidden };
}

// Junctions and symlinks that git does not track, e.g. a shared node_modules.
export async function findLinks(dir) {
  const tracked = await git(dir, "ls-files", "-s", "-z");
  if (!tracked.ok) throw new BotError("GIT_FAILED", `${dir} check nahi ho saka:\n${tracked.out}`);
  const own = new Set(tracked.out.split("\0").filter((l) => l.startsWith("120000 ")).map((l) => path.join(dir, l.slice(l.indexOf("\t") + 1))));
  const links = [];
  const walk = (at) => {
    for (const e of fs.readdirSync(at, { withFileTypes: true })) {
      const file = path.join(at, e.name);
      if (e.isSymbolicLink()) own.has(file) || links.push(file);
      else if (e.isDirectory()) walk(file);
    }
  };
  walk(dir);
  return links;
}

function removeEmptyFolders(dir) {
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) removeEmptyFolders(path.join(dir, e.name));
    fs.rmdirSync(dir); // fails when something is left inside
  } catch {}
}

export async function removeWorktree(root, dir) {
  const registered = async () => (await listWorktrees(root)).some((w) => samePath(w.path, dir));
  let out = "";
  if (await registered()) {
    // Git leaves junctions behind on Windows and older versions may go through them, so only the links go first.
    if (fs.existsSync(dir)) for (const link of await findLinks(dir)) fs.unlinkSync(link);
    const r = await run("git", ["-C", root, "worktree", "remove", dir], { timeout: TIMEOUT });
    if (!r.ok && (await registered())) throw new BotError("WORKTREE_REMOVE_FAILED", `Worktree nahi hata, branch bhi nahi chheri:\n${r.out}`);
    out = r.ok ? "" : `\n${r.out}`;
  }
  removeEmptyFolders(dir);
  if (fs.existsSync(dir))
    throw new BotError("WORKTREE_LEFTOVER", `Git ne worktree hata diya lekin ${dir} mein kuch files bach gayi hain (shayad koi program isay use kar raha hai). Wo program band kar ke folder khud delete karo, phir cleanup_task dobara chalao. Branch nahi chheri.${out}`);
  try {
    fs.rmdirSync(path.dirname(dir)); // the shared <repo>-worktrees folder, once it is empty
  } catch {}
}
