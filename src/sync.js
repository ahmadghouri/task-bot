import { ghRetry } from "./exec.js";
import { enqueue, flush } from "./discord.js";
import { loadState, updateState } from "./state.js";
import { humanDuration } from "./util.js";

// Runs whenever a tool is used; there is no background watcher yet (webhooks are Phase 4).
export async function syncMerged(repo) {
  const notes = [];
  for (const [branch, seen] of Object.entries(loadState(repo).tasks)) {
    if (seen.status !== "review" || !seen.pr_url) continue;
    const r = await ghRetry(repo.root, "pr", "view", seen.pr_url, "--json", "state", "-q", ".state");
    if (!r.ok || !["MERGED", "CLOSED"].includes(r.out)) continue;
    const changed = await updateState(repo, (s) => {
      const t = s.tasks[branch];
      if (t?.status !== "review") return false; // another agent already handled it
      if (r.out === "CLOSED") {
        t.status = "closed";
        return true;
      }
      t.status = "done";
      t.finished ||= new Date().toISOString();
      t.duration = humanDuration(new Date(t.finished) - new Date(t.started));
      enqueue(s, branch, {
        embed: {
          title: `🎉 Task #${t.issue} — Merged`,
          description: "PR merge ho gaya.",
          color: 0x9b59b6,
          fields: [
            { name: "Status", value: "✅ Done", inline: true },
            { name: "Duration", value: t.duration, inline: true },
          ],
        },
      });
      return true;
    });
    if (changed) notes.push(r.out === "MERGED" ? `#${seen.issue} merged` : `#${seen.issue} ka PR bina merge band hua`);
  }
  if (loadState(repo).discord_queue?.length) notes.push("Discord: " + (await flush(repo)));
  return notes;
}
