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

const nameOf = (c) => c.name || c.context || "";
const fullName = (c) => (c.workflowName ? `${c.workflowName} / ${nameOf(c)}` : nameOf(c));
const started = (c) => new Date(c.startedAt || 0);

// A cancelled run says nothing about the code once the same check started again.
const superseded = (c, all) => result(c) === "CANCELLED" && all.some((o) => fullName(o) === fullName(c) && started(o) > started(c));

const MAX_FAILED = 10;
const failure = (c) => {
  const url = c.detailsUrl || c.targetUrl;
  return { name: fullName(c).slice(0, 200), ...(/^https:\/\/\S{1,480}$/.test(url || "") && { url }) };
};

// Always about the current head commit. A check that ran again in the same run counts once, with its last result.
// required: names of checks that must have succeeded (see ci/config.js).
// pending, passed, failed; none = nothing really ran; unknown = GitHub did not say. Only "passed" is a pass.
export function ciOf({ headRefOid: sha, statusCheckRollup: checks }, previous, required = []) {
  if (!sha) return previous;
  if (checks === undefined) return { state: "unknown", sha }; // see viewPr
  if (!checks?.length) {
    if (!previous || (previous.sha === sha && previous.state !== "unknown")) return previous;
    return { state: previous.sha === sha ? "none" : "pending", sha };
  }
  const latest = new Map();
  for (const c of checks) {
    const key = `${c.workflowName || ""}/${nameOf(c)}/${runId(c)}`;
    const other = latest.get(key);
    if (!other || started(c) >= started(other)) latest.set(key, c);
  }
  const all = [...latest.values()];
  const valid = all.filter((c) => !superseded(c, all));
  const is = (names) => (c) => names.includes(result(c));
  const failed = valid.filter((c) => !is([...PASSED, ...WAITING])(c));
  const missing = required.filter((name) => !valid.some((c) => is(["SUCCESS"])(c) && [nameOf(c), fullName(c)].includes(name)));
  const extra = { ...(failed.length && { failed: failed.slice(0, MAX_FAILED).map(failure) }), ...(missing.length && { missing }) };
  if (failed.length) return { state: "failed", sha, ...extra };
  if (missing.length || valid.some(is(WAITING))) return { state: "pending", sha, ...extra };
  return { state: valid.some(is(["SUCCESS"])) ? "passed" : "none", sha };
}

const summary = (ci) => JSON.stringify(ci ? [ci.state, ci.sha, (ci.failed || []).map((f) => [f.name, f.url]), ci.missing || []] : null);
export const sameCi = (a, b) => summary(a) === summary(b);

// Why the user should not be told to merge yet, or null. A known failure counts in every project;
// waiting for a result only where require_ci asks for it.
export function mergeBlocker(task, project) {
  if (task.team?.verdict === "changes_requested" && !task.team.stale) return "agent_review";
  return task.active && task.pr_url && task.ci?.state === "failed" ? "failed" : waitsForCi(task, project);
}

// The CI state a project with require_ci still waits on, or null.
export const waitsForCi = (task, project) =>
  (project?.ci_required && task.active && task.pr_url && task.ci?.state !== "passed" ? task.ci?.state || "none" : null);
