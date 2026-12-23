import { MAX_STORED, MEMORY_KINDS } from "../domain/memory.js";
import { APPEND_ONLY, define, project, task } from "./shared.js";

// Never updated: a newer entry closes an older one by naming its number.
export const TaskMemory = define("TaskMemory", "task_memory", {
  project, task,
  seq: { type: Number, required: true }, // shown as M<seq>
  kind: { type: String, enum: MEMORY_KINDS, required: true },
  text: { type: String, required: true, maxlength: MAX_STORED }, // already cleaned
  supersedes: Number,
  resolves: Number,
  agent: String, client: String, session: String, // who wrote it
  commit: String, // tip of the task's branch at that moment
}, [[{ task: 1, seq: 1 }, { unique: true }]], APPEND_ONLY);
