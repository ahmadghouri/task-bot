// Data of the projects pages: the list, and one project.
import { z } from "zod";
import { BotError } from "../../errors.js";
import { Project, TaskEvent, TestRun } from "../../models/index.js";
import { clean } from "../../reports/text.js";
import { countTasks, iso, parseParams, projectRef, scopeOf, text } from "./overview-shared.js";

const RUNS_READ = 200; // newest check runs looked at for one project
const FIELDS = "key name base_branch test_command protected_branches discord.enabled created_at";

export const projectsParams = z.strictObject({
  page: z.number().int().min(1).max(100_000).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(), // part of the name
});
export const projectParams = z.strictObject({ id: z.string().regex(/^[0-9a-f]{24}$/i, "must be a project id") });

const lastActivity = async (project) => iso((await TaskEvent.findOne({ project }).sort({ created_at: -1 }).select("created_at").lean())?.created_at);

export async function listProjects(scope, params) {
  const ids = scopeOf(scope);
  const { page, pageSize, search } = parseParams(projectsParams, params);
  const filter = { _id: { $in: ids }, ...(search && { name: { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } }) };
  const [rows, total] = await Promise.all([
    Project.find(filter).select(FIELDS).sort({ name: 1, _id: 1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    Project.countDocuments(filter),
  ]);
  const [counts, last] = await Promise.all([countTasks(rows.map((p) => p._id)), Promise.all(rows.map((p) => lastActivity(p._id)))]);
  return {
    items: rows.map((p, i) => ({ ...projectRef(p), base_branch: text(p.base_branch, 200), tasks: counts.byProject.get(String(p._id)), last_activity_at: last[i] })),
    total, page, pageSize, truncated: counts.truncated, // true: the task counts are too low
  };
}

// Newest result of each check of the project's own configuration. Results an agent brought or only reported are left out.
async function recordedChecks(project) {
  const runs = await TestRun.find({ project, source: "project" }).sort({ created_at: -1 }).limit(RUNS_READ).select("check passed created_at").lean();
  const newest = new Map();
  for (const r of runs) {
    const name = r.check ?? "test";
    if (!newest.has(name)) newest.set(name, { name: clean(name, 40), last_run_at: iso(r.created_at), last_passed: r.passed });
  }
  return [...newest.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function getProject(scope, params) {
  const ids = scopeOf(scope);
  const { id } = parseParams(projectParams, params);
  const allowed = ids.find((p) => String(p) === id.toLowerCase());
  const p = allowed && (await Project.findById(allowed).select(FIELDS).lean());
  if (!p) throw new BotError("PROJECT_NOT_FOUND", "Project not found.");
  const [counts, checks, last] = await Promise.all([countTasks([p._id]), recordedChecks(p._id), lastActivity(p._id)]);
  const ref = projectRef(p);
  return {
    ...ref,
    repo_url: ref.repo?.startsWith("github.com/") ? `https://${ref.repo}` : null,
    base_branch: text(p.base_branch, 200),
    protected_branches: (p.protected_branches ?? []).slice(0, 50).map((b) => clean(b, 200)),
    // Names only. The database keeps just the test command; the rest of .taskbot.json is not stored.
    configured_checks: p.test_command ? ["test"] : [],
    recorded_checks: checks,
    discord_enabled: Boolean(p.discord?.enabled),
    tasks: { ...counts.all, truncated: counts.truncated },
    last_activity_at: last,
    created_at: iso(p.created_at),
  };
}
