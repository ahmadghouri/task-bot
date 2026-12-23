// Turns check results into text. Command output only appears in forAgent(); everything else may leave this PC.
import { git } from "../exec.js";
import { redact } from "../redact.js";
import { CONFIG_FILE } from "../repo.js";

const LABEL = { lint: "Lint", typecheck: "Typecheck", test: "Tests", build: "Build" };
const NO_TEST = `project mein checks.test set nahi (${CONFIG_FILE})`;

const allowed = (r) => `user ki ijazat: ${r.exception.reason}, ${r.exception.until} tak`;
const count = (r) => (r.counts ? `, ${r.counts.passed} pass / ${r.counts.failed} fail` : "");
const hasProjectTest = (results) => results.some((r) => r.check === "test" && r.source === "project");

export const failedNames = (list) => list.map((r) => LABEL[r.check]).join(", ");

function outcome(r) {
  if (!r.ok) return r.exception ? `⚠️ FAIL (${r.why}${count(r)}), ${allowed(r)}` : `❌ FAIL (${r.why}${count(r)})`;
  return r.source === "agent" ? `⚠️ agent ki command pass hui, verified nahi${count(r)}` : `✅ passed${count(r)}`;
}

function code(text, max) {
  const one = text.replace(/\s+/g, " ").trim();
  const short = one.length > max ? one.slice(0, max) + "…" : one;
  const fence = "`".repeat(Math.max(0, ...(short.match(/`+/g) || []).map((t) => t.length)) + 1);
  return fence.length > 1 ? `${fence} ${short} ${fence}` : `\`${short}\``;
}
const cell = (text) => text.replace(/\|/g, "\\|");

// The "Tests" section of the PR.
export function forPr({ results }) {
  const out = [];
  if (results.length) {
    out.push("| Check | Command | Result | Time |", "|---|---|---|---|");
    for (const r of results) out.push(`| ${r.check} | ${cell(code(r.shown, 200))} | ${cell(outcome(r) + (r.exception ? `. Base: ${r.base.text}` : ""))} | ${r.time} |`);
  }
  if (!hasProjectTest(results)) {
    const ran = results.some((r) => r.check === "test");
    out.push(...(out.length ? [""] : []), ran ? `⚠️ Tests verified nahi: ${NO_TEST}.` : `⚠️ **Tests NOT RUN**: ${NO_TEST}`);
  }
  return out.join("\n");
}

// One line per check, for the Discord card (field limit 1024).
export function forCard({ results }) {
  const lines = results.map((r) => `${LABEL[r.check]}: ${outcome(r)}`);
  if (!results.some((r) => r.check === "test")) lines.push("Tests: ⚠️ NOT RUN");
  return lines.join("\n").slice(0, 1024);
}

export const forFailureCard = ({ results }) =>
  results.filter((r) => !r.ok).map((r) => `**${LABEL[r.check]}** ${code(r.shown, 200)}: ${outcome(r)}, ${r.time}. Base: ${r.base.text}`).join("\n").slice(0, 3000);

// Failures only, for the task history.
export const forHistory = ({ results }) =>
  results.filter((r) => !r.ok).map((r) => `${r.check}: ${r.shown.slice(0, 300)}: ${outcome(r)}, ${r.time}`).join("; ");

// Everything the calling agent needs to fix all failures in one go.
export function forAgent({ results }) {
  const out = results.map((r) => {
    const more = r.ok ? "" : `\n  Base: ${r.base.text}${r.expired ? `\n  allow_failures ki ijazat ${r.expired} ko khatam ho chuki hai.` : ""}`;
    return `- ${r.check}: ${outcome(r)}, ${r.time}\n  Command: ${r.shown}${more}`;
  });
  for (const r of results.filter((r) => !r.ok)) out.push(`\n--- ${r.check} output ---\n${r.output.slice(-2000) || "(khali)"}`);
  const baseOutput = new Set(results.map((r) => r.base?.output).filter(Boolean));
  for (const o of baseOutput) out.push(`\n--- base check output ---\n${o.slice(-1000)}`);
  return out.join("\n");
}

const MAX_FILES = 30;

// Same comparison as the PR page: since the branch left its base.
export async function changesSection(root, base) {
  const r = await git(root, "diff", "--stat=100", `origin/${base}...HEAD`);
  if (!r.ok || !r.out) return "";
  const lines = r.out.split(/\r?\n/).map((l) => l.trim());
  const total = lines.pop();
  const shown = lines.slice(0, MAX_FILES);
  if (lines.length > MAX_FILES) shown.push(` ... aur ${lines.length - MAX_FILES} files`);
  return `## Changes\n\`\`\`\n${redact([...shown, total].join("\n"))}\n\`\`\`\n\n`;
}
