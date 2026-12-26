import { z } from "zod";
import { agentName } from "../domain/agents.js";
import { isOpen } from "../domain/ready.js";
import { BotError } from "../errors.js";
import { currentBranch } from "../repo.js";
import { findByBranch } from "../repositories/tasks.js";
import { incidentNote } from "../incidents/note.js";
import { liveClaim } from "../services/claims.js";
import { openProject } from "../services/projects.js";
import { waitingTasks } from "../services/queue.js";
import { projectDir } from "./common.js";
import * as start from "./start.js";

export const name = "next_task";
export const config = {
  description:
    "User ne dashboard par jo tasks likhe hain un mein se agla uthao aur shuru karo (pehle high priority, phir purana). Jab user kahe 'agla task uthao' / 'next task'. start_task wala hi kaam karta hai: branch, Discord ticket. Line khali ho to bata deta hai; khud se koi kaam mat banao.",
  inputSchema: { project_dir: projectDir, worktree: z.boolean().default(false).describe("True = apne alag folder mein, jaise start_task") },
};

export async function handler({ project_dir, worktree }, meta) {
  const { repo, project } = await openProject(project_dir, meta);
  const current = await findByBranch(project._id, await currentBranch(repo));
  if (!worktree && isOpen(current) && ["in_progress", "testing_failed"].includes(current.status) && !current.pr_url && liveClaim(current)?.owner === meta.session)
    throw new BotError("TASK_UNFINISHED", `TB-${current.number} "${current.title}" abhi tumhare paas adhoora hai. Pehle usay finish_task ya report_blocker karo.`);

  const waiting = await waitingTasks(project._id);
  for (const [i, t] of waiting.entries()) {
    try {
      const started = await start.handler({
        project_dir, worktree, title: t.title, description: t.description, checklist: t.checklist, kind: t.kind, priority: t.priority, extra_labels: t.labels, agent: agentName(meta.client),
      }, meta);
      const incident = await incidentNote(t);
      const left = waiting.length - i - 1;
      return [
        started, `\n"${t.title}"`, t.description,
        ...(t.checklist.length ? ["\nChecklist:", ...t.checklist.map((c) => `  ☐ ${c}`)] : ["\nChecklist nahi likhi gayi: pehle khud chhote steps soch lo."]),
        ...incident,
        `\nLine mein ${left} task aur ${left === 1 ? "hai" : "hain"}. Ye mukammal kar ke hi agla uthana.`,
      ].join("\n");
    } catch (e) {
      if (e.code !== "DUPLICATE_TASK") throw e; // another agent took it a moment ago
    }
  }
  return "Line mein koi task nahi. User dashboard → Tasks → New task se likh sakta hai. Khud se koi kaam shuru mat karo.";
}
