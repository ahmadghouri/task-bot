import { z } from "zod";
import { notify } from "../discord.js";
import { BotError } from "../errors.js";
import { commentIssue, editIssueBody, issueBody, tickItems } from "../github.js";
import { redact } from "../redact.js";
import { currentBranch, resolveRepo } from "../repo.js";
import { loadState } from "../state.js";
import { projectDir } from "./common.js";

export const name = "update_task";
export const config = {
  description:
    "Chalte task par progress report: GitHub issue par comment + Discord ticket mein update. Checklist items tick bhi kar sakta hai.",
  inputSchema: {
    project_dir: projectDir,
    note: z.string().describe("Progress note: kya hua, kya chal raha hai, koi rukawat"),
    completed_items: z.array(z.string()).optional().describe("Checklist ke mukammal items, issue wale text mein"),
  },
};

export async function handler({ project_dir, ...input }) {
  const repo = await resolveRepo(project_dir);
  const { note, completed_items = [] } = redact(input);
  const branch = await currentBranch(repo);
  const task = loadState(repo).tasks[branch];
  if (!task) throw new BotError("NO_TASK", `Branch '${branch}' ka koi task nahi. start_task chalao (ya resume_task agar task pehle se hai).`);

  let ticked = [];
  let problem = "";
  if (completed_items.length) {
    const body = await issueBody(repo.root, task.issue);
    if (!body.ok) problem = "issue parha nahi ja saka";
    else {
      const r = tickItems(body.out, completed_items);
      const saved = r.ticked.length ? await editIssueBody(repo.root, task.issue, r.body) : { ok: true };
      if (saved.ok) ticked = r.ticked;
      else problem = "issue save nahi hua";
      if (r.unmatched.length) problem = `checklist mein saaf match nahi mila: ${r.unmatched.join(", ")}`;
    }
  }

  const done = ticked.map((t) => `✅ ${t}`).join("\n");
  const comment = await commentIssue(repo.root, task.issue, `**Progress:** ${note}${done ? "\n\n" + done : ""}`);
  const discord = await notify(repo, branch, {
    embed: {
      title: `📝 Task #${task.issue} — Progress update`,
      description: note.slice(0, 1000) + (done ? "\n\n" + done.slice(0, 2000) : ""),
      color: 0x3498db,
    },
  });
  return [
    comment.ok && !problem ? "✅ Update ho gaya" : "⚠️ Update poora nahi hua",
    `- Issue comment: ${comment.ok ? "done" : "fail: " + comment.out}`,
    `- Checklist ticked: ${ticked.join(", ") || "koi nahi"}${problem ? ` (${problem})` : ""}`,
    `- Discord: ${discord}`,
  ].join("\n");
}
