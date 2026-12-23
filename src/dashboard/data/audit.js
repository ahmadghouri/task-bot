// The audit log of every project, for owners only.
import { z } from "zod";
import { BotError } from "../../errors.js";
import { AgentSession, AuditLog, Project, Task, User } from "../../models/index.js";
import { clean } from "../../reports/text.js";
import { parseParams, requireOwner } from "./users-owner.js";

export const MAX_ENTRIES = 10_000; // how far back one filter can be paged
const MAX_MS = 5000;
const date = z.iso.datetime({ offset: true }).transform((s) => new Date(s));

export const listAuditParams = z.strictObject({
  page: z.number().int().min(1).max(MAX_ENTRIES).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
  action: z.string().trim().min(1).max(200).optional(), // the start of the action
  ok: z.boolean().optional(),
  actor: z.string().trim().min(1).max(200).optional(), // "agent", or exactly "discord:<id>", "dashboard:<id>"
  project: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  from: date.optional(), // included
  to: date.optional(), // not included
}).refine((p) => !p.from || !p.to || p.from < p.to, { path: ["from", "to"] });

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function toFilter({ action, ok, actor, project, from, to }) {
  return {
    ...(project && { project }),
    ...((from || to) && { created_at: { ...(from && { $gte: from }), ...(to && { $lt: to }) } }),
    ...(action && { action: new RegExp(`^${escapeRegex(action)}`) }),
    ...(ok !== undefined && { ok }),
    ...(actor === "agent" ? { actor: null, session: { $type: "string" } } : actor && { actor }),
  };
}

const TARGET = /^dashboard:user\..*:([a-f\d]{24})$/; // written by updateUser
const DASHBOARD_USER = /^dashboard:([a-f\d]{24})$/;
const pick = (rows, get) => [...new Set(rows.map(get).filter(Boolean).map(String))];
const byId = async (query) => new Map((await query.lean()).map((d) => [String(d._id), d]));

// The names behind the ids of one page.
async function findNames(rows) {
  const users = pick(rows.flatMap((r) => [r.actor?.match(DASHBOARD_USER)?.[1], r.action.match(TARGET)?.[1]]), (id) => id);
  const [projects, tasks, agents, people] = await Promise.all([
    byId(Project.find({ _id: { $in: pick(rows, (r) => r.project) } }).select("name")),
    byId(Task.find({ _id: { $in: pick(rows, (r) => r.task) } }).select("number title")),
    byId(AgentSession.find({ _id: { $in: pick(rows, (r) => r.session) } }).select("client")),
    byId(User.find({ _id: { $in: users } }).select("email")),
  ]);
  return { projects, tasks, agents, people };
}

function whoAsked(row, { agents, people }) {
  if (row.actor) {
    const [type, ...rest] = row.actor.split(":");
    const id = rest.join(":");
    return { type: clean(type, 30), id: clean(id, 100) || null, name: type === "dashboard" ? people.get(id)?.email ?? null : null };
  }
  return row.session ? { type: "agent", id: null, name: clean(agents.get(row.session)?.client, 60) || null } : { type: "unknown", id: null, name: null };
}

function toItem(row, names) {
  const project = names.projects.get(String(row.project));
  const task = names.tasks.get(String(row.task));
  const target = row.action.match(TARGET)?.[1];
  return {
    id: String(row._id), at: row.created_at?.toISOString() ?? null,
    action: clean(row.action, 200), ok: row.ok, code: clean(row.code, 100) || null, duration_ms: row.duration_ms ?? null,
    actor: whoAsked(row, names),
    target: target ? { id: target, email: names.people.get(target)?.email ?? null } : null,
    project: row.project ? { id: String(row.project), name: project ? clean(project.name, 100) : null } : null,
    task: row.task ? { id: String(row.task), number: task?.number ?? null, title: task ? clean(task.title, 200) : null } : null,
  };
}

// Newest first. truncated: more than MAX_ENTRIES match; total stops there and the older ones need a date filter.
export async function listAudit({ actor } = {}, params) {
  const p = parseParams(listAuditParams, params);
  await requireOwner(actor);
  const { page, pageSize } = p;
  const filter = toFilter(p);
  const skip = (page - 1) * pageSize;
  const limit = Math.min(pageSize, MAX_ENTRIES - skip);
  try {
    const [rows, found] = await Promise.all([
      limit > 0 ? AuditLog.find(filter).select("action ok code project task session actor duration_ms created_at").sort({ created_at: -1 }).skip(skip).limit(limit).maxTimeMS(MAX_MS).lean() : [],
      AuditLog.countDocuments(filter, { limit: MAX_ENTRIES + 1, maxTimeMS: MAX_MS }),
    ]);
    const names = await findNames(rows);
    return { items: rows.map((r) => toItem(r, names)), total: Math.min(found, MAX_ENTRIES), page, pageSize, truncated: found > MAX_ENTRIES };
  } catch (e) {
    if (e?.code === 50) throw new BotError("QUERY_TOO_SLOW", "Yeh filter bohat zyada records dekh raha hai. Tareekh ya project chuno.");
    throw e;
  }
}
