import { git } from "../exec.js";

// Newest known commit of a branch: the local one, else the last fetched one from origin.
export async function branchTip(root, branch) {
  if (!branch) return null;
  for (const ref of [`refs/heads/${branch}`, `refs/remotes/origin/${branch}`]) {
    const r = await git(root, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`);
    if (r.ok) return { commit: r.out, ref, local: ref.startsWith("refs/heads/") };
  }
  return null;
}

// How `to` relates to `from`: same, ahead, behind, diverged, or missing when this clone does not have `from`.
export async function compareCommits(root, from, to) {
  if (from === to) return { relation: "same", ahead: 0 };
  if (!(await git(root, "cat-file", "-e", `${from}^{commit}`)).ok) return { relation: "missing", ahead: null };
  const r = await git(root, "rev-list", "--left-right", "--count", `${from}...${to}`);
  if (!r.ok) return { relation: "unknown", ahead: null };
  const [behind, ahead] = r.out.split(/\s+/).map(Number);
  return { relation: behind && ahead ? "diverged" : ahead ? "ahead" : "behind", ahead, behind };
}

export const subjects = async (root, range, limit) => {
  const r = await git(root, "log", "--format=%h %s", `--max-count=${limit}`, range);
  return r.ok && r.out ? r.out.split(/\r?\n/) : [];
};

// Changed files since the branch left its base, as the PR shows them.
export async function changedFiles(root, base, tip) {
  const r = await git(root, "-c", "core.quotePath=false", "diff", "--name-status", "--no-renames", `origin/${base}...${tip}`);
  if (!r.ok) return null;
  return r.out ? r.out.split(/\r?\n/).map((l) => { const [change, file] = l.split("\t"); return { change, file }; }) : [];
}
