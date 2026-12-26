import { MAX_ROUNDS, MAX_TEXT, ROLES, SEVERITIES, VERDICTS } from "../domain/team.js";
import { APPEND_ONLY, define, lease, ObjectId, project, Schema, task } from "./shared.js";

const part = (fields) => new Schema(fields, { _id: false });

// One per task. A member is what an agent said about itself: the bot cannot prove who is behind a name.
export const Team = define("Team", "teams", {
  project, task,
  members: [part({
    role: { type: String, enum: ROLES, required: true },
    name: { type: String, required: true, maxlength: 60 },
    key: { type: String, required: true }, // the name without case and separators; it can hold one role only
    client: String,
    sessions: [String], // MCP sessions that used the name
    at: { type: Date, required: true },
  })],
  tester_task: { type: ObjectId, ref: "Task" }, // subtask with the tester's branch and worktree
  round_step: { type: Number, required: true, min: 1, max: MAX_ROUNDS }, // rounds the user gives at a time
  rounds_allowed: { type: Number, required: true },
  rounds_used: { type: Number, default: 0 }, // +1 for every changes_requested
  leases: { setup: lease },
}, [[{ task: 1 }, { unique: true }], [{ tester_task: 1 }, { sparse: true }]]);

// Never updated. The newest one counts, and only for its own commit.
export const TaskReview = define("TaskReview", "task_reviews", {
  project, task,
  seq: { type: Number, required: true },
  round: { type: Number, required: true },
  commit: { type: String, required: true },
  verdict: { type: String, enum: VERDICTS, required: true },
  summary: { type: String, required: true, maxlength: MAX_TEXT }, // text is already cleaned
  findings: [part({
    file: { type: String, maxlength: 300 },
    line: Number,
    severity: { type: String, enum: SEVERITIES, required: true },
    text: { type: String, required: true, maxlength: MAX_TEXT },
  })],
  reviewer: { type: String, required: true, maxlength: 60 },
  client: String, session: String,
  same_session: { type: Boolean, required: true }, // the coder or tester used the same MCP session
}, [[{ task: 1, seq: 1 }, { unique: true }]], APPEND_ONLY);

// Copy on the task for the Discord card.
export const teamSummary = part({
  round: { type: Number, required: true }, // changes requested so far
  max_rounds: { type: Number, required: true },
  verdict: { type: String, enum: VERDICTS },
  commit: String,
  pushed: Boolean, // the reviewed commit was the head of the PR
  stale: Boolean, // the branch has moved on since
});
