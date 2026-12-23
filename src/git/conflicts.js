import { BotError } from "../errors.js";
import { git } from "../exec.js";

// Files that would conflict when origin/<base> and HEAD are merged. Works on git objects only: the index and
// the working tree are not touched. The caller fetches origin/<base> first.
export async function findConflicts(root, base) {
  const r = await git(root, "merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", "HEAD", `origin/${base}`);
  if (r.ok) return [];
  // exit 1 = conflicts: "<tree>\0<file>\0<file>\0", then the text run() adds for a failed command
  const [tree, ...files] = r.out.split("\0").slice(0, -1);
  if (r.code !== 1 || !/^[0-9a-f]{40,64}$/.test(tree || "") || !files.length)
    throw new BotError("CONFLICT_CHECK_FAILED", `origin/${base} ke saath conflict check nahi ho saka:\n${r.out.replaceAll("\0", "\n")}`);
  return files;
}
