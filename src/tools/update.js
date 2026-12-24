import { z } from "zod";
import { BotError } from "../errors.js";
import { commentIssue, doneItems, editIssueBody, issueBody, tickItems } from "../github.js";
import { redact } from "../redact.js";
import { currentBranch } from "../repo.js";
import { findByBranch } from "../repositories/tasks.js";
import { deliver } from "../services/notifications.js";
import { openProject } from "../services/projects.js";
import { advance, record } from "../services/tasks.js";
import { projectDir } from "./common.js";

export const name = "update_task";
export const config = {
  description:
    "Chalte task par progress report: GitHub issue par comment + Discord ticket mein update. Checklist items tick bhi kar sakta hai.",
  inputSchema: {
    project_dir: projectDir,
    note: z.string().describe("Progress note: kya hua, kya chal raha hai, koi rukawat"),
    completed_items: z.array(z.string()).optional().describe("Checklist ke mukammal items, issue wale text mein"),
    status: z.enum(["in_progress", "blocked"]).optional().describe("Kaam ruk gaya ho to blocked, dobara shuru ho to in_progress"),
  },
};

export async function handler({ project_dir, ...input }, meta) {
  const { repo, project } = await openProject(project_dir, meta);
  const { note, completed_items = [], status } = redact(input);
  const branch = await currentBranch(repo);
  const task = await findByBranch(project._id, branch);
  if (!task) throw new BotError("NO_TASK", `Branch '${branch}' ka koi task nahi. start_task chalao (ya resume_task agar task pehle se hai).`);
  meta.task = task._id;

  if (status && task.status === "cancelled") throw new BotError("TASK_NOT_OPEN", `Task TB-${task.number} cancelled hai. User kahe to resume_task ko reopen: true ke saath chalao.`);

  let ticked = [];
  let done_items;
  let problem = "";
  if (completed_items.length) {
    const body = await issueBody(repo.root, task.issue);
    if (!body.ok) problem = "issue parha nahi ja saka";
    else {
      const r = tickItems(body.out, completed_items);
      const saved = r.ticked.length ? await editIssueBody(repo.root, task.issue, r.body) : { ok: true };
      if (saved.ok) {
        ticked = r.ticked;
        done_items = doneItems(r.body, task.checklist || []);
      } else problem = "issue save nahi hua";
      if (r.unmatched.length) problem = `checklist mein saaf match nahi mila: ${r.unmatched.join(", ")}`;
    }
  }

  const done = ticked.map((t) => `✅ ${t}`).join("\n");
  const change = {
    ...(done_items && { set: { checklist_done: done_items } }),
    note: note + (done ? "\n" + done : ""),
    notify: {
      mention: status === "blocked",
      embed: {
        title: status === "blocked" ? `⛔ Task #${task.issue} — Blocked` : `📝 Task #${task.issue} — Progress update`,
        description: note.slice(0, 1000) + (done ? "\n\n" + done.slice(0, 2000) : ""),
        color: status === "blocked" ? 0xe74c3c : 0x3498db,
      },
    },
  };
  await (status ? advance(task, status, change) : record(task, change));
  const comment = await commentIssue(repo.root, task.issue, `**Progress:** ${note}${done ? "\n\n" + done : ""}`);
  const discord = await deliver(task._id, { force: true, wait: 10_000 });
  return [
    comment.ok && !problem ? "✅ Update ho gaya" : "⚠️ Update poora nahi hua",
    `- Issue comment: ${comment.ok ? "done" : "fail: " + comment.out}`,
    `- Checklist ticked: ${ticked.join(", ") || "koi nahi"}${problem ? ` (${problem})` : ""}`,
    `- Discord: ${discord}`,
  ].join("\n");
}
