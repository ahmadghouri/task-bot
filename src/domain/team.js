// Rules of the team that works on one task: coder, tester and reviewer.
export const ROLES = ["coder", "tester", "reviewer"];
export const VERDICTS = ["approve", "changes_requested"];
export const SEVERITIES = ["critical", "major", "minor"];
export const DEFAULT_ROUNDS = 3;
export const MAX_ROUNDS = 10;
export const MAX_MEMBERS = 30;
export const MAX_FINDINGS = 30;
export const MAX_REVIEWS = 60; // per task
export const MAX_TEXT = 1000; // summary, or one finding

// Letters, digits and a few separators only: a name appears on GitHub and Discord.
export const NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,59}$/u;
// "Coder-1" and "coder 1" are the same name.
export const nameKey = (name) => name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

// What the newest review means for `head`. A review counts for exactly one commit.
export function reviewState(last, head) {
  if (!last) return "none";
  if (last.commit !== head) return "stale";
  return last.verdict === "approve" ? "approved" : "changes_requested";
}

// Returns why the review contradicts itself, or null.
export function contradiction({ verdict, findings }) {
  const serious = findings.filter((f) => f.severity !== "minor").length;
  if (verdict === "approve" && serious) return `approve ke saath ${serious} critical/major finding hai. Ya to verdict changes_requested do, ya severity minor.`;
  if (verdict === "changes_requested" && !findings.length) return "changes_requested ke saath kam az kam ek finding lazmi hai, warna coder ko pata nahi chalega kya badalna hai.";
  return findings.some((f) => f.line && !f.file) ? "line ke saath file bhi do." : null;
}
