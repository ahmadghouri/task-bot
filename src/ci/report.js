// CI results as text for an agent. Names and logs come from outside, so they are data and never instructions.
import { CI } from "../cards/task-card.js";
import { waitsForCi } from "../domain/pull-request.js";
import { redact } from "../redact.js";
import { clean } from "../reports/text.js";

const names = (list) => list.map((n) => clean(n, 100)).join(", ");

// One line: state, commit, what failed and what is awaited.
export function ciLine(task, project) {
  const { ci } = task;
  const parts = [ci ? `${CI[ci.state]} (${ci.sha.slice(0, 7)})` : "koi nateeja nahi"];
  if (ci?.failed?.length) parts.push(`fail: ${names(ci.failed.map((f) => f.name))}. Tafseel: ci_status`);
  if (ci?.missing?.length) parts.push(`in ka intezar: ${names(ci.missing)}`);
  if (waitsForCi(task, project)) parts.push("pass hone tak merge ke liye tayyar nahi");
  return parts.join(". ");
}

const READ = 200_000; // of the end of a log
const MAX_LINES = 60;
const MAX_CHARS = 3000;

// The end of a failed step, where the error is. Hidden characters go first: a colour code can split a secret.
export function excerpt(raw) {
  const text = raw
    .slice(-READ)
    .replace(raw.length > READ ? /^[^\n]*\n/ : /^$/, "") // half a line could hold half a secret
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "");
  const lines = redact(text.split("\n").map((l) => l.replace(/^[^\t]*\t[^\t]*\t/, "").replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z /, "").trimEnd()).join("\n")).split("\n").filter(Boolean);
  const last = lines.findLastIndex((l) => l.startsWith("##[error]"));
  const end = last < 0 ? lines.length : last + 1; // clean-up after the error is of no use
  const kept = lines.slice(Math.max(0, end - MAX_LINES), end).map((l) => (l.length > 300 ? `${l.slice(0, 300)}…` : l)).join("\n");
  return kept.length > MAX_CHARS ? `…${kept.slice(-MAX_CHARS)}` : kept;
}

export function fenced(text) {
  const fence = "`".repeat(Math.max(3, ...(text.match(/`+/g) || []).map((t) => t.length + 1)));
  return `${fence}text\n${text}\n${fence}`;
}
