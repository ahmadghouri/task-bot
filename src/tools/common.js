import { z } from "zod";
import { BotError } from "../errors.js";
import { Task } from "../models/index.js";
import { currentBranch } from "../repo.js";
import { findByBranch } from "../repositories/tasks.js";
import { openProject } from "../services/projects.js";

export const projectDir = z.string().optional()
  .describe("Project repo ka path (na do to current directory auto-detect; repo-root khud nikal leta hai)");

// The task of the branch that is checked out in this working tree.
export async function openTask(project_dir, meta) {
  const { repo, project } = await openProject(project_dir, meta);
  const branch = await currentBranch(repo);
  const task = await findByBranch(project._id, branch);
  if (!task) throw new BotError("NO_TASK", `Branch '${branch}' ka koi task nahi. start_task chalao (ya resume_task).`);
  meta.task = task._id;
  return { repo, project, task };
}

export const taskNumber = z.number().int().min(1).describe("Task number: TB-12 ke liye 12");

// Any task of the project: by number, by branch, else the one of the current branch.
export async function pickTask({ project_dir, task: number, branch }, meta) {
  const { repo, project } = await openProject(project_dir, meta);
  if (number && branch) throw new BotError("INPUT_INVALID", "task aur branch mein se ek do.");
  const name = branch || (number ? null : await currentBranch(repo));
  const task = number ? await Task.findOne({ project: project._id, number }).lean() : await findByBranch(project._id, name);
  if (!task) throw new BotError("NO_TASK", number ? `TB-${number} is project mein nahi.` : `Branch '${name}' ka koi task nahi. start_task chalao (ya resume_task, ya task number do).`);
  meta.task = task._id;
  return { repo, project, task };
}
