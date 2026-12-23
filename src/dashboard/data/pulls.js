// GitHub issues and pull requests, as Task Bot recorded them on its tasks. Nothing here asks GitHub.
import { z } from "zod";
import { Task, TaskEvent } from "../../models/index.js";
import { findPage, iso, LIMITS, number, objectId, paging, parseParams, projectRefs, scopeOf, text } from "./pulls-common.js";

const filters = { project: objectId.optional(), q: z.string().trim().min(1).max(100).optional(), number: z.coerce.number().int().min(1).optional(), ...paging };
export const listIssuesParams = z.strictObject({ ...filters, state: z.enum(["open", "closed", "unknown"]).optional() });
export const listPullRequestsParams = z.strictObject({ ...filters, state: z.enum(["open", "closed", "merged", "unknown"]).optional(), draft: z.enum(["true", "false"]).optional() });

const COMMON = "project number title status active agent created_at";
const NEWEST = { created_at: -1, _id: -1 };

// Older records have no state of their own; then the task's status tells what Task Bot saw last.
const IMPLIED = {
  pr_state: { OPEN: { active: true }, CLOSED: { status: "cancelled" }, MERGED: { status: { $in: ["merged", "completed"] } } },
  // Nothing is implied for merged (the issue may stay open) and cancelled (perhaps only the PR was closed).
  issue_state: { OPEN: { active: true }, CLOSED: { status: "completed" } },
};
const matches = (task, rule) => Object.entries(rule).every(([k, v]) => (v.$in ? v.$in.includes(task[k]) : task[k] === v));

function stateOf(task, field) {
  const rules = IMPLIED[field];
  if (task[field] in rules) return { state: task[field].toLowerCase(), state_from: "github" };
  const implied = task[field] == null && Object.keys(rules).find((s) => matches(task, rules[s]));
  return implied ? { state: implied.toLowerCase(), state_from: "task_status" } : { state: "unknown", state_from: null };
}

// The same rules as stateOf, as a query.
function stateFilter(field, state) {
  const rules = IMPLIED[field];
  if (state !== "unknown") return { $or: [{ [field]: state.toUpperCase() }, { [field]: null, ...rules[state.toUpperCase()] }] };
  return { [field]: { $nin: Object.keys(rules) }, $nor: Object.values(rules).map((rule) => ({ [field]: null, ...rule })) };
}

// Only a plain issue or PR page: no login in the address, no query.
function githubLink(url, kind) {
  if (typeof url !== "string" || !URL.canParse(url)) return { number: null, url: null };
  const u = new URL(url);
  const m = u.pathname.match(new RegExp(`^/[\\w.-]+/[\\w.-]+/${kind}/(\\d+)/?$`));
  if (u.protocol !== "https:" || u.username || u.password || !m) return { number: null, url: null };
  return { number: Number(m[1]), url: u.origin + u.pathname };
}

const issueOf = (t) => ({ number: number(t.issue), url: githubLink(t.issue_url, "issues").url, ...stateOf(t, "issue_state") });
const pullOf = (t) => ({
  ...githubLink(t.pr_url, "pull"), ...stateOf(t, "pr_state"), draft: t.pr_draft ?? null,
  review: text(t.review, 40), ci: t.ci?.state ? { state: text(t.ci.state, 40), commit: text(t.ci.sha, 40) } : null,
});

// Time of the last change Task Bot recorded. The task's own updated_at also moves for locks, so it would look too fresh.
async function lastChanges(tasks) {
  const rows = await TaskEvent.aggregate([
    { $match: { task: { $in: tasks.map((t) => t._id) } } },
    { $group: { _id: "$task", at: { $max: "$created_at" } } },
  ]).option(LIMITS);
  return new Map(rows.map((r) => [String(r._id), r.at]));
}

async function list(params, { project, where, select, toItem }) {
  const { q } = params;
  const filter = { project, ...where, ...(q && { title: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } }) };
  const [found, newest] = await Promise.all([
    findPage(Task, filter, { ...params, select: `${COMMON} ${select}`, sort: NEWEST }),
    TaskEvent.findOne({ project }, null, LIMITS).select("created_at").sort({ created_at: -1 }).lean(),
  ]);
  const [names, changed] = await Promise.all([projectRefs(found.items.map((t) => t.project)), lastChanges(found.items)]);
  return {
    ...found,
    items: found.items.map((t) => ({
      ...toItem(t), title: text(t.title, 200), project: names.get(String(t.project)) ?? null,
      task: { id: String(t._id), number: t.number, status: t.status, agent: text(t.agent, 100) },
      recorded_at: iso(changed.get(String(t._id))),
    })),
    live: false, // recorded data, not the current state on GitHub
    last_recorded_at: iso(newest?.created_at), // last change of any task in these projects
  };
}

// One row per task: an issue that two tasks worked on is listed for each.
export async function listIssues({ projects } = {}, params) {
  const p = parseParams(listIssuesParams, params);
  return list(p, {
    project: scopeOf(projects, p.project),
    where: { issue: p.number ?? { $type: "number" }, ...(p.state && stateFilter("issue_state", p.state)) },
    select: "issue issue_url issue_state pr_url pr_draft pr_state review ci",
    toItem: (t) => ({ ...issueOf(t), pull_request: t.pr_url ? pullOf(t) : null }),
  });
}

export async function listPullRequests({ projects } = {}, params) {
  const p = parseParams(listPullRequestsParams, params);
  return list(p, {
    project: scopeOf(projects, p.project),
    where: {
      pr_url: p.number ? { $regex: `/pull/${p.number}/?$` } : { $type: "string", $ne: "" },
      ...(p.state && stateFilter("pr_state", p.state)),
      ...(p.draft && { pr_draft: p.draft === "true" ? true : { $ne: true } }),
    },
    select: "issue issue_url issue_state pr_url pr_draft pr_state review ci branch base",
    toItem: (t) => ({ ...pullOf(t), branch: text(t.branch, 200), base: text(t.base, 200), issue: t.issue ? issueOf(t) : null }),
  });
}
