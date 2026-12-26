// Works through stored reports: counts each one exactly once and gives a new or returned error its ticket.
import { inTransaction, isDuplicateKey } from "../db/connection.js";
import { isActive } from "../domain/status.js";
import { Incident, IncidentEvent, IncidentState, Task } from "../models/index.js";
import { redact } from "../redact.js";
import { retryDelay } from "../services/notifications.js";
import { workQueue } from "../webhooks/queue.js";
import { fingerprintOf, ownFrames, publicMessage } from "./clean.js";
import { sendSummaries } from "./summary.js";
import { stateOf, ticketFor } from "./tickets.js";

const DAY = 24 * 3600_000;
const CLAIM_MS = 3 * 60_000; // after a crash the report is free again once this is over
const MAX_ATTEMPTS = 20; // about half a day
const EXAMPLES = 10; // reports kept per incident
const LEAVE_MS = 15 * 60_000; // older ones stay a little longer than a signature is valid, so a replay is still noticed
const MAX_LIST = 20;
const KEEP_QUIET = 90 * DAY; // an incident without a ticket
export const MAX_WITHOUT_TICKET = 2000; // per project
// A merged fix is not running yet. Reports of the old version are no regression.
const DEPLOY_MS = DAY; // when the app sends no release
const SAME_RELEASE_MS = 7 * DAY; // when it sends one that was seen before the fix

const claim = () =>
  IncidentEvent.findOneAndUpdate(
    { status: "received", next_attempt_at: { $lte: new Date() } },
    { $set: { next_attempt_at: new Date(Date.now() + CLAIM_MS) }, $inc: { attempts: 1 } },
    { sort: { next_attempt_at: 1 }, returnDocument: "after" }
  ).lean();

export function isBack(incident, { created_at, release }) {
  const since = created_at - incident.resolved_at;
  if (since <= 0) return false;
  if (incident.resolved_how === "owner") return true;
  if (!release) return since > DEPLOY_MS;
  return !incident.releases.includes(release) || since > SAME_RELEASE_MS;
}

const needsTicket = (incident) => incident.state === "open" && !incident.task;
const isFixed = (task) => ["merged", "completed"].includes(task?.status);
const fixedAt = (task) => ({ state: "resolved", resolved_at: task.merged_at ?? task.updated_at, resolved_how: "merged" });
const add = (list, value) => (!value || list.includes(value) ? list : [...list, value].slice(-MAX_LIST));

// The next ticket replaces the current one, unless that is still being worked on.
export const detach = (incident, task) =>
  incident.task && !(task && isActive(task.status)) ? { task: null, previous_tasks: [...incident.previous_tasks, incident.task].slice(-MAX_LIST), round: incident.round + 1 } : {};

// null clears a field
export const changes = (fields) => {
  const entries = Object.entries(fields);
  const unset = entries.filter(([, v]) => v === null).map(([k]) => [k, 1]);
  return { $set: Object.fromEntries(entries.filter(([, v]) => v !== null)), ...(unset.length && { $unset: Object.fromEntries(unset) }) };
};

// The report and its incident change together, so a crash can neither lose nor repeat a count.
// -> the incident, or null when the report must be dropped
const count = (id) => inTransaction(async (session) => {
  const ev = await IncidentEvent.findById(id).session(session).lean();
  if (ev.incident) return Incident.findById(ev.incident).session(session).lean(); // counted before a crash

  const frames = ownFrames(ev.stack);
  const message = publicMessage(ev.message);
  const fingerprint = fingerprintOf(ev.project, { type: ev.type, message, frames });
  let known = await Incident.findOne({ project: ev.project, fingerprint }).session(session).lean();
  if (!known && (await Incident.countDocuments({ project: ev.project, expires_at: { $exists: true } }, { limit: MAX_WITHOUT_TICKET }).session(session)) >= MAX_WITHOUT_TICKET) return null;

  const now = new Date();
  known ??= { environments: [], releases: [], previous_tasks: [], round: 0, state: "open", count: 0, isNew: true };
  const task = known.task && (await Task.findById(known.task).session(session).lean());
  const set = {};
  if (known.state === "open" && isFixed(task)) Object.assign(set, fixedAt(task));
  if ((set.state ?? known.state) === "resolved" && isBack({ ...known, ...set }, ev))
    Object.assign(set, { state: "open", resolved_at: null, resolved_how: null }, detach(known, task));
  Object.assign(set, {
    type: ev.type, message, frames: frames.map((f) => `${f.file}:${f.line}`), last_seen_at: known.last_seen_at > ev.created_at ? known.last_seen_at : ev.created_at,
    environments: add(known.environments, ev.environment), releases: add(known.releases, ev.release), count: known.count + ev.count,
    ...(!("task" in set ? set.task : known.task) && { expires_at: new Date(+now + KEEP_QUIET) }),
  });
  const incident = known.isNew
    ? (await Incident.create([{ ...set, project: ev.project, fingerprint, first_seen_at: ev.created_at }], { session }))[0].toObject()
    : await Incident.findOneAndUpdate({ _id: known._id }, changes(set), { session, returnDocument: "after", runValidators: true }).lean();
  // A repeat is finished with this one write; a report that needs a ticket stays in the queue until it has one.
  await IncidentEvent.updateOne({ _id: id }, { $set: { incident: incident._id, ...(!needsTicket(incident) && { status: "processed" }) }, $unset: { last_error: 1 } }, { session });
  return incident;
});

async function countOnce(id) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await count(id);
    } catch (e) {
      if (!isDuplicateKey(e) || attempt === 5) throw e; // another process has just made the same incident
    }
  }
}

// Only the newest examples stay, however often an error repeats.
async function trim(incident) {
  const old = await IncidentEvent.find({ incident, status: "processed" }).sort({ created_at: -1 }).skip(EXAMPLES).limit(200).select("_id").lean();
  const soon = new Date(Date.now() + LEAVE_MS);
  if (old.length) await IncidentEvent.updateMany({ _id: { $in: old.map((e) => e._id) }, expires_at: { $gt: soon } }, { $set: { expires_at: soon } });
}

async function handle(ev) {
  try {
    const incident = await countOnce(ev._id);
    if (!incident) {
      const state = await stateOf(ev.project);
      await IncidentEvent.updateOne({ _id: ev._id }, { $set: { status: "dropped", expires_at: new Date(Date.now() + LEAVE_MS) } });
      await IncidentState.updateOne({ _id: state._id }, [{ $set: { dropped: { $add: ["$dropped", 1] }, held_since: { $ifNull: ["$held_since", "$$NOW"] } } }], { updatePipeline: true });
      return;
    }
    if (needsTicket(incident)) await ticketFor(incident, { patient: ev.attempts <= 5 });
    await IncidentEvent.updateOne({ _id: ev._id, status: "received" }, { $set: { status: "processed" }, $unset: { last_error: 1 } });
    await trim(incident._id);
  } catch (e) {
    const next = ev.attempts >= MAX_ATTEMPTS ? { status: "failed" } : { next_attempt_at: new Date(Date.now() + retryDelay(ev.attempts - 1)) };
    await IncidentEvent.updateOne({ _id: ev._id, status: "received" }, { $set: { last_error: redact(`${e.code || e.name}: ${e.message}`).slice(0, 500), ...next } });
  }
}

export const incidentQueue = () => workQueue("incidents", claim, handle);

// The dashboard then shows a fixed error as resolved without waiting for its next report.
export async function resolveFixed() {
  const open = await Incident.find({ task: { $type: "objectId" }, state: "open" }).select("task").sort({ ticket_at: -1 }).limit(1000).lean();
  const tasks = await Task.find({ _id: { $in: open.map((i) => i.task) }, status: { $in: ["merged", "completed"] } }).select("status merged_at updated_at").lean();
  for (const t of tasks) await Incident.updateMany({ task: t._id, state: "open" }, { $set: fixedAt(t) });
}

// A problem here must not hold up the other jobs of the server.
export async function incidentRound() {
  try {
    await resolveFixed();
    await sendSummaries();
  } catch (e) {
    console.error(`[task-bot] incidents: ${redact(e.message)}`);
  }
}
