// Errors reported by the user's own apps: list, one with its newest reports, and the owner's decision about it.
import { z } from "zod";
import { BotError } from "../../errors.js";
import { incidentSecrets } from "../../incidents/intake.js";
import { changes, detach } from "../../incidents/process.js";
import { shortId } from "../../incidents/tickets.js";
import { AuditLog, Incident, IncidentEvent, Task } from "../../models/index.js";
import { INCIDENT_STATES } from "../../models/incident.js";
import { findPage, iso, LIMITS, objectId, paging, parseParams, projectRefs, scopeOf, text } from "./pulls-common.js";
import { multiline } from "./task-detail-shared.js";
import { requireOwner } from "./users-owner.js";

export const listIncidentsParams = z.strictObject({
  project: objectId.optional(),
  state: z.enum(INCIDENT_STATES).optional(),
  q: z.string().trim().min(1).max(100).regex(/^[^\0]*$/).optional(),
  ...paging,
});
export const incidentParams = z.strictObject({ id: z.string().max(100) });
export const updateIncidentParams = z.strictObject({ id: z.string().max(100), action: z.enum(["resolve", "ignore", "reopen"]) });

const SHOWN = 10;
const notFound = () => new BotError("INCIDENT_NOT_FOUND", "Yeh incident nahi mila.");

const taskRefs = async (ids, project) => {
  const rows = await Task.find({ _id: { $in: ids }, project }, null, LIMITS).select("number title status").lean();
  return new Map(rows.map((t) => [String(t._id), { id: String(t._id), number: t.number, title: text(t.title, 200), status: t.status }]));
};
const list = (values, max) => values.map((v) => text(v, max)).filter(Boolean);

const shape = (i, projects, tasks) => ({
  id: String(i._id), short: shortId(i), project: projects.get(String(i.project)) ?? null,
  type: text(i.type, 60), message: text(i.message, 300), code: text(i.frames[0], 250), environments: list(i.environments, 30),
  state: i.state, resolved_at: iso(i.resolved_at), resolved_how: i.resolved_how ?? null, held: Boolean(i.held_at && !i.task), regressions: i.round,
  count: i.count, first_seen_at: iso(i.first_seen_at), last_seen_at: iso(i.last_seen_at), task: tasks.get(String(i.task)) ?? null,
});

export async function listIncidents({ projects } = {}, params) {
  const p = parseParams(listIncidentsParams, params);
  const project = scopeOf(projects, p.project);
  const words = p.q && new RegExp(p.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const filter = { project, ...(p.state && { state: p.state }), ...(words && { $or: [{ type: words }, { message: words }, { frames: words }] }) };
  const found = await findPage(Incident, filter, { ...p, sort: { last_seen_at: -1, _id: -1 } });
  const [names, tasks] = await Promise.all([projectRefs(found.items.map((i) => i.project)), taskRefs(found.items.map((i) => i.task).filter(Boolean), project)]);
  return { ...found, items: found.items.map((i) => shape(i, names, tasks)), connected: incidentSecrets().length > 0 };
}

// A malformed id, an unknown one and one of another project all give the same error.
async function open(projects, id) {
  const project = scopeOf(projects);
  const incident = objectId.safeParse(id).success && (await Incident.findOne({ _id: id, project }, null, LIMITS).lean());
  if (!incident) throw notFound();
  return { incident, project };
}

export async function getIncident({ projects } = {}, params) {
  const { incident: i, project } = await open(projects, parseParams(incidentParams, params).id);
  const [names, tasks, events] = await Promise.all([
    projectRefs([i.project]), taskRefs([i.task, ...i.previous_tasks].filter(Boolean), project),
    IncidentEvent.find({ incident: i._id }, null, LIMITS).sort({ created_at: -1 }).limit(SHOWN).lean(),
  ]);
  return {
    ...shape(i, names, tasks), frames: list(i.frames, 250), releases: list(i.releases, 100),
    previous_tasks: i.previous_tasks.map((id) => tasks.get(String(id))).filter(Boolean).reverse(),
    reports: events.map((e) => ({
      id: String(e._id), at: iso(e.created_at), environment: text(e.environment, 30), release: text(e.release, 100), route: text(e.route, 200), count: e.count,
      message: multiline(e.message, 2000).text, stack: multiline(e.stack, 8000).text,
    })),
  };
}

const FROM = { resolve: ["open", "ignored"], ignore: ["open", "resolved"], reopen: ["resolved", "ignored"] };

export async function updateIncident({ projects, actor } = {}, params) {
  const { id, action } = parseParams(updateIncidentParams, params);
  const actorId = await requireOwner(actor);
  const { incident } = await open(projects, id);
  const changed = () => new BotError("INCIDENT_CHANGED", "Yeh incident is dauran badal gaya. Page refresh karein.");
  if (!FROM[action].includes(incident.state)) throw changed();
  const task = incident.task && (await Task.findById(incident.task).select("status").lean());
  const set = {
    resolve: () => ({ state: "resolved", resolved_at: new Date(), resolved_how: "owner" }),
    ignore: () => ({ state: "ignored", resolved_at: null, resolved_how: null }),
    reopen: () => ({ state: "open", resolved_at: null, resolved_how: null, ...detach(incident, task) }), // its next report makes a new ticket
  }[action]();
  // Only if it is still what the owner saw: a report may have reopened it meanwhile.
  const done = await Incident.updateOne({ _id: incident._id, state: incident.state, task: incident.task ?? null }, changes(set));
  if (!done.modifiedCount) throw changed();
  await AuditLog.create({ action: `dashboard:incident.${action}:${incident._id}`, ok: true, project: incident.project, ...(incident.task && { task: incident.task }), actor: `dashboard:${actorId}` });
  return { id: String(incident._id), state: set.state };
}
