// Did a failing check already fail on the base branch? Information for the agent, it never unblocks a PR.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { git, run, runShell } from "../exec.js";
import { redact } from "../redact.js";

const PREFIX = "taskbot-base-";
const NOT_RUNNABLE = /missing script|script not found|couldn't find a script|command "?[\w:.-]+"? not found|command not found|is not recognized as an internal or external command/i;

const unknown = (reason, output) => ({ verdict: "unknown", text: `maloom nahi (${reason})`, output });
export const howItEnded = (r) => (r.timedOut ? "timeout" : `exit code ${r.code}`);

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
};

// Folder first: it may hold links to another node_modules, which must not be followed.
async function remove(root, box) {
  await fs.promises.rm(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
  await run("git", ["-C", root, "worktree", "remove", "--force", "--force", path.join(box, "base")]);
}

// Left behind only when the whole process was killed during an earlier run.
async function removeLeftovers(root) {
  const list = await git(root, "worktree", "list", "--porcelain");
  for (const [, box, pid] of list.out.matchAll(new RegExp(`^worktree (.*[/\\\\]${PREFIX}(\\d+)-\\w+)[/\\\\]base$`, "gm")))
    if (!isAlive(Number(pid))) await remove(root, box);
}

async function compare(root, dir, { base, setup_command, failures }) {
  const all = (result) => failures.map(() => result);
  const fetched = await git(root, "fetch", "origin", `+refs/heads/${base}:refs/remotes/origin/${base}`);
  if (!fetched.ok) return all(unknown(`origin/${base} fetch nahi hui`));
  // no hooks: a post-checkout hook belongs to the user's own checkouts
  const added = await run("git", ["-C", root, "-c", `core.hooksPath=${path.dirname(dir)}`, "worktree", "add", "--detach", dir, `origin/${base}`], { timeout: 5 * 60_000 });
  if (!added.ok) return all(unknown("temporary worktree nahi bani", redact(added.out)));
  const setup = await runShell(setup_command, dir);
  if (!setup.ok) return all(unknown(`setup_command base par fail: ${howItEnded(setup)}`, redact(setup.out)));

  const results = [];
  for (const { command } of failures) {
    const r = await runShell(command, dir);
    if (r.ok) results.push({ verdict: "passed", text: "base par pass, ye naya failure hai" });
    else if (r.code === 127 || NOT_RUNNABLE.test(r.out)) results.push(unknown("ye command base par chal nahi saki", redact(r.out)));
    else results.push({ verdict: "failed", text: `base par bhi fail (${howItEnded(r)})` });
  }
  return results;
}

// failures: [{ command }] -> one { verdict, text, output } each. `output` is for the calling agent only.
export async function checkBase(root, { base, setup_command, failures }) {
  if (!setup_command) return failures.map(() => unknown("check nahi kiya, setup_command set nahi"));
  let box;
  try {
    await removeLeftovers(root);
    box = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), `${PREFIX}${process.pid}-`));
    return await compare(root, path.join(box, "base"), { base, setup_command, failures });
  } catch (e) {
    return failures.map(() => unknown("base check ruk gaya", redact(e.message)));
  } finally {
    if (box) await remove(root, box);
  }
}
