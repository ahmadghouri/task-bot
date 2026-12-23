import { define, lease, Mixed, project, Schema, task } from "./shared.js";

export const RUN_STATES = ["awaiting_approval", "approved", "running", "needs_review", "failed", "stopped", "timed_out", "interrupted", "expired"];

const part = (fields) => ({ type: new Schema(fields, { _id: false }) });

// One request to let the local runner work on a task. Every change of `state` goes through src/services/runs.js.
export const AgentRun = define("AgentRun", "agent_runs", {
  project, task,
  state: { type: String, enum: RUN_STATES, default: "awaiting_approval" },
  live: { type: Boolean, default: true }, // follows state; the unique index needs it
  expires_at: { type: Date, required: true }, // of the request, later of the approval

  // What the owner saw and approved. `hash` covers all of it; the runner builds it again and compares.
  hash: String,
  approved_by: String,
  approved_at: Date,
  host: String, // PC of the approval, and so of the run
  task_version: Number,
  worktree: String,
  head: String,
  prompt: String,
  command: String,
  args: { type: [String], default: undefined },
  limits: part({ maxCostUsd: Number, maxMinutes: Number }),
  waiting: String, // why an approved run has not started yet

  slot: Number, // only while running
  leases: { run: lease },
  spawned_at: Date, // set just before the process starts; without it nothing was started
  pid: Number,
  pid_started_at: Mixed, // as reported by onStart, compared by processMatches
  git: part({ common_dir: String, file: String, shared: String }), // before the run
  stop_requested: Boolean,
  attention: String, // recovery could not decide, the owner has to look

  started_at: Date,
  finished_at: Date,
  code: String, // why it ended this way
  result: part({
    exit_code: Number,
    duration_ms: Number,
    turns: Number,
    cost_usd: Number,
    summary: { type: String, maxlength: 2000 }, // redacted; the agent's own words, not a fact
    files: { type: [String], default: undefined },
    files_total: Number,
    sensitive: { type: [String], default: undefined },
    hidden: { type: [String], default: undefined },
    notes: { type: [String], default: undefined },
  }),
}, [
  [{ task: 1 }, { unique: true, name: "live_task", partialFilterExpression: { live: true } }],
  [{ slot: 1 }, { unique: true, partialFilterExpression: { slot: { $type: "number" } } }],
  [{ state: 1, expires_at: 1 }],
  [{ project: 1, created_at: -1 }],
]);

// Heartbeat of the runner process, one per PC.
export const Runner = define("Runner", "runners", {
  _id: String, // host name
  instance: { type: String, required: true },
  pid: Number,
  projects: [String], // keys it may work on right now
  last_seen_at: { type: Date, required: true },
}, [[{ last_seen_at: 1 }]]);
