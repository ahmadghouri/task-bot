import { z } from "zod";
import { agentName } from "../domain/agents.js";
import { findById } from "../repositories/tasks.js";
import { checkLinks, dependencyWarnings, linksOf } from "../services/links.js";
import { pickTask, projectDir, taskNumber } from "./common.js";
import * as start from "./start.js";

export const name = "create_subtask";
const { title, description, checklist, kind, priority, extra_labels } = start.config.inputSchema;
export const config = {
  description:
    "Bare task ka alag hissa banao jo apni PR ke qabil ho. Subtask ka apna GitHub issue, branch, ticket aur PR hota hai (start_task wala hi rasta, wahi duplicate check). Chhote steps ke liye subtask nahi, parent ki checklist istemal karo.",
  inputSchema: z.strictObject({
    project_dir: projectDir,
    parent: taskNumber.optional().describe("Parent task ka number (na do to current branch ka task)"),
    title, description, checklist, kind, priority, extra_labels,
    agent: z.string().trim().min(1).max(100).optional().describe("Kaam karne wala agent (na do to jo chala raha hai)"),
    depends_on: z.array(taskNumber).max(10).default([]).describe("Un tasks ke numbers jo pehle mukammal hone chahiye"),
    worktree: z.boolean().default(true).describe("True = apne alag folder mein, parent ki branch waisi hi rehti hai. False = isi folder mein branch badlo"),
  }),
};

export async function handler({ project_dir, parent: number, depends_on, agent, ...input }, meta) {
  const { project, task: parent } = await pickTask({ project_dir, task: number }, meta);
  const numbers = [...new Set(depends_on)];
  const about = `Parent task: ${parent.issue ? `#${parent.issue} ` : ""}(TB-${parent.number})`;
  const started = await start.handler(
    { ...input, project_dir, agent: agent || agentName(meta.client), description: `${input.description.trim()}\n\n${about}`.trim() },
    meta,
    () => checkLinks(project._id, parent._id, numbers)
  );

  const task = await findById(meta.task);
  const { dependencies } = await linksOf(task);
  const warnings = dependencyWarnings(dependencies);
  return {
    text: [
      `🧩 Subtask: TB-${task.number}, parent TB-${parent.number} "${parent.title}"`,
      ...warnings.map((w) => `- Dependency: ⚠️ ${w}`),
      `- Note: ye branch origin/${task.base} se bani hai. Parent ki branch ka jo kaam merge nahi hua wo is mein NAHI hai.`,
      "", started,
    ].join("\n"),
    data: {
      task: task.number, parent: parent.number, issue: task.issue, issue_url: task.issue_url, branch: task.branch, base: task.base, folder: task.worktree, status: task.status,
      depends_on: dependencies.map((d) => ({ task: d.number, status: d.status })), warnings,
    },
  };
}
