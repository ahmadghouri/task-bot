import { KIND_NAMES } from "../domain/kinds.js";
import { LESSON_KINDS, LESSON_STATUSES, MAX_LESSON, MAX_NOTE } from "../domain/lessons.js";
import { APPEND_ONLY, define, ObjectId, project, Schema, task } from "./shared.js";

const change = new Schema({
  at: { type: Date, required: true },
  by: { type: String, required: true }, // "dashboard:<user id>", or "task-bot" for its own changes
  action: { type: String, enum: ["edited", "archived", "restored"], required: true },
  reason: String, // why the bot did it
  text: String, // the text before an edit
}, { _id: false });

// What a project's past tasks taught. Every lesson has at least one LessonEvidence.
export const Lesson = define("Lesson", "lessons", {
  project,
  number: { type: Number, required: true }, // shown as L<number>
  kind: { type: String, enum: LESSON_KINDS, required: true }, // of the first evidence
  text: { type: String, required: true, maxlength: MAX_LESSON }, // cleaned, one line
  keys: { type: [String], required: true }, // hashes that mean this lesson: the first text and the owner's own
  words: [String], // for matching with a task
  files: [String],
  task_kinds: [{ type: String, enum: KIND_NAMES }],
  repeats: { type: Number, default: 1 }, // different tasks with evidence for it
  seen: { type: Number, default: 1 }, // +1 on every change of evidence, so two at once cannot overlap
  last_seen_at: { type: Date, required: true },
  status: { type: String, enum: LESSON_STATUSES, default: "active" },
  archived_by: String, // the bot may bring back what it archived itself, never what the owner archived
  revision: { type: Number, default: 0 }, // +1 on every change by the owner
  history: [change], // the newest MAX_HISTORY
}, [
  [{ project: 1, number: 1 }, { unique: true }],
  [{ project: 1, keys: 1 }, { unique: true }],
  [{ project: 1, status: 1, last_seen_at: -1 }],
]);

// Why a lesson exists: one row per thing that happened in a task.
export const LessonEvidence = define("LessonEvidence", "lesson_evidence", {
  project, task,
  lesson: { type: ObjectId, ref: "Lesson", required: true },
  source: { type: String, enum: LESSON_KINDS, required: true },
  ref: { type: String, required: true, maxlength: 300 }, // names what happened, so it counts once
  note: { type: String, maxlength: MAX_NOTE },
  commit: String,
  agent: String, client: String, session: String, // only when an agent wrote it
  withdrawn_at: Date, // the agent corrected that note later
}, [
  [{ project: 1, ref: 1 }, { unique: true }],
  [{ lesson: 1, created_at: -1 }],
  [{ task: 1, source: 1 }],
], APPEND_ONLY);
