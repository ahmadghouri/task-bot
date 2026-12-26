import fs from "node:fs";
import path from "node:path";
import { ciRequired } from "../ci/config.js";
import { connectDb, isDuplicateKey } from "../db/connection.js";
import { webhookOf } from "../discord.js";
import { BotError } from "../errors.js";
import { git } from "../exec.js";
import { Project } from "../models/index.js";
import { redact } from "../redact.js";
import { projectConfig, resolveRepo } from "../repo.js";
import { recoverStuckTasks } from "./recovery.js";

// Same GitHub repo = same project, whichever clone or worktree is used. Credentials in the URL are dropped.
export function projectKey(origin, commonDir) {
  const m = origin.match(/^(?:[a-z+]+:\/\/)(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.+)$/i) || origin.match(/^(?:[^@/\\]+@)([^:/\\]+):(.+)$/);
  if (m) return `${m[1].replace(/^ssh\.github\.com$/i, "github.com")}/${m[2]}`.replace(/\/+$/, "").replace(/\.git$/i, "").toLowerCase();
  return `local:${(origin || commonDir).replace(/\\/g, "/")}`;
}

export const legacyFile = (repo) => path.join(repo.commonDir, "taskbot-state.json");

export async function loadProject(repo) {
  await connectDb();
  const origin = await git(repo.root, "remote", "get-url", "origin");
  const key = projectKey(origin.ok ? origin.out : "", repo.commonDir);
  const raw = projectConfig(repo);
  const test = raw.checks?.test || raw.test_command;
  const cfg = { ...raw, test_command: typeof test === "string" ? test : undefined };
  const name = key.split("/").pop() || key;
  const set = { name, "discord.enabled": Boolean(webhookOf(name)) };
  const unset = {};
  for (const f of ["base_branch", "test_command", "protected_branches"]) cfg[f] ? (set[f] = redact(cfg[f])) : (unset[f] = 1);
  try {
    set.ci_required = ciRequired(raw);
  } catch {
    set.ci_required = []; // a mistake must not switch the rule off; finish_task and ci_status explain it
  }
  if (!set.ci_required) {
    delete set.ci_required;
    unset.ci_required = 1;
  }
  const upsert = () => Project.findOneAndUpdate(
    { key }, { $set: set, $unset: unset, $addToSet: { paths: repo.mainRoot } }, { upsert: true, returnDocument: "after", runValidators: true }
  ).lean();
  return upsert().catch((e) => (isDuplicateKey(e) ? upsert() : Promise.reject(e)));
}

// Entry point of every tool. `meta` tells the audit log which project was used.
export async function openProject(projectDir, meta) {
  const repo = await resolveRepo(projectDir);
  const project = await loadProject(repo);
  meta.project = project._id;
  if (!project.legacy_imported_at && fs.existsSync(legacyFile(repo)))
    throw new BotError("MIGRATION_NEEDED", `Is project ka purana task record MongoDB mein nahi gaya. Pehle task-bot folder mein chalao:\nnpm run migrate -- "${repo.root}"          (sirf dikhata hai)\nnpm run migrate -- "${repo.root}" --apply`);
  await recoverStuckTasks(project._id);
  return { repo, project };
}
