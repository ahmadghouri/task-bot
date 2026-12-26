import { STATUSES } from "../domain/status.js";
import { CHECKS } from "../quality/config.js";
import { APPEND_ONLY, define, lease, Mixed, ObjectId, project, task } from "./shared.js";

export const TaskEvent = define("TaskEvent", "task_events", {
  project, task,
  seq: { type: Number, required: true },
  type: { type: String, enum: ["created", "status", "progress", "linked", "imported", "cleanup", "handover", "github", "takeover", "preview"], required: true },
  from: { type: String, enum: STATUSES },
  to: { type: String, enum: STATUSES },
  note: { type: String, maxlength: 5000 },
}, [[{ task: 1, seq: 1 }, { unique: true }], [{ project: 1, created_at: -1 }]], APPEND_ONLY);

export const NotificationJob = define("NotificationJob", "notification_jobs", {
  project, task,
  seq: { type: Number, required: true },
  kind: { type: String, enum: ["message", "card"], default: "message" },
  payload: { type: Mixed, required() { return this.kind !== "card"; } }, // already redacted; a card is built when it is sent
  card_version: Number, // task version the card must show
  status: { type: String, enum: ["pending", "sent", "failed"], default: "pending" },
  attempts: { type: Number, default: 0 },
  next_attempt_at: { type: Date, default: Date.now },
  last_error: String,
  sent_at: Date,
}, [[{ task: 1, seq: 1 }, { unique: true }], [{ status: 1, next_attempt_at: 1 }]]);

export const Operation = define("Operation", "operations", {
  key: { type: String, required: true }, // idempotency key
  type: { type: String, enum: ["issue_create", "pr_create"], required: true },
  project, task,
  status: { type: String, enum: ["pending", "succeeded", "failed"], default: "pending" },
  attempts: { type: Number, default: 0 },
  result: Mixed,
  last_error: String,
  leases: { run: lease },
}, [[{ key: 1 }, { unique: true }], [{ project: 1, status: 1 }]]);

export const TestRun = define("TestRun", "test_runs", {
  project, task,
  check: { type: String, enum: CHECKS }, // unset on runs from before Phase 3
  command: { type: String, required: true },
  // project = the project's own check, agent = the bot ran a command an agent gave,
  // reported = an agent says so, the bot ran nothing. Never count "reported" as a result.
  source: { type: String, enum: ["project", "agent", "reported"], required: true },
  commit: String,
  passed: { type: Boolean, required: true },
  exception: String, // reason the user gave for allowing this failure
  exit_code: Number,
  timed_out: { type: Boolean, default: false },
  duration_ms: { type: Number, required() { return this.source !== "reported"; }, min: 0 },
  tests_passed: Number, // only when the reporter is recognised
  tests_failed: Number,
  note: { type: String, maxlength: 500 }, // these four only on "reported"
  agent: String, client: String, session: String,
}, [[{ task: 1, created_at: -1 }], [{ project: 1, created_at: -1 }]], APPEND_ONLY);

export const AuditLog = define("AuditLog", "audit_logs", {
  action: { type: String, required: true },
  ok: { type: Boolean, required: true },
  code: String,
  project: { type: ObjectId, ref: "Project" },
  task: { type: ObjectId, ref: "Task" },
  session: String,
  actor: String, // who asked, when it was not an agent: "discord:<user id>", "dashboard:<user id>"
  duration_ms: Number,
}, [[{ project: 1, created_at: -1 }], [{ created_at: -1 }]], APPEND_ONLY);

export const AgentSession = define("AgentSession", "agent_sessions", {
  _id: String,
  client: { type: String, required: true }, // name the MCP client reports
  host: String,
  pid: Number,
  project: { type: ObjectId, ref: "Project" },
  task: { type: ObjectId, ref: "Task" },
  last_seen_at: { type: Date, required: true },
  ended_at: Date,
}, [[{ project: 1, last_seen_at: -1 }]]);
