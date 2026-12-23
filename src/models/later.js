// Schemas for later phases. Nothing writes to these yet.
import { define, ObjectId } from "./shared.js";

// Phase 4: GitHub webhooks
export const WebhookEvent = define("WebhookEvent", "webhook_events", {
  delivery_id: { type: String, required: true },
  event: { type: String, required: true },
  status: { type: String, enum: ["received", "processed", "ignored", "failed"], default: "received" },
  last_error: String,
  processed_at: Date,
}, [[{ delivery_id: 1 }, { unique: true }], [{ status: 1, created_at: 1 }]]);

// Phase 6: dashboard access
export const User = define("User", "users", {
  email: { type: String, required: true, lowercase: true, trim: true },
  role: { type: String, enum: ["owner", "member", "viewer"], default: "viewer" },
  projects: [{ type: ObjectId, ref: "Project" }],
  disabled: { type: Boolean, default: false },
}, [[{ email: 1 }, { unique: true }]]);
