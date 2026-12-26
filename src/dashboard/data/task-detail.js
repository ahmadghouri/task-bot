// Main facts of one task, with its external errors and Discord state. The lists are in task-detail-lists.js.
import { z } from "zod";
import { mergeBlocker } from "../../domain/pull-request.js";
import { isActive } from "../../domain/status.js";
import { Operation, Project } from "../../models/index.js";
import { blockedReason, statesAt } from "../../repositories/events.js";
import { teamDetail } from "./task-detail-team.js";
import { linkedTasks, notifications } from "./task-detail-related.js";
import { bool, idParam, iso, MAX_MS, multiline, num, ofTask, openTask, span, text, webUrl } from "./task-detail-shared.js";

export { taskHistory, taskHistoryParams, taskMemory, taskMemoryParams, taskTestRuns, taskTestRunsParams } from "./task-detail-lists.js";

export const taskDetailParams = z.strictObject({ id: idParam });

const FIELDS = "project number title description checklist checklist_done kind priority labels agent status active issue issue_url issue_state branch base " +
  "pr_url pr_draft pr_state tests_verified review ci team reopened parent depends_on created_at updated_at started_at finished_at merged_at completed_at";
const MAX_TEXT = 20_000;
const MAX_ITEMS = 100;
const MAX_ERRORS = 20;
const ALWAYS = new Date("9999-01-01"); // the whole history

const list = (v) => (Array.isArray(v) ? v.slice(0, 20) : []);
const texts = (list, max) => (Array.isArray(list) ? list.slice(0, MAX_ITEMS).map((v) => text(v, max)).filter(Boolean) : []);

// done[i] belongs to items[i]; null when progress was never recorded.
// Compared as stored: two texts can look the same once they are cut or redacted.
function checklistOf({ checklist, checklist_done }) {
  const all = Array.isArray(checklist) ? checklist : [];
  const ticked = Array.isArray(checklist_done) ? new Set(checklist_done) : null;
  const rows = all.slice(0, MAX_ITEMS).map((v) => ({ item: text(v, 500), done: ticked?.has(v) })).filter((r) => r.item);
  return { checklist: rows.map((r) => r.item), checklist_done: ticked && rows.map((r) => r.done), checklist_truncated: all.length > MAX_ITEMS };
}

// Same rule as the reports: work ends at the last review, else at the merge.
function durations(t, state, now) {
  const running = isActive(t.status) && t.status !== "review";
  const since = state?.since ?? null;
  const end = running ? now : t.status === "cancelled" ? since : state?.review_at || t.merged_at || since;
  return {
    development_ms: span(t.started_at || t.created_at, end),
    development_running: running,
    status_since: iso(since),
    status_ms: isActive(t.status) ? span(since, now) : null, // a closed status does not run
  };
}

async function findErrors(task) {
  // status is in the filter so that the { project, status } index is used.
  const rows = await Operation.find({ ...ofTask(task), status: { $in: ["failed", "pending"] } })
    .select("type status attempts last_error updated_at").sort({ updated_at: -1, _id: -1 }).limit(MAX_ERRORS + 1).maxTimeMS(MAX_MS).lean();
  return {
    items: rows.slice(0, MAX_ERRORS).map((o) => ({
      id: String(o._id), type: text(o.type, 60), status: o.status, attempts: num(o.attempts), error: text(o.last_error, 1000), at: iso(o.updated_at),
    })),
    truncated: rows.length > MAX_ERRORS,
  };
}

export async function taskDetail(access, params) {
  const { task: t } = await openTask(access, taskDetailParams, params, FIELDS);
  const now = new Date();
  const [project, states, errors, discord, links, team] = await Promise.all([
    Project.findById(t.project).select("name key ci_required").maxTimeMS(MAX_MS).lean(), statesAt([t._id], ALWAYS), findErrors(t), notifications(t), linkedTasks(t, access.projects), teamDetail(t, access.projects),
  ]);
  const state = states.get(String(t._id));
  const blocked = t.status === "blocked" && state ? await blockedReason(t._id, state.seq, ALWAYS) : null;
  const description = multiline(t.description, MAX_TEXT);
  const pr = webUrl(t.pr_url);
  return {
    id: String(t._id),
    number: num(t.number),
    title: text(t.title, 200),
    // A "local:" key is a folder, so it is never shown.
    project: { id: String(t.project), name: text(project?.name, 100), repository: project?.key?.startsWith("local:") ? null : text(project?.key, 200) },
    description: description.text,
    description_truncated: description.truncated,
    ...checklistOf(t), // checklist, checklist_done, checklist_truncated
    labels: texts(t.labels, 100),
    type: text(t.kind, 40),
    priority: text(t.priority, 40),
    agent: text(t.agent, 100),
    status: text(t.status, 40),
    active: Boolean(t.active),
    blocked_reason: text(blocked, 5000),
    issue: num(t.issue) === null ? null : { number: t.issue, url: webUrl(t.issue_url), state: text(t.issue_state, 40) },
    branch: text(t.branch, 250),
    base: text(t.base, 250),
    pr: t.pr_url ? { number: num(Number(pr?.match(/\/pull\/(\d+)/)?.[1] ?? NaN)), url: pr, draft: bool(t.pr_draft), state: text(t.pr_state, 40) } : null,
    review: text(t.review, 40),
    ci: text(t.ci?.state, 40) && { state: text(t.ci.state, 40), sha: text(t.ci.sha, 64) },
    ci_checks: {
      required: Boolean(project?.ci_required), // require_ci in .taskbot.json
      waiting: mergeBlocker(t, project),
      failed: list(t.ci?.failed).map((c) => ({ name: text(c?.name, 200), url: webUrl(c?.url) })).filter((c) => c.name),
      missing: texts(t.ci?.missing, 200),
    },
    tests_verified: bool(t.tests_verified),
    reopened: num(t.reopened) ?? 0,
    created_at: iso(t.created_at),
    updated_at: iso(t.updated_at),
    started_at: iso(t.started_at),
    finished_at: iso(t.finished_at), // PR published
    merged_at: iso(t.merged_at),
    completed_at: iso(t.completed_at),
    durations: durations(t, state, now),
    ...links, // parent, depends_on, subtasks
    team, // null without start_team
    operation_errors: errors,
    notifications: discord,
    token_usage: null, // Task Bot does not record it
  };
}
