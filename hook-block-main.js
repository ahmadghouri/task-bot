// Claude Code PreToolUse hook. Exit 2 blocks the tool call and shows the reason to the agent.
// The rules are in src/guard.js.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { check } from "./src/guard.js";
import { hasTask, rememberedTask } from "./src/has-task.js";
import { mainRootOf, projectConfig } from "./src/repo.js";

const git = (dir, ...args) =>
  execFileSync("git", ["-C", dir, ...args], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();

const seen = new Map();
function inspect(target) {
  let dir = target;
  while (!(fs.existsSync(dir) && fs.statSync(dir).isDirectory())) {
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
  if (!seen.has(dir)) seen.set(dir, inspectDir(dir));
  return seen.get(dir);
}

function inspectDir(dir) {
  let root, common, branch;
  try {
    [root, common, branch] = git(dir, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir", "--abbrev-ref", "HEAD").split(/\r?\n/);
  } catch {
    return null; // not a repo, or a repo without commits yet
  }
  const protectedBranches = new Set(["main", "master"]);
  try {
    protectedBranches.add(git(dir, "symbolic-ref", "--short", "refs/remotes/origin/HEAD").replace(/^origin\//, ""));
  } catch {}
  const cfg = projectConfig({ root, mainRoot: mainRootOf(root, common) });
  for (const b of [cfg.base_branch, ...(cfg.protected_branches || [])]) if (b) protectedBranches.add(b);
  // "HEAD": a rebase or bisect is under way
  const wanted = cfg.require_task === true && branch !== "HEAD" && !protectedBranches.has(branch);
  return { dir, common, branch, protectedBranches, noTask: wanted && !rememberedTask(common, branch) };
}

let raw = "";
process.stdin.on("data", (d) => (raw += d));
process.stdin.on("end", async () => {
  let reason;
  try {
    const j = JSON.parse(raw);
    const ask = () => check({ tool: j.tool_name, input: j.tool_input, cwd: j.cwd || process.cwd() }, inspect);
    reason = ask();
    // The database is asked only when the answer depends on it, and then remembered for a while.
    const open = reason ? [...seen.values()].filter((r) => r?.noTask) : [];
    for (const repo of open) repo.noTask = !(await hasTask(repo));
    if (open.length) reason = ask();
  } catch (e) {
    reason = `Guard check nahi kar saka (${e.message}).`; // never let an unchecked call through
  }
  if (reason) {
    console.error("BLOCKED: " + reason);
    process.exit(2);
  }
  process.exit(0);
});
