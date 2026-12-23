import { define } from "./shared.js";

const KEEP_DAYS = 30; // GitHub allows a manual redelivery for 3 days

// One GitHub delivery: only what is needed to find the task again, never the payload.
export const WebhookEvent = define("WebhookEvent", "webhook_events", {
  delivery_id: { type: String, required: true },
  event: { type: String, required: true },
  action: String,
  repo: { type: String, required: true, maxlength: 500 }, // same as Project.key
  branch: String,
  sha: String,
  pr_url: String,
  issue: Number,
  at: Date, // when GitHub last changed the PR or issue
  status: { type: String, enum: ["received", "processed", "ignored", "failed"], default: "received" },
  attempts: { type: Number, default: 0 },
  next_attempt_at: { type: Date, default: Date.now }, // while an event is being processed: when its claim ends
  last_error: String,
  processed_at: Date,
}, [
  [{ delivery_id: 1 }, { unique: true }],
  [{ status: 1, next_attempt_at: 1 }],
  [{ processed_at: 1 }, { expireAfterSeconds: KEEP_DAYS * 24 * 3600 }],
]);
