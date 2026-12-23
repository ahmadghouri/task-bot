// Schemas for later phases. Nothing writes to these yet.
import { APPEND_ONLY, define, project, task } from "./shared.js";

// Phase 5: agent memory and handover
export const TaskMemory = define("TaskMemory", "task_memory", {
  project, task,
  kind: { type: String, enum: ["requirement", "decision", "plan", "bug", "fix", "pending", "blocker", "next_step"], required: true },
  text: { type: String, required: true, maxlength: 5000 },
  agent: String,
}, [[{ task: 1, kind: 1, created_at: -1 }]], APPEND_ONLY);
