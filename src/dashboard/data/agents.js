// What coding agents did through Task Bot: calls and the tasks they touched.
// There is no duration here on purpose: calls do not measure working hours, and elapsed task time belongs to analytics.
import { z } from "zod";
import { AgentSession, AuditLog, Project, Task } from "../../models/index.js";
import { clean } from "../../reports/text.js";
import { dateParam, pageParams, parseParams, publicRange, QUERY_MS, rangeOf, scopeOf } from "./analytics-range.js";

export const MAX_CALLS = 100_000; // newest calls read for one page
const RECENT_TASKS = 5;

const filters = { project: z.string().regex(/^[a-f\d]{24}$/i).optional(), from: dateParam.optional(), to: dateParam.optional() };
export const listAgentsParams = z.strictObject({ ...filters, ...pageParams });
export const listAgentSessionsParams = z.strictObject({ ...filters, agent: z.string().trim().min(1).max(60).optional(), ...pageParams });

// Narrows the allowed projects, never widens them: a project the caller may not see gives nothing, like an unknown one.
const narrow = (allowed, wanted) => (wanted ? { $in: allowed.$in.filter((id) => String(id) === wanted.toLowerCase()) } : allowed);

const agentName = (client) => clean(client || "unknown", 60);
const newestFirst = (a, b) => b.last - a.last || (a.id < b.id ? -1 : 1);

// Counted from the call log, not from agent_sessions: one session can work in several projects, and its own
// record only remembers the last one, which the caller may not be allowed to see.
async function readSessions(project, period) {
  const rows = await AuditLog.aggregate([
    { $match: { project, created_at: { $gte: period.start, $lt: period.end }, session: { $type: "string" } } },
    { $sort: { created_at: -1 } },
    { $limit: MAX_CALLS + 1 },
    { $group: {
      _id: "$session", calls: { $sum: 1 }, failed: { $sum: { $cond: ["$ok", 0, 1] } },
      first: { $min: "$created_at" }, last: { $max: "$created_at" }, tasks: { $addToSet: "$task" }, projects: { $addToSet: "$project" },
    } },
  ]).option({ maxTimeMS: QUERY_MS });
  const found = await AgentSession.find({ _id: { $in: rows.map((r) => r._id) } }).select("client").maxTimeMS(QUERY_MS).lean();
  const client = new Map(found.map((s) => [s._id, s.client]));
  return {
    sessions: rows.map(({ _id, ...r }) => ({ ...r, id: _id, agent: agentName(client.get(_id)), tasks: r.tasks.filter(Boolean) })),
    truncated: rows.reduce((n, r) => n + r.calls, 0) > MAX_CALLS,
  };
}

const pageOf = (all, { page, pageSize }) => ({ rows: all.slice((page - 1) * pageSize, page * pageSize), total: all.length, page, pageSize });

function byAgent(sessions) {
  const out = new Map();
  for (const s of sessions) {
    const a = out.get(s.agent) || { id: s.agent, sessions: 0, calls: 0, failed: 0, last: s.last, tasks: new Set() };
    a.sessions++;
    a.calls += s.calls;
    a.failed += s.failed;
    if (s.last > a.last) a.last = s.last;
    for (const t of s.tasks) a.tasks.add(String(t));
    out.set(s.agent, a);
  }
  return [...out.values()].sort(newestFirst);
}

export async function listAgents(caller, input) {
  const allowed = scopeOf(caller);
  const params = parseParams(listAgentsParams, input);
  const project = narrow(allowed, params.project);
  const period = rangeOf(params);
  const { sessions, truncated } = await readSessions(project, period);
  const { rows, ...page } = pageOf(byAgent(sessions), params);
  return {
    items: rows.map((a) => ({
      agent: a.id, sessions: a.sessions, tasks: a.tasks.size, tool_calls: a.calls, failed_calls: a.failed, last_seen_at: a.last.toISOString(),
    })),
    ...page, range: publicRange(period), token_usage: null, truncated,
  };
}

export async function listAgentSessions(caller, input) {
  const allowed = scopeOf(caller);
  const params = parseParams(listAgentSessionsParams, input);
  const project = narrow(allowed, params.project);
  const period = rangeOf(params);
  const { sessions, truncated } = await readSessions(project, period);
  const wanted = params.agent && agentName(params.agent);
  const { rows, ...page } = pageOf(sessions.filter((s) => !wanted || s.agent === wanted).sort(newestFirst), params);

  const [ended, projects, tasks] = await Promise.all([
    // The end of a session that moved on to a hidden project is not shown.
    AgentSession.find({ _id: { $in: rows.map((s) => s.id) }, project: allowed }).select("ended_at").maxTimeMS(QUERY_MS).lean(),
    Project.find({ $and: [{ _id: project }, { _id: { $in: rows.flatMap((s) => s.projects) } }] }).select("name").sort({ name: 1, _id: 1 }).maxTimeMS(QUERY_MS).lean(),
    Promise.all(rows.map((s) => Task.find({ _id: { $in: s.tasks }, project }).select("project number title status").sort({ updated_at: -1, _id: 1 }).limit(RECENT_TASKS).maxTimeMS(QUERY_MS).lean())),
  ]);
  const endOf = new Map(ended.map((s) => [s._id, s.ended_at]));
  return {
    items: rows.map((s, i) => ({
      id: s.id, agent: s.agent,
      projects: projects.filter((p) => s.projects.some((id) => id.equals(p._id))).map((p) => ({ id: String(p._id), name: clean(p.name, 100) })),
      tasks: s.tasks.length,
      recent_tasks: tasks[i].map((t) => ({ id: String(t._id), project_id: String(t.project), number: t.number, title: clean(t.title, 200), status: t.status })),
      tool_calls: s.calls, failed_calls: s.failed,
      first_call_at: s.first.toISOString(), last_seen_at: s.last.toISOString(), ended_at: endOf.get(s.id)?.toISOString() ?? null,
    })),
    ...page, range: publicRange(period), token_usage: null, truncated,
  };
}
