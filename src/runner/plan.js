// Everything the owner approves, built from the current state of the task and its folder. It is built when a run
// is requested, shown and approved, and again just before the start: a different hash means something changed.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { BotError } from "../errors.js";
import { openDependencies } from "../domain/ready.js";
import { git } from "../exec.js";
import { inspectFiles } from "../git/remove-worktree.js";
import { hasOwnWorktree, isInside, listWorktrees, samePath } from "../git/worktrees.js";
import { Project, Task } from "../models/index.js";
import { currentBranch, resolveRepo } from "../repo.js";
import { projectKey } from "../services/projects.js";
import { allowedProject, checkConfig } from "./available.js";
import { gitState, snapshot } from "./inspect.js";
import { buildPrompt } from "./prompt.js";

const SECRET = /(^|\/)(\.env(\.[^/]*)?|\.npmrc|id_(rsa|ed25519|ecdsa)|[^/]*credentials?[^/]*|[^/]+\.(pem|key|pfx|p12))$/i;
const HARMLESS = /example|sample|template|\.(js|ts|jsx|tsx|md)$/i;

// The task's own worktree, never the main tree, whatever the record or a link says.
async function checkWorktree(task, project, main) {
  const refuse = (why) => new BotError("WORKTREE_REQUIRED", `Runner sirf task ke apne worktree mein chalta hai: ${why}. start_task ko worktree: true ke saath chalao.`);
  if (!hasOwnWorktree(task)) throw refuse("is task ka alag worktree nahi");
  const repo = await resolveRepo(main);
  const origin = await git(repo.root, "remote", "get-url", "origin");
  if (projectKey(origin.ok ? origin.out : "", repo.commonDir) !== project.key) throw new BotError("RUNNER_CONFIG_INVALID", `runner.config.json mein ${project.key} ka path kisi doosre repo ka hai.`);
  const [mainTree, ...linked] = await listWorktrees(repo.root);
  const at = linked.find((w) => w.branch === task.branch && samePath(w.path, task.worktree));
  if (!at || at.missing) throw refuse("folder git mein register nahi ya maujood nahi");
  const dir = fs.realpathSync.native(at.path);
  if (isInside(dir, mainTree.path) || isInside(mainTree.path, dir)) throw refuse("folder main tree ke andar hai");
  if (!fs.lstatSync(path.join(dir, ".git")).isFile()) throw refuse(".git file theek nahi");
  const own = await resolveRepo(dir);
  if (!samePath(own.root, dir) || !samePath(own.commonDir, repo.commonDir) || (await currentBranch(own)) !== task.branch) throw refuse("folder mein task ki branch nahi");
  return { dir, commonDir: own.commonDir };
}

export async function buildPlan({ task: taskId, project: projectId }, deps) {
  const config = await deps.loadRunnerConfig();
  const limits = checkConfig(config);
  const [task, project] = await Promise.all([Task.findById(taskId).lean(), Project.findById(projectId).lean()]);
  if (!task || !project) throw new BotError("NO_TASK", "Task ka record nahi mila.");
  const allowed = allowedProject(config, project.key);
  if (!["in_progress", "testing_failed"].includes(task.status)) throw new BotError("TASK_NOT_READY", `TB-${task.number} '${task.status}' hai. Runner sirf chalte (in_progress) task par kaam karta hai.`);

  const waiting = openDependencies(task, await Task.find({ _id: { $in: task.depends_on || [] } }).select("number status").lean());
  if (waiting.length) throw new BotError("DEPENDENCY_OPEN", `TB-${task.number} abhi in ka intezar karta hai: ${waiting.map((d) => (d.missing ? "ek task jo ab record mein nahi" : `TB-${d.number} (${d.status})`)).join(", ")}.`);

  const { dir, commonDir } = await checkWorktree(task, project, allowed.path);
  const { dirty, hidden } = await inspectFiles(dir);
  if (dirty.length || hidden.length) throw new BotError("DIRTY_TREE", `Worktree mein uncommitted changes hain. Pehle commit karo, taake run ki tabdeeliyan alag nazar aayein:\n${[...dirty, ...hidden].slice(0, 20).join("\n")}`);
  const head = await git(dir, "rev-parse", "HEAD");
  if (!head.ok) throw new BotError("GIT_FAILED", `HEAD maloom nahi hua:\n${head.out}`);
  const before = await snapshot(dir);
  if (before.outside.length) throw new BotError("LINK_OUTSIDE", `Worktree mein aise links hain jo bahar jate hain, agent un se bahar ki files badal sakta hai. Pehle hatao:\n${before.outside.slice(0, 20).join("\n")}`);

  const { command, args } = await buildSafely(deps, config, { cwd: dir, limits });
  const plan = {
    project: project.key, task: String(task._id), number: task.number, title: task.title, task_version: task.version,
    worktree: dir, head: head.out, prompt: buildPrompt(task), command, args, limits,
    secrets: [...before.files.keys()].filter((f) => !/(^|\/)node_modules\//.test(f) && SECRET.test(f) && !HARMLESS.test(f)).sort(),
  };
  return { ...plan, hash: createHash("sha256").update(JSON.stringify(plan)).digest("hex"), before, git: gitState(dir, commonDir) };
}

async function buildSafely({ buildCommand }, config, options) {
  const { command, args } = await buildCommand(config, options);
  if (!path.isAbsolute(command || "") || !Array.isArray(args) || args.some((a) => typeof a !== "string")) throw new BotError("RUNNER_CONFIG_INVALID", "Agent ka command poora path hona chahiye.");
  return { command, args };
}
