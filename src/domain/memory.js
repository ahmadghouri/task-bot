// What agents can remember about a task, in the order a handover shows it.
export const MEMORY = {
  blocker: "Rukawatein",
  next_step: "Agla tajweez kiya hua qadam",
  pending: "Baqi kaam",
  requirement: "Asal requirements",
  decision: "User / client ke faislay",
  architecture: "Architecture ke faislay",
  plan: "Plan",
  bug: "Bugs",
  root_cause: "Asal wajah (root cause)",
  fix: "Fixes",
};
export const MEMORY_KINDS = Object.keys(MEMORY);

export const MAX_TEXT = 2000; // one entry from an agent
export const MAX_STORED = 5000; // the requirements start_task saves can be longer
export const MAX_ENTRIES = 200; // per task
export const MAX_WITH_CLOSING = 300; // a full memory must still accept entries that close old ones
export const MAX_REPORTS = 200; // agent-reported test results per task
