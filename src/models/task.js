import { KIND_NAMES } from "../domain/kinds.js";
import { STATUSES } from "../domain/status.js";
import { define, lease, ObjectId, project, Schema } from "./shared.js";
import { teamSummary } from "./team.js";

const whenActive = (extra) => ({ unique: true, partialFilterExpression: { active: true, ...extra } });

// The checks of the PR's head commit, as last seen on GitHub (domain/pull-request.js). Never log output.
const ciResult = new Schema({
  state: { type: String, enum: ["pending", "passed", "failed", "none", "unknown"], required: true },
  sha: { type: String, required: true },
  failed: { type: [new Schema({ name: { type: String, maxlength: 200 }, url: { type: String, maxlength: 500 } }, { _id: false })], default: undefined }, // at most 10
  missing: { type: [String], default: undefined }, // checks the project requires that have not succeeded yet
}, { _id: false });

export const Task = define("Task", "tasks", {
  project,
  number: { type: Number, required: true }, // TB-<number>, unique in the project
  title: { type: String, required: true, maxlength: 200 },
  title_key: { type: String, required: true },
  description: { type: String, default: "" },
  checklist: [String],
  checklist_done: { type: [String], default: undefined }, // ticked items of `checklist`
  kind: { type: String, enum: KIND_NAMES, required: true },
  priority: { type: String, enum: ["low", "medium", "high"], default: "medium" },
  labels: [String],
  agent: { type: String, default: "AI agent", maxlength: 100 },
  client: { type: String, maxlength: 100 }, // MCP client that works on it; resume_task compares it to notice a handover
  parent: { type: ObjectId, ref: "Task" }, // set on a subtask
  depends_on: { type: [{ type: ObjectId, ref: "Task" }], default: undefined },
  status: { type: String, enum: STATUSES, required: true },
  active: { type: Boolean, required: true }, // follows status; the unique indexes need it
  version: { type: Number, default: 0 }, // +1 on every change, orders events and notifications
  issue: Number,
  issue_url: String,
  branch: String,
  base: String,
  worktree: String,
  pr_url: String,
  pr_draft: Boolean,
  pr_state: { type: String, enum: ["OPEN", "CLOSED", "MERGED"] }, // as last seen on GitHub
  issue_state: { type: String, enum: ["OPEN", "CLOSED"] },
  review: { type: String, enum: ["none", "approved", "changes_requested"] },
  ci: { type: ciResult },
  team: teamSummary, // services/team.js
  preview: { type: new Schema({ state: { type: String, enum: ["running"], required: true }, sha: String, url: String }, { _id: false }) }, // only while one runs; url only when other devices can open it
  tests_verified: Boolean,
  tests_summary: { type: String, maxlength: 1024 }, // one line per check, never command output
  reopened: { type: Number, default: 0 },
  reopened_at: Date,
  discord: { thread_id: String, message_id: String, mode: { type: String, enum: ["thread", "plain"] } },
  started_at: Date,
  finished_at: Date, // PR published
  merged_at: Date,
  completed_at: Date,
  lessons_at: Date, // services/learn.js looked at the finished task
  import_key: String, // where the task came from: an old JSON record or an incident; unique in the project
  reminder: { at: Date, count: Number }, // services/reminders.js; a change after `at` starts the count again
  leases: { finish: lease, deliver: lease, work: lease }, // work = the agent that has the task (services/claims.js)
}, [
  [{ project: 1, number: 1 }, { unique: true }],
  [{ project: 1, title_key: 1 }, whenActive()],
  [{ project: 1, issue: 1 }, whenActive({ issue: { $type: "number" } })],
  [{ project: 1, branch: 1 }, whenActive({ branch: { $type: "string" } })],
  [{ project: 1, import_key: 1 }, { unique: true, partialFilterExpression: { import_key: { $type: "string" } } }],
  [{ project: 1, active: -1, updated_at: -1 }],
  [{ project: 1, branch: 1, created_at: -1 }, { name: "branch_history" }],
  [{ parent: 1 }, { sparse: true }],
  [{ status: 1, "leases.finish.until": 1 }],
  [{ "leases.work.owner": 1 }, { sparse: true }],
  [{ lessons_at: 1, status: 1, _id: -1 }],
]);
