// What a run changed. The file list comes from comparing the folder before and after, not from git alone,
// so files that git ignores are seen too.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { run } from "../exec.js";
import { isInside } from "../git/worktrees.js";
import { redact } from "../redact.js";
import { visible } from "./prompt.js";

const SHOWN = 200;
// Files that run code by themselves or change how tools behave.
const SENSITIVE = /(^|\/)(\.git[^/]*|\.github|\.husky|\.claude|\.cursor|\.vscode|\.idea|node_modules)(\/|$)|(^|\/)(package(-lock)?\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc|\.yarnrc[^/]*|\.pnpmfile\.\w+|\.mcp\.json|\.taskbot\.json|\.env[^/]*|claude[^/]*\.md|agents\.md|makefile|[^/]+\.(config|setup)\.\w+)$/i;
export const isSensitive = (file) => SENSITIVE.test(file);

const pause = () => new Promise((r) => setImmediate(r));
const sha = (...parts) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");

// files: relative path -> size and time. outside: links that lead out of the folder.
export async function snapshot(dir) {
  const files = new Map();
  const outside = [];
  const walk = async (at, rel) => {
    await pause(); // a big node_modules must not hold up the heartbeat
    for (const e of fs.readdirSync(at, { withFileTypes: true })) {
      if (!rel && e.name === ".git") continue; // compared by gitState
      const file = path.join(at, e.name);
      const name = rel + e.name;
      if (e.isSymbolicLink()) {
        const target = fs.readlinkSync(file);
        files.set(name, `link ${target}`);
        if (!isInside(file, dir) || !isInside(path.resolve(at, target), dir)) outside.push(name);
      } else if (e.isDirectory()) await walk(file, `${name}/`);
      else {
        const s = fs.lstatSync(file);
        files.set(name, `${s.size} ${s.mtimeMs}`);
      }
    }
  };
  await walk(dir, "");
  return { files, outside };
}

const read = (file) => {
  try {
    return fs.lstatSync(file).isFile() ? fs.readFileSync(file, "utf8") : "not a file";
  } catch (e) {
    return e.code || "unreadable";
  }
};

// file: the worktree's own .git file. shared: settings and hooks of the repo, which other tasks may change too.
export function gitState(dir, commonDir) {
  const own = read(path.join(dir, ".git"));
  const gitDir = own.match(/^gitdir: (.+)/)?.[1].trim();
  let hooks = [];
  try {
    hooks = fs.readdirSync(path.join(commonDir, "hooks")).sort().map((f) => [f, read(path.join(commonDir, "hooks", f))]);
  } catch {}
  return { common_dir: commonDir, file: sha(own), shared: sha(read(path.join(commonDir, "config")), gitDir ? read(path.resolve(dir, gitDir, "config.worktree")) : "", hooks) };
}

// Only called after gitState showed that nothing git obeys was changed.
async function askGit(dir) {
  const git = (...args) => run("git", ["--no-optional-locks", "-C", dir, "-c", "core.fsmonitor=false", ...args], { timeout: 5 * 60_000 });
  const [status, head] = await Promise.all([git("status", "--porcelain", "-z", "--no-renames", "--untracked-files=all"), git("rev-parse", "HEAD")]);
  if (!status.ok || !head.ok) return null;
  // run() trims the output, which can cost the first line its leading space
  const files = status.out.split("\0").filter(Boolean).map((l, i) => (i ? l.slice(3) : l.replace(/^\s?\S{1,2}\s+/, "")));
  return { files, head: head.out };
}

function difference(before, after) {
  const names = [];
  for (const [f, v] of after) if (before.get(f) !== v) names.push(f);
  for (const f of before.keys()) if (!after.has(f)) names.push(f);
  return names.sort();
}

// before: snapshot from before the run, null when it was lost in a crash.
export async function inspectRun({ dir, git, head, before }) {
  const notes = [];
  if (!fs.existsSync(dir)) return { gitOk: true, result: { notes: ["Worktree folder ab maujood nahi, tabdeeliyan check nahi ho sakin"] } };
  const now = gitState(dir, git.common_dir);
  const gitOk = now.file === git.file;
  let seen = null;
  if (!gitOk) notes.push("Worktree ki .git file badal gayi hai. Is folder mein koi git command na chalao jab tak khud na dekh lo");
  else if (now.shared !== git.shared) notes.push("Repo ki git config ya hooks run ke dauran badle (kisi doosre task ne bhi badle ho sakte hain). Git command chalane se pehle dekh lo");
  else {
    seen = await askGit(dir);
    if (!seen) notes.push("git status nahi chala");
    else if (seen.head !== head) notes.push("Branch par run ke dauran naya commit aaya hai, runner khud commit nahi karta");
  }
  const after = await snapshot(dir);
  const changed = before ? difference(before.files, after.files) : seen?.files || [];
  if (!before) notes.push("Runner darmiyan mein band hua tha, is liye git se chhupi files ki tabdeeli maloom nahi");
  if (after.outside.length) notes.push(`Folder se bahar jane wale links hain: ${after.outside.slice(0, 10).map(visible).join(", ")}`);
  const known = new Set(seen?.files);
  const show = (list) => list.slice(0, SHOWN).map((f) => redact(visible(f)).slice(0, 500));
  return {
    gitOk,
    result: {
      files: show(changed), files_total: changed.length,
      sensitive: show(changed.filter(isSensitive)),
      hidden: before && seen ? show(changed.filter((f) => !known.has(f))) : [],
      notes,
    },
  };
}
