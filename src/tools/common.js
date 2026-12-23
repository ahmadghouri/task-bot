import { z } from "zod";
import { BotError } from "../errors.js";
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
