// What the projects learned from their tasks. Only owners see, edit and archive it.
import { z } from "zod";
import { inTransaction, isDuplicateKey } from "../../db/connection.js";
import { lessonKey, LESSON_KINDS, LESSON_STATUSES, MAX_ACTIVE, MAX_HISTORY, MAX_LESSON, wordsIn } from "../../domain/lessons.js";
import { BotError } from "../../errors.js";
import { AuditLog, Lesson, LessonEvidence, Project, Task, User } from "../../models/index.js";
import { clean } from "../../reports/text.js";
import { checkText, lessonText } from "../../services/lessons.js";
import { parseParams, requireOwner } from "./users-owner.js";

const MAX_ROWS = 10_000;
const LIMITS = { maxTimeMS: 5000 };
const SHOWN_EVIDENCE = 50;
const FIELDS = "project number kind text status repeats last_seen_at revision";
const SORTS = { recent: { last_seen_at: -1, _id: -1 }, repeated: { repeats: -1, last_seen_at: -1, _id: -1 } };
const id = z.string().regex(/^[a-f\d]{24}$/i).toLowerCase();

export const listLessonsParams = z.strictObject({
  project: id.optional(),
  status: z.enum(LESSON_STATUSES).optional(),
  kind: z.enum(LESSON_KINDS).optional(),
  q: z.string().trim().min(1).max(100).regex(/^[^\0]*$/).optional(), // part of the text or of a file name, or "L12"
  sort: z.enum(Object.keys(SORTS)).default("recent"),
  page: z.number().int().min(1).max(MAX_ROWS).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});
export const updateLessonParams = z.strictObject({
  id,
  revision: z.number().int().min(0), // as the page showed it: a change somebody else made meanwhile is not overwritten
  text: z.string().trim().min(1).max(MAX_LESSON).optional(),
  status: z.enum(LESSON_STATUSES).optional(),
}).refine((p) => p.text !== undefined || p.status, { path: ["text|status"] });

const iso = (d) => d?.toISOString() ?? null;
const item = (l, names) => ({
  id: String(l._id), number: l.number, kind: l.kind, text: clean(l.text, MAX_LESSON), status: l.status,
  project: { id: String(l.project), name: names.get(String(l.project)) ?? null },
  repeats: l.repeats, lastSeenAt: iso(l.last_seen_at), revision: l.revision,
});
const namesOf = async (ids) => new Map((await Project.find({ _id: { $in: ids } }).select("name").lean()).map((p) => [String(p._id), clean(p.name, 100)]));

function search(q) {
  const part = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const number = q.match(/^L(\d{1,9})$/i)?.[1];
  return { $or: [{ text: part }, { files: part }, ...(number ? [{ number: Number(number) }] : [])] };
}

export async function listLessons({ projects = [], actor } = {}, params) {
  const p = parseParams(listLessonsParams, params);
  await requireOwner(actor);
  const allowed = p.project ? projects.filter((x) => String(x) === p.project) : projects;
  const filter = { project: { $in: allowed }, ...(p.status && { status: p.status }), ...(p.kind && { kind: p.kind }), ...(p.q && search(p.q)) };
  const skip = (p.page - 1) * p.pageSize;
  const [rows, found, names] = await Promise.all([
    skip >= MAX_ROWS ? [] : Lesson.find(filter).select(FIELDS).sort(SORTS[p.sort]).skip(skip).limit(Math.min(p.pageSize, MAX_ROWS - skip)).setOptions(LIMITS).lean(),
    Lesson.countDocuments(filter, { limit: MAX_ROWS + 1, ...LIMITS }),
    namesOf(allowed),
  ]);
  return { items: rows.map((l) => item(l, names)), total: Math.min(found, MAX_ROWS), page: p.page, pageSize: p.pageSize, truncated: found > MAX_ROWS };
}

async function find(projects, lessonId, session = null) {
  const lesson = await Lesson.findOne({ _id: lessonId, project: { $in: projects } }).session(session).lean();
  if (!lesson) throw new BotError("LESSON_NOT_FOUND", "Yeh sabaq nahi mila.");
  return lesson;
}

async function detail(l) {
  const [names, evidence, total] = await Promise.all([
    namesOf([l.project]),
    LessonEvidence.find({ lesson: l._id }).sort({ created_at: -1, _id: -1 }).limit(SHOWN_EVIDENCE).lean(),
    LessonEvidence.countDocuments({ lesson: l._id }),
  ]);
  const editors = l.history.map((h) => h.by.match(/^dashboard:([a-f\d]{24})$/)?.[1]).filter(Boolean);
  const [tasks, users] = await Promise.all([
    Task.find({ _id: { $in: evidence.map((e) => e.task) } }).select("number title").lean(),
    User.find({ _id: { $in: editors } }).select("email").lean(),
  ]);
  const taskOf = new Map(tasks.map((t) => [String(t._id), { id: String(t._id), number: t.number, title: clean(t.title, 200) }]));
  const emailOf = new Map(users.map((u) => [`dashboard:${u._id}`, u.email]));
  return {
    ...item(l, names),
    files: l.files.map((f) => clean(f, 200)), taskKinds: l.task_kinds, createdAt: iso(l.created_at),
    evidence: evidence.map((e) => ({ id: String(e._id), source: e.source, note: clean(e.note, 300) || null, agent: clean(e.agent, 100) || null, commit: e.commit ?? null, at: iso(e.created_at), withdrawn: Boolean(e.withdrawn_at), task: taskOf.get(String(e.task)) ?? null })),
    evidenceTotal: total,
    history: l.history.toReversed().map((h) => ({ at: iso(h.at), by: h.by === "task-bot" ? "Task Bot" : emailOf.get(h.by) ?? "A former user", action: h.action, reason: h.reason ?? null, textBefore: h.text ? clean(h.text, MAX_LESSON) : null })),
  };
}

export async function getLesson({ projects = [], actor } = {}, params) {
  const p = parseParams(z.strictObject({ id }), params);
  await requireOwner(actor);
  return detail(await find(projects, p.id));
}

// The first key stays, so the same evidence still finds a lesson the owner has reworded.
function changesOf(lesson, p, by) {
  const set = {}, unset = {}, history = [], actions = [];
  const text = p.text === undefined ? lesson.text : checkText(lessonText(p.text).text);
  if (text !== lesson.text) {
    Object.assign(set, { text, words: wordsIn(text), keys: [...new Set([lesson.keys[0], lessonKey(text)])] });
    history.push({ at: new Date(), by, action: "edited", text: lesson.text });
    actions.push("edit");
  }
  if (p.status && p.status !== lesson.status) {
    set.status = p.status;
    if (p.status === "archived") set.archived_by = by;
    else unset.archived_by = 1;
    history.push({ at: new Date(), by, action: p.status === "archived" ? "archived" : "restored" });
    actions.push(p.status === "archived" ? "archive" : "restore");
  }
  return { set, unset, history, actions };
}

export async function updateLesson({ projects = [], actor } = {}, params) {
  const p = parseParams(updateLessonParams, params);
  try {
    await inTransaction(async (session) => {
      const actorId = await requireOwner(actor, session);
      const by = `dashboard:${actorId}`;
      const lesson = await find(projects, p.id, session);
      if (lesson.revision !== p.revision) throw new BotError("LESSON_CHANGED", "Yeh sabaq is dauran badal gaya. Page dobara kholo.");
      const { set, unset, history, actions } = changesOf(lesson, p, by);
      if (!actions.length) return;
      if (set.status === "active" && (await Lesson.countDocuments({ project: lesson.project, status: "active" }).session(session)) >= MAX_ACTIVE)
        throw new BotError("LESSONS_FULL", `Is project mein ${MAX_ACTIVE} sabaq pehle se active hain. Pehle koi aur archive karo.`);
      await Lesson.updateOne({ _id: lesson._id }, { $set: set, $unset: unset, $inc: { revision: 1 }, $push: { history: { $each: history, $slice: -MAX_HISTORY } } }, { session, runValidators: true });
      await AuditLog.insertMany(actions.map((a) => ({ action: `dashboard:lesson.${a}=L${lesson.number}`, ok: true, project: lesson.project, actor: by })), { session });
    });
  } catch (e) {
    throw isDuplicateKey(e) ? new BotError("LESSON_DUPLICATE", "Isi matan ka sabaq pehle se maujood hai.") : e;
  }
  return detail(await find(projects, p.id));
}
