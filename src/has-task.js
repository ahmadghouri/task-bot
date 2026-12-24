// Does this branch belong to a running task? For the guard hook, which starts anew for every tool call.
import fs from "node:fs";
import path from "node:path";
import { git } from "./exec.js";

const REMEMBER = 10 * 60_000;
const noteOf = (common, branch) => path.join(common, "task-bot", encodeURIComponent(branch).slice(0, 200));

export const rememberedTask = (common, branch, max = REMEMBER) => {
  const age = Date.now() - (fs.statSync(noteOf(common, branch), { throwIfNoEntry: false })?.mtimeMs ?? -Infinity);
  return age < max;
};

export async function hasTask({ dir, common, branch }) {
  try {
    // loaded here: most hook calls never need the database
    const [{ connectDb }, { Project }, { findByBranch }, { projectKey }] = await Promise.all([
      import("./db/connection.js"), import("./models/index.js"), import("./repositories/tasks.js"), import("./services/projects.js"),
    ]);
    await connectDb();
    const origin = await git(dir, "remote", "get-url", "origin");
    const project = await Project.findOne({ key: projectKey(origin.ok ? origin.out : "", common) }).select("_id").lean();
    const task = project && (await findByBranch(project._id, branch));
    if (!task?.active) return false;
  } catch (e) {
    // Known from before: a stopped database must not interrupt work that has its task.
    if (rememberedTask(common, branch, Infinity)) return true;
    throw e;
  }
  const note = noteOf(common, branch);
  fs.mkdirSync(path.dirname(note), { recursive: true });
  fs.writeFileSync(note, "");
  return true;
}
