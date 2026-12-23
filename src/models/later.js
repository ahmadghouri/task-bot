// Schemas for later phases. Nothing writes to these yet.
import { APPEND_ONLY, define, ObjectId, project, task } from "./shared.js";

// Phase 4: GitHub webhooks
export const WebhookEvent = define("WebhookEvent", "webhook_events", {
  delivery_id: { type: String, required: true },
  event: { type: String, required: true },
  status: { type: String, enum: ["received", "processed", "ignored", "failed"], default: "received" },
  last_error: String,
  processed_at: Date,
}, [[{ delivery_id: 1 }, { unique: true }], [{ status: 1, created_at: 1 }]]);

// Phase 5: agent memory and handover
export const TaskMemory = define("TaskMemory", "task_memory", {
  project, task,
  kind: { type: String, enum: ["requirement", "decision", "plan", "bug", "fix", "pending", "blocker", "next_step"], required: true },
  text: { type: String, required: true, maxlength: 5000 },
  agent: String,
}, [[{ task: 1, kind: 1, created_at: -1 }]], APPEND_ONLY);

// Phase 6: dashboard access
export const User = define("User", "users", {
  email: { type: String, required: true, lowercase: true, trim: true },
  role: { type: String, enum: ["owner", "member", "viewer"], default: "viewer" },
  projects: [{ type: ObjectId, ref: "Project" }],
  disabled: { type: Boolean, default: false },
}, [[{ email: 1 }, { unique: true }]]);
