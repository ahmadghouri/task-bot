// Tasks the user writes down for later. They wait as "backlog" until an agent takes them with next_task or start_task.
import fs from "node:fs";
import { ticket } from "../cards/task-card.js";
import { BotError } from "../errors.js";
import { createIssue, findOpenIssue, mergeIssueBody } from "../github.js";
import { Task } from "../models/index.js";
import { redact } from "../redact.js";
import { findActiveByIssue, findActiveByTitle, findById } from "../repositories/tasks.js";
import { titleKey } from "../util.js";
import { deliver } from "./notifications.js";
import { runOnce } from "./operations.js";
import { createTask, record, transition } from "./tasks.js";

const RANK = { high: 0, medium: 1, low: 2 };
export const waitingTasks = async (project) =>
  (await Task.find({ project, status: "backlog" }).limit(200).lean()).sort((a, b) => (RANK[a.priority] ?? 1) - (RANK[b.priority] ?? 1) || a.number - b.number);

async function assertNew(project, title) {
  const same = await findActiveByTitle(project._id, titleKey(title));
  if (same) throw new BotError("DUPLICATE_TASK", `Ye task pehle se hai: TB-${same.number}.`);
}

// -> { task, problem }. Without GitHub the task still waits in line; start_task makes the missing issue.
// key: calling again with the same key goes on with the same task, for callers that repeat after a crash.
export async function queueTask(project, input, { key, note = "Dashboard se likha gaya" } = {}) {
  const fields = { ...redact(input), ...(key && { import_key: key }) };
  const earlier = key && (await Task.findOne({ project: project._id, import_key: key }).lean());
  if (earlier?.issue || (earlier && earlier.status !== "backlog")) return { task: earlier, problem: null };
  if (!earlier) await assertNew(project, fields.title);
  const task = earlier || (await createTask(project, { ...fields, status: "backlog" }, { note }));
  try {
    const root = project.paths?.find((p) => fs.existsSync(p));
    if (!root) throw new BotError("PROJECT_FOLDER_MISSING", "Project ka folder is PC par nahi mila.");
    const issue = await runOnce({
      key: `issue_create:${task._id}`, type: "issue_create", task,
      find: async () => {
        const hit = await findOpenIssue(root, task.title);
        if (hit && (await findActiveByIssue(project._id, hit.number))) throw new BotError("DUPLICATE_TASK", `Issue #${hit.number} par pehle se task chal raha hai.`);
        return hit && { number: hit.number, url: hit.url };
      },
      create: () => createIssue(root, task.title, mergeIssueBody("", task)),
    });
    // Issue and ticket are saved together, so a crash cannot leave one without the other.
    const set = { issue: issue.number, issue_url: issue.url };
    await record(task, { type: "linked", set, note: `Issue #${issue.number}, agent ke intezar mein`, notify: ticket({ ...task, ...set }, "New task, waiting for an agent") });
    await deliver(task._id, { force: true, wait: 5000 });
    return { task: await findById(task._id), problem: null };
  } catch (e) {
    if (e.code === "DUPLICATE_TASK") {
      await transition(await findById(task._id), "cancelled", { note: e.message });
      throw e;
    }
    console.error(`[task-bot] TB-${task.number}: ${redact(e.message)}`);
    return { task: await findById(task._id), problem: "GITHUB_LATER" };
  }
}
