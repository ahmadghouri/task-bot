// Turns the agent's raw output into a small, redacted result. Raw output is never returned or stored.
import { redact } from "../redact.js";

export const SUMMARY_LIMIT = 2000;
const KEEP_BYTES = 5 * 1024 * 1024;

// Keeps the last `limit` bytes. Bytes are joined before decoding, so a split character or secret is whole again.
export function collector(limit = KEEP_BYTES) {
  let chunks = [];
  let size = 0;
  let cut = false;
  return {
    add(chunk) {
      chunks.push(chunk);
      size += chunk.length;
      if (size <= limit * 2) return;
      chunks = [Buffer.concat(chunks).subarray(-limit)];
      size = limit;
      cut = true;
    },
    text() {
      const all = Buffer.concat(chunks);
      const short = cut || all.length > limit;
      const s = all.subarray(-limit).toString("utf8");
      // The first line may start in the middle of a secret, which redaction would not recognise.
      return short ? s.slice(s.indexOf("\n") < 0 ? s.length : s.indexOf("\n") + 1) : s;
    },
  };
}

const CONTROL = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|[\x00-\x08\x0b-\x1f\x7f]/g;

// Redacts the whole text first: cutting first could leave half a secret.
export function summarize(text) {
  const clean = redact(String(text ?? "").replace(CONTROL, "")).trim();
  return (clean.length > SUMMARY_LIMIT ? clean.slice(0, SUMMARY_LIMIT - 1) + "…" : clean).toWellFormed();
}

function findResult(stdout) {
  const lines = stdout.trim().split(/\r?\n/).reverse();
  for (const candidate of [stdout, ...lines]) {
    let value;
    try {
      value = JSON.parse(candidate);
    } catch {
      continue;
    }
    const found = [value].flat().findLast((v) => v?.type === "result");
    if (found) return found;
  }
  return null;
}

const amount = (n) => (typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null);

// `claude -p --output-format json` prints one object with type "result".
export function readResult(stdout, stderr) {
  const r = findResult(stdout);
  if (!r) return { summary: summarize(stderr), turns: null, costUsd: null, isError: null };
  const text = typeof r.result === "string" && r.result ? r.result : [r.errors].flat().filter((e) => typeof e === "string").join("\n");
  const failed = typeof r.subtype === "string" && r.subtype !== "success" ? r.subtype : "";
  return {
    summary: summarize([failed, text].filter(Boolean).join(": ")),
    turns: Number.isInteger(r.num_turns) ? amount(r.num_turns) : null,
    costUsd: amount(r.total_cost_usd),
    isError: typeof r.is_error === "boolean" ? r.is_error : null,
  };
}
