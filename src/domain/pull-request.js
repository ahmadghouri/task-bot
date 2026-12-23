// Turns the answer of `gh pr view` into the review and CI state of a task.
const PASSED = ["SUCCESS", "NEUTRAL", "SKIPPED"];
const WAITING = ["PENDING", "EXPECTED", "ACTION_REQUIRED", "STALE"];
const OPINIONS = ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"];

// reviewDecision is only filled in when the repo requires reviews, otherwise the reviews themselves decide.
export function reviewOf({ reviewDecision, reviews = [] }) {
  if (reviewDecision) return { APPROVED: "approved", CHANGES_REQUESTED: "changes_requested" }[reviewDecision] || "none";
  const latest = new Map();
  const given = reviews.filter((r) => OPINIONS.includes(r.state)).sort((a, b) => new Date(a.submittedAt) - new Date(b.submittedAt));
  for (const r of given) latest.set(r.author?.login, r.state);
  const states = [...latest.values()];
  if (states.includes("CHANGES_REQUESTED")) return "changes_requested";
  return states.includes("APPROVED") ? "approved" : "none";
}

const result = (c) => (c.status && c.status !== "COMPLETED" ? "PENDING" : c.conclusion || c.state || "PENDING");

// The same workflow can run twice for one commit (push and pull_request); a pass of one must not hide a failure of the other.
const runId = (c) => c.detailsUrl?.match(/\/actions\/runs\/(\d+)/)?.[1] ?? "";

// Always about the current head commit. A check that ran again in the same run counts once, with its last result.
export function ciOf({ headRefOid: sha, statusCheckRollup: checks }, previous) {
  if (!sha) return previous;
  if (!checks?.length) return previous && previous.sha !== sha ? { state: "pending", sha } : previous;
  const latest = new Map();
  for (const c of checks) {
    const key = `${c.workflowName || ""}/${c.name || c.context}/${runId(c)}`;
    const other = latest.get(key);
    if (!other || new Date(c.startedAt || 0) >= new Date(other.startedAt || 0)) latest.set(key, c);
  }
  const results = [...latest.values()].map(result);
  if (results.some((r) => !PASSED.includes(r) && !WAITING.includes(r))) return { state: "failed", sha };
  return { state: results.every((r) => PASSED.includes(r)) ? "passed" : "pending", sha };
}
