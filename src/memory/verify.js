// Compares what the records say with the repository as it is now. Old notes are never trusted blindly.
import { ghRetry, git } from "../exec.js";
import { branchTip, compareCommits, subjects } from "../git/branch.js";
import { listWorktrees, samePath } from "../git/worktrees.js";
import { clean } from "../reports/text.js";
import { withState } from "./plan.js";

const STALE_DAYS = 7;
const MAX_COMMITS = 10;
export const short = (sha) => sha?.slice(0, 7);

async function checkCommit(root, entry, tip) {
  const now = short(tip.commit), then = `${short(entry.commit)} (M${entry.seq})`;
  const { relation, ahead, behind } = await compareCommits(root, entry.commit, tip.commit);
  const commits = relation === "ahead" ? (await subjects(root, `${entry.commit}..${tip.commit}`, MAX_COMMITS)).map((s) => clean(s, 150)) : [];
  const difference = {
    ahead: `aakhri record ${then} ke baad ${ahead} naye commit hain, memory mein un ka zikr shayad na ho:\n${commits.map((c) => `    ${c}`).join("\n")}${ahead > commits.length ? `\n    … aur ${ahead - commits.length}` : ""}`,
    behind: `branch record se peeche hai: record ${then}, ab ${now}. ${behind} commit branch se hat chuke hain (reset?).`,
    diverged: `record ka commit ${then} ab is branch mein nahi (rebase ya amend?). Ab HEAD ${now} hai.`,
    missing: `record ka commit ${then} is clone mein hai hi nahi (rebase, ya doosre PC par bana aur push nahi hua). Ab HEAD ${now} hai.`,
    unknown: `record ke commit ${then} se muqabla nahi ho saka.`,
  }[relation];
  return { relation, commits, difference };
}

async function checkRemote(root, task, tip) {
  const r = await git(root, "ls-remote", "--heads", "origin", `refs/heads/${task.branch}`);
  if (!r.ok) return { state: "unknown", difference: "origin se branch check nahi ho saki" };
  const sha = r.out.split(/\s+/)[0];
  if (!sha) return { state: "not_pushed", difference: task.pr_url ? "PR record mein hai, magar branch origin par nahi mili" : "" };
  if (sha === tip.commit) return { state: "same" };
  const { relation } = await compareCommits(root, sha, tip.commit);
  if (relation === "ahead") return { state: "unpushed_commits" };
  return { state: relation, difference: `origin par is branch ka commit alag hai (${short(sha)}, yahan ${short(tip.commit)}). Pehle git fetch kar ke dekho, shayad kisi ne aur kaam push kiya ho.` };
}

async function checkIssue(root, task) {
  if (!task.issue || !task.active) return "";
  const r = await ghRetry(root, "issue", "view", String(task.issue), "--json", "state", "-q", ".state");
  if (!r.ok) return `issue #${task.issue} ka status GitHub se check nahi ho saka`;
  return r.out === "CLOSED" ? `task '${task.status}' hai, lekin issue #${task.issue} GitHub par band hai` : "";
}

export async function verify(repo, task, entries) {
  const { root } = repo;
  const differences = [];
  const out = { branch: task.branch ?? null, head: null, place: null, dirty: [], recorded_commit: null, relation: "no_record", new_commits: [], remote: null, differences };

  const tip = await branchTip(root, task.branch);
  if (!task.branch) differences.push("is task ki branch abhi bani hi nahi");
  else if (!tip) differences.push(`branch '${task.branch}' is clone mein nahi mili`);
  else {
    out.head = tip.commit;
    if (!tip.local) differences.push("branch yahan local nahi, sirf origin ki aakhri fetch hui copy dekhi gayi");
    const last = entries.findLast((e) => e.commit);
    if (last) {
      out.recorded_commit = last.commit;
      const r = await checkCommit(root, last, tip);
      Object.assign(out, { relation: r.relation, new_commits: r.commits });
      if (r.difference) differences.push(r.difference);
    }
    if (task.active) {
      const remote = await checkRemote(root, task, tip);
      out.remote = remote.state;
      if (remote.difference) differences.push(remote.difference);
    }
  }

  const at = task.branch && (await listWorktrees(root)).find((w) => w.branch === task.branch);
  if (at && !at.missing) {
    out.place = at.path;
    const status = await git(at.path, "status", "--porcelain");
    if (!status.ok) differences.push("working tree parhi nahi ja saki");
    out.dirty = status.ok && status.out ? status.out.split(/\r?\n/) : [];
    if (out.dirty.length) differences.push(`${out.dirty.length} uncommitted changes hain, memory mein un ka record nahi`);
    if (task.worktree && !samePath(task.worktree, at.path)) differences.push(`record mein folder ${task.worktree} hai, branch ab ${at.path} mein hai`);
  } else if (task.active && tip) differences.push("branch abhi kisi folder mein checkout nahi");

  const issue = await checkIssue(root, task);
  if (issue) differences.push(issue);
  const blockers = withState(entries).filter((e) => e.kind === "blocker" && e.state === "current");
  if (blockers.length && task.status !== "blocked")
    differences.push(`task '${task.status}' hai, lekin rukawat ${blockers.map((b) => `M${b.seq}`).join(", ")} memory mein khuli hai. Khatam ho chuki ho to save_task_memory se resolve karo`);
  const newest = entries.at(-1);
  const days = newest ? Math.floor((Date.now() - newest.created_at) / 86_400_000) : 0;
  if (task.active && days >= STALE_DAYS) differences.push(`aakhri memory entry (M${newest.seq}) ${days} din purani hai`);
  return out;
}

export const checkLines = ({ differences, relation }) =>
  differences.length ? differences.map((d) => `⚠️ ${d}`) : [relation === "no_record" ? "memory mein koi commit record nahi, muqabla nahi ho saka" : "✅ memory aur repo mein koi farq nahi mila"];
