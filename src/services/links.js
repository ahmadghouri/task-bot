// Parent tasks and dependencies.
import { BotError } from "../errors.js";
import { Task } from "../models/index.js";
import { record } from "./tasks.js";

const FIELDS = "number title status active issue branch parent depends_on";
const MAX_DEPTH = 5;
const id = String;

export const tasksByNumber = (project, numbers) => Task.find({ project, number: { $in: numbers } }).select(FIELDS).lean();
export const childrenOf = (task) => Task.find({ parent: task }).select(FIELDS).sort({ number: 1 }).limit(50).lean();
export const isDone = (t) => ["merged", "completed"].includes(t.status);

export async function linksOf(task) {
  const [parent, dependencies, subtasks] = await Promise.all([
    task.parent ? Task.findById(task.parent).select(FIELDS).lean() : null,
    task.depends_on?.length ? Task.find({ _id: { $in: task.depends_on } }).select(FIELDS).sort({ number: 1 }).lean() : [],
    childrenOf(task._id),
  ]);
  return { parent, dependencies, subtasks };
}

export const dependencyWarnings = (dependencies) => dependencies.filter((d) => !isDone(d)).map((d) =>
  `TB-${d.number} "${d.title}" abhi mukammal nahi [${d.status}]${d.status === "cancelled" ? ". Wo band ho chuka hai, user se poocho" : ", is task ko us ka intezar hai"}`);

// A task waits for its dependencies and for its subtasks. `start` must not end up waiting for anything in `goals`.
async function waitsFor(project, start, goals) {
  const linked = await Task.find({ project, $or: [{ parent: { $exists: true } }, { depends_on: { $exists: true } }] }).select("parent depends_on").lean();
  const next = new Map();
  const add = (from, to) => next.set(id(from), [...(next.get(id(from)) || []), id(to)]);
  for (const t of linked) {
    if (t.parent) add(t.parent, t._id);
    for (const d of t.depends_on || []) add(t._id, d);
  }
  const seen = new Set();
  const queue = [id(start)];
  while (queue.length) {
    const at = queue.pop();
    if (goals.has(at)) return true;
    if (seen.has(at)) continue;
    seen.add(at);
    queue.push(...(next.get(at) || []));
  }
  return false;
}

const cycle = (t) => new BotError("LINK_CYCLE", `TB-${t.number} par depend nahi kar sakte: wo khud is subtask (ya is ke parent) ka intezar karta hai. Issue nahi banaya.`);

async function assertDepth(parent) {
  let depth = 1;
  for (let at = parent; at?.parent; at = await Task.findById(at.parent).select("parent").lean())
    if (++depth > MAX_DEPTH) throw new BotError("TOO_DEEP", `Subtasks ${MAX_DEPTH} darjon se zyada gehray nahi ho sakte. Issue nahi banaya.`);
}

// Run inside the project's start lease, so two calls cannot build a cycle together.
export async function checkLinks(project, parentId, dependsOn) {
  const parent = await Task.findById(parentId).select(FIELDS).lean();
  if (!parent.active || parent.status === "planning") throw new BotError("PARENT_NOT_OPEN", `Parent TB-${parent.number} '${parent.status}' hai, us ka subtask nahi ban sakta.`);
  await assertDepth(parent);
  const found = await tasksByNumber(project, dependsOn);
  const missing = dependsOn.filter((n) => !found.some((t) => t.number === n));
  if (missing.length) throw new BotError("TASK_NOT_FOUND", `Ye tasks nahi mile: ${missing.map((n) => `TB-${n}`).join(", ")}. Issue nahi banaya.`);
  for (const d of found) if (await waitsFor(project, d._id, new Set([id(parent._id)]))) throw cycle(d);
  return { parent: parent._id, ...(found.length && { depends_on: found.map((t) => t._id) }) };
}

// A crashed attempt left a planned task with this title: use it only if it belongs to the same parent.
export async function adopt(task, links) {
  if (task.parent && id(task.parent) !== id(links.parent))
    throw new BotError("DUPLICATE_TASK", `TB-${task.number} "${task.title}" isi title ka adhoora task hai, magar doosre parent ka. Title badlo.`);
  // New edges: parent waits for task, task waits for its dependencies.
  let isCycle = await waitsFor(task.project, task._id, new Set([id(links.parent)]));
  for (const d of links.depends_on || []) isCycle ||= await waitsFor(task.project, d, new Set([id(task._id)]));
  if (isCycle) throw new BotError("LINK_CYCLE", `TB-${task.number} is parent/dependency ke saath chakkar banata hai. Issue nahi banaya.`);
  return record(task, { set: links, note: "Parent task se jora gaya" });
}
