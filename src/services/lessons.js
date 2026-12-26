// The store of a project's lessons. A lesson only exists with evidence from a task; the same thing seen again counts, it is not added twice.
import { inTransaction, isDuplicateKey } from "../db/connection.js";
import { lessonKey, LESSON_KINDS, MAX_ACTIVE, MAX_FILES, MAX_HISTORY, MAX_LESSON, MAX_NOTE, MIN_WORDS, wordsIn } from "../domain/lessons.js";
import { BotError } from "../errors.js";
import { cut, sanitize } from "../memory/sanitize.js";
import { Lesson, LessonEvidence, Project } from "../models/index.js";
import { redact } from "../redact.js";
import { clean } from "../reports/text.js";

const BOT = "task-bot";
export const lessonName = ({ number }) => `L${number}`;
export const historyEntry = (entry) => ({ history: { $each: [{ at: new Date(), ...entry }], $slice: -MAX_HISTORY } });

// -> { text, notes }: one line without secrets, code, personal data or folders of this PC.
export function lessonText(input, max = MAX_LESSON) {
  const { text, notes } = sanitize(String(input ?? "").slice(0, 20_000), 20_000);
  return { text: cut(clean(text, max), max), notes }; // clean counts characters, the database UTF-16 units
}

export function checkText(text) {
  if (text.replace(/\[[^\]]*\]/g, " ").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length < MIN_WORDS)
    throw new BotError("LESSON_INVALID", "Sabaq mein kuch bacha nahi: ek poora jumla likho (code, secrets aur customer data nahi). Kuch save nahi hua.");
  return text;
}

const countTasks = async (lesson, session) => (await LessonEvidence.distinct("task", { lesson, withdrawn_at: null }).session(session)).length;

// A full project loses its least useful lesson: seen once, longest ago, never touched by the owner.
async function makeRoom(project, session) {
  if ((await Lesson.countDocuments({ project, status: "active" }).session(session)) < MAX_ACTIVE) return;
  const gone = await Lesson.findOneAndUpdate(
    { project, status: "active", repeats: { $lte: 1 }, revision: 0 },
    { $set: { status: "archived", archived_by: BOT }, $push: historyEntry({ by: BOT, action: "archived", reason: "full" }) },
    { sort: { last_seen_at: 1 }, session }
  ).lean();
  if (!gone) throw new BotError("LESSONS_FULL", `Is project mein ${MAX_ACTIVE} sabaq hain. User dashboard ke Lessons page par purane archive kare.`);
}

async function create(task, { kind, key, ...fields }, session) {
  await makeRoom(task.project, session);
  // Two new lessons at once both write the project, so MongoDB repeats one of them and it sees the other.
  const p = await Project.findByIdAndUpdate(task.project, { $inc: { lesson_seq: 1 } }, { returnDocument: "after", session }).lean();
  const [doc] = await Lesson.create([{ ...fields, project: task.project, number: p.lesson_seq, kind, keys: [key], task_kinds: [task.kind], last_seen_at: new Date() }], { session });
  return doc.toObject();
}

async function seenAgain(lesson, task, files, session) {
  const back = lesson.status === "archived" && lesson.archived_by === BOT;
  if (back) await makeRoom(task.project, session);
  return Lesson.findOneAndUpdate({ _id: lesson._id }, {
    $set: { repeats: await countTasks(lesson._id, session), last_seen_at: new Date(), files: [...new Set([...files, ...lesson.files])].slice(0, MAX_FILES), ...(back && { status: "active" }) },
    $inc: { seen: 1 },
    $addToSet: { task_kinds: task.kind },
    ...(back && { $unset: { archived_by: 1 }, $push: historyEntry({ by: BOT, action: "restored", reason: "seen again" }) }),
  }, { returnDocument: "after", session }).lean();
}

// Records one thing that happened in a task. -> { lesson, added }; added: false = this evidence is already known.
// task: { _id, project, kind }. candidate:
//   source  one of LESSON_KINDS
//   ref     names the event within the task, e.g. "<review id>:<finding>"; the same ref again changes nothing
//   text    the lesson, in the words of the evidence
//   key     what makes two lessons the same, when it is not the text
//   words   text to match tasks with, when it is not `text`
//   files, note, commit, writer ({ agent, client, session })
//   same    number of an existing lesson this confirms, instead of text
export async function recordLesson(task, { source, ref, text: input, key, words, files = [], note, commit, writer, same }) {
  if (!LESSON_KINDS.includes(source) || !ref) throw new BotError("LESSON_INVALID", "source aur ref lazmi hain.");
  const text = same ? null : checkText(lessonText(input).text);
  const hash = same ? null : lessonKey(key ?? text);
  const paths = files.map((f) => clean(f, 200)).filter(Boolean).slice(0, MAX_FILES);
  const id = `${source}:${task._id}:${ref}`;
  const known = async (session = null) => {
    const old = await LessonEvidence.findOne({ project: task.project, ref: id }).session(session).lean();
    return old && { lesson: await Lesson.findById(old.lesson).session(session).lean(), added: false };
  };
  try {
    return await inTransaction(async (session) => {
      const before = await known(session);
      if (before) return before;
      const old = await Lesson.findOne({ project: task.project, ...(same ? { number: same } : { keys: hash }) }).session(session).lean();
      if (same && !old) throw new BotError("LESSON_NOT_FOUND", `L${same} is project mein nahi.`);
      const lesson = old || (await create(task, { kind: source, key: hash, text, words: wordsIn(words ?? text), files: paths }, session));
      await LessonEvidence.create([{ project: task.project, task: task._id, lesson: lesson._id, source, ref: id, note: (note && lessonText(note, MAX_NOTE).text) || undefined, commit, ...writer }], { session });
      return { lesson: old ? await seenAgain(old, task, paths, session) : lesson, added: true };
    });
  } catch (e) {
    const winner = isDuplicateKey(e) && (await known()); // the same event was recorded by two processes at once
    if (winner) return winner;
    throw e;
  }
}

// For work that must go on when a lesson cannot be saved. -> like recordLesson, or null.
export const learnFrom = (task, candidate) => recordLesson(task, candidate).catch((e) => {
  console.error(`[task-bot] lesson: ${redact(e.message)}`);
  return null;
});

// The note behind this evidence was corrected. A lesson that has nothing else goes to the archive, unless the owner edited it.
export async function withdraw(evidence) {
  await inTransaction(async (session) => {
    const r = await LessonEvidence.updateOne({ _id: evidence._id, withdrawn_at: null }, { $set: { withdrawn_at: new Date() } }, { session });
    if (!r.modifiedCount) return;
    const repeats = await countTasks(evidence.lesson, session);
    const lesson = await Lesson.findOneAndUpdate({ _id: evidence.lesson }, { $set: { repeats }, $inc: { seen: 1 } }, { returnDocument: "after", session }).lean();
    if (repeats || lesson.revision || lesson.status !== "active") return;
    await Lesson.updateOne({ _id: lesson._id }, { $set: { status: "archived", archived_by: BOT }, $push: historyEntry({ by: BOT, action: "archived", reason: "the note was corrected" }) }, { session });
  });
}
