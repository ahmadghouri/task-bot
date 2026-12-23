import fs from "node:fs";
import path from "node:path";
import { Project, Task } from "../../src/models/index.js";
import { projectKey } from "../../src/services/projects.js";
import { db, git } from "./harness.mjs";

export const wtDir = (x, name) => path.join(x.box, "work-worktrees", name);
export const slash = (p) => p.replace(/\\/g, "/");

// All tasks of the project, whichever folder they live in.
export async function allTasks(x) {
  await db();
  const project = await Project.findOne({ key: projectKey(git(x.dir, "remote", "get-url", "origin")) }).lean();
  return project ? Task.find({ project: project._id }).sort({ number: 1 }).lean() : [];
}

export function commitIn(dir, file, text = "x") {
  fs.writeFileSync(path.join(dir, file), text);
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", file);
}
