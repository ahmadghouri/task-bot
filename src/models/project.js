import { define, lease } from "./shared.js";

// base_branch, test_command, protected_branches and ci_required are a copy of .taskbot.json, which stays the source:
// the guard hook must read them without a database.
export const Project = define("Project", "projects", {
  key: { type: String, required: true, maxlength: 500 }, // e.g. github.com/owner/repo
  name: { type: String, required: true, maxlength: 200 },
  paths: [String],
  base_branch: String,
  test_command: String,
  protected_branches: [String],
  ci_required: { type: [String], default: undefined }, // require_ci: unset = off, [] = any CI, else names of checks
  discord: { enabled: { type: Boolean, default: false } }, // the webhook URL itself stays in .env
  task_seq: { type: Number, default: 0 },
  claim_seq: Number, // +1 on every claim, so claims of one project cannot overlap
  lesson_seq: Number, // last number given to a lesson
  polled_at: Date, // services/poll.js
  summary_day: String, // YYYY-MM-DD of the last morning summary
  legacy_imported_at: Date,
  leases: { start: lease },
}, [[{ key: 1 }, { unique: true }]]);
