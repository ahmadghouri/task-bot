import { z } from "zod";
import { withLease } from "../db/lease.js";
import { isOpen, openDependencies, readySubtasks, waitsFor } from "../domain/ready.js";
import { BotError } from "../errors.js";
import { git } from "../exec.js";
import { addWorktree, copyPrivateFiles, listWorktrees, samePath, worktreePath } from "../git/worktrees.js";
import { Project, Task } from "../models/index.js";
import { claimLimit, claimTask, liveClaim, releaseTask } from "../services/claims.js";
import { openProject } from "../services/projects.js";
import { record } from "../services/tasks.js";
import { syncMerged } from "../sync.js";
import { openTask, projectDir } from "./common.js";

const taskNumber = z.number().int().min(1);
const FIELDS = "number title status active priority parent depends_on pr_url leases";
const TAKEN = ["CLAIMED", "NOT_READY", "TASK_NOT_OPEN"]; // another agent was faster: try the next one

export const claim = {
  name: "claim_task",
  config: {
    description:
      "Kai agents saath kaam karein to apna task lo: diya gaya task, ya (task na do to) agla ready subtask jis ki dependencies merge ho chuki hain. Ek task par ek waqt mein ek hi agent. Task ka alag folder (worktree) batata hai.",
    inputSchema: {
      project_dir: projectDir,
      task: taskNumber.optional().describe("Task number: TB-12 ke liye 12 (na do to agla ready subtask)"),
      parent: taskNumber.optional().describe("Sirf is parent task ke subtasks mein se agla lo"),
      takeover: z.boolean().default(false).describe("True = doosre agent ka chalta claim khatam kar ke task khud lo. Sirf jab user ne saaf kaha ho (only when the user explicitly said so). `task` lazmi hai"),
    },
  },
  handler: claimHandler,
};

export const release = {
  name: "release_task",
  config: {
    description: "Apna claim chhoro taake doosra agent task le sake. Branch, commits aur status waise hi rehte hain. Session band hone par ye khud ho jata hai.",
    inputSchema: { project_dir: projectDir, task: taskNumber.optional().describe("Task number (na do to current branch ka task)") },
  },
  handler: releaseHandler,
};

async function byNumber(project, number) {
  const task = await Task.findOne({ project: project._id, number }).lean();
  if (!task) throw new BotError("NO_TASK", `TB-${number} is project mein nahi.`);
  return task;
}

// The open subtasks, with everything they depend on.
async function linkedTasks(project) {
  const open = await Task.find({ project: project._id, active: true, parent: { $exists: true } }).select(FIELDS).lean();
  const known = new Set(open.map((t) => String(t._id)));
  const others = open.flatMap((t) => t.depends_on || []).filter((id) => !known.has(String(id)));
  return [...open, ...(await Task.find({ _id: { $in: others } }).select(FIELDS).lean())];
}

const label = (d) => (d.missing ? "ek task jo ab record mein nahi" : `TB-${d.number} [${d.status}]${d.status === "cancelled" ? " (band ho chuka, user se poocho)" : ""}`);

async function claimGiven(project, number, owner, options) {
  const task = await byNumber(project, number);
  if (!isOpen(task)) throw new BotError("TASK_NOT_OPEN", `TB-${number} '${task.status}' hai, claim nahi ho sakta.${task.status === "planning" ? " start_task isi title ke saath dobara chalao." : ""}`);
  const waiting = openDependencies(task, await Task.find({ _id: { $in: task.depends_on || [] } }).select(FIELDS).lean());
  if (waiting.length) throw new BotError("NOT_READY", `TB-${number} abhi shuru nahi ho sakta, pehle ye merge hona chahiye: ${waiting.map(label).join(", ")}`);
  const mine = liveClaim(task)?.owner === owner;
  return { task: await claimTask(task._id, owner, options), mine };
}

async function claimNext(project, parentNumber, owner, options) {
  const parent = parentNumber && (await byNumber(project, parentNumber));
  const tasks = await linkedTasks(project);
  const wanted = tasks.filter((t) => t.active && t.parent && (!parent || String(t.parent) === String(parent._id))).sort((a, b) => a.number - b.number);
  const ready = readySubtasks(tasks).filter((t) => wanted.includes(t));
  for (const t of ready) {
    if (liveClaim(t)) continue;
    try {
      return { task: await claimTask(t._id, owner, { ...options, next: true }), mine: false };
    } catch (e) {
      if (!TAKEN.includes(e.code)) throw e;
    }
  }
  const why = (t) => {
    if (ready.includes(t)) return liveClaim(t)?.owner === owner ? "isi session ke paas hai" : "doosre agent ke paas hai";
    const waiting = waitsFor(t, tasks);
    return waiting.length ? `intezar: ${waiting.map(label).join(", ")}` : t.pr_url ? `PR ban chuka hai [${t.status}]` : `[${t.status}]`;
  };
  throw new BotError("NOTHING_READY", wanted.length
    ? `Abhi koi subtask ready nahi:\n${wanted.slice(0, 20).map((t) => `- TB-${t.number} "${t.title}": ${why(t)}`).join("\n")}`
    : `${parent ? `TB-${parent.number} ka` : "Is project mein"} koi khula subtask nahi. Kisi khaas task ke liye claim_task ko task: <number> do.`);
}

// The folder that holds the task's branch. Makes a worktree when no folder has it; never switches an existing one.
async function openFolder({ repo, project }, { branch, base }) {
  const { root } = repo;
  const find = async () => {
    const at = (await listWorktrees(root)).find((w) => w.branch === branch);
    if (at?.missing) throw new BotError("WORKTREE_MISSING", `Is task ka worktree folder ab nahi hai: ${at.path}\nFolder move kiya ho to wahan "git worktree repair" chalao, warna resume_task ko branch: "${branch}" ke saath chalao.`);
    return at && { place: at.path, notes: [] };
  };
  return (await find()) || withLease(Project, project._id, "start", { wait: 90_000 }, async () => {
    const now = await find();
    if (now) return now;
    let from = base;
    if (!(await git(root, "show-ref", "--verify", "--quiet", `refs/heads/${branch}`)).ok) {
      // Another clone made the branch. Never start an empty one with the same name.
      const fetched = await git(root, "fetch", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`);
      if (!fetched.ok) throw new BotError("BRANCH_NOT_FOUND", `Branch '${branch}' na is clone mein hai na origin par. Shayad doosri clone mein hai aur push nahi hui:\n${fetched.out}`);
      from = branch;
    }
    const place = await addWorktree(root, { dir: worktreePath(repo, branch), branch, base: from });
    return { place, notes: [...(await copyPrivateFiles(repo.mainRoot, place)), "Naya worktree bana hai: dependencies wahan install NAHI hain, pehle install karo"] };
  });
}

// The branch of a subtask can be older than the merge it waited for.
async function behindNote(place, base) {
  const fetched = await git(place, "fetch", "origin", `+refs/heads/${base}:refs/remotes/origin/${base}`);
  const n = fetched.ok && (await git(place, "rev-list", "--count", `HEAD..origin/${base}`));
  if (!n?.ok) return [`origin/${base} check nahi ho saka, dependencies ka kaam is branch mein shayad na ho`];
  return n.out === "0" ? [] : [`⚠️ Branch origin/${base} se ${n.out} commit peeche hai. Kaam se pehle is folder mein "git merge origin/${base}" chalao, warna dependencies ka kaam nahi milega`];
}

async function claimHandler({ project_dir, task: number, parent, takeover }, meta) {
  if (takeover && !number) throw new BotError("INPUT_INVALID", "takeover ke saath task number lazmi hai.");
  if (number && parent) throw new BotError("INPUT_INVALID", "task aur parent mein se ek do.");
  const ctx = await openProject(project_dir, meta);
  const { repo, project } = ctx;
  const notes = await syncMerged(ctx); // a dependency may have been merged since
  const owner = meta.session;
  const options = { limit: claimLimit(repo), takeover, client: meta.client };
  const { task, mine } = number ? await claimGiven(project, number, owner, options) : await claimNext(project, parent, owner, options);
  meta.task = task._id;

  let place;
  try {
    const folder = await openFolder(ctx, task);
    place = folder.place;
    notes.push(...folder.notes, ...(await behindNote(place, task.base)));
    if (!task.worktree || !samePath(task.worktree, place)) await record(task, { set: { worktree: place }, note: `Kaam ka folder: ${place}` });
  } catch (e) {
    if (!mine) await releaseTask(task._id, owner).catch(() => {});
    throw e;
  }
  const changes = (await git(place, "status", "--porcelain")).out;
  if (samePath(place, repo.mainRoot)) notes.push("Is task ki branch main folder mein checkout hai, alag worktree mein nahi");

  return [
    `🔒 Task ${mine ? "pehle se aap ke paas hai" : "claim ho gaya"}`,
    `- Task: TB-${task.number} #${task.issue ?? "-"} "${task.title}" [${task.status}]`,
    `- Branch: ${task.branch} (base: ${task.base})`,
    `- Folder: ${place}`,
    ...(changes ? [`- Uncommitted changes (pehle wale agent ki ho sakti hain, mitao nahi):\n${changes}`] : []),
    ...notes.map((n) => `- Note: ${n}`),
    ...(task.description ? [`\n${task.description}`] : []),
    ...(task.checklist?.length ? ["\nChecklist:", ...task.checklist.map((c) => `  ${task.checklist_done?.includes(c) ? "☑" : "☐"} ${c}`)] : []),
    `\n👉 Saara kaam is folder mein karo aur har task-bot tool ko project_dir: "${place}" do. Mukammal ho to finish_task; kaam chhorna ho to release_task.`,
  ].join("\n");
}

async function releaseHandler({ project_dir, task: number }, meta) {
  const task = number ? await byNumber((await openProject(project_dir, meta)).project, number) : (await openTask(project_dir, meta)).task;
  meta.task = task._id;
  if (await releaseTask(task._id, meta.session)) return `🔓 TB-${task.number} chhor diya. Ab doosra agent claim_task ya resume_task se le sakta hai. Commit na kiya hua kaam folder mein hi rehta hai.`;
  if (liveClaim(task)) throw new BotError("CLAIMED", `TB-${task.number} doosre agent ke paas hai, isay sirf wahi chhor sakta hai.`);
  return `ℹ️ TB-${task.number} pehle se khali hai, kisi agent ke paas nahi.`;
}
