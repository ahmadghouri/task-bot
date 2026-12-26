// The live ticket: the first Discord message of a task. Always built from the saved task, so it shows the latest state.
import { KINDS } from "../domain/kinds.js";
import { clean, escapeMd } from "../reports/text.js";
import { humanDuration } from "../util.js";

// A change to one of these updates the card.
export const CARD_FIELDS = ["status", "agent", "branch", "checklist", "checklist_done", "tests_summary", "tests_verified", "pr_url", "pr_draft", "review", "ci", "team", "preview"];

const STATUS = {
  backlog: ["⚪ Backlog", 0x95a5a6],
  planning: ["⚪ Planning", 0x95a5a6],
  in_progress: ["🟠 In Progress", 0xe67e22],
  testing: ["🔵 Testing", 0x3498db],
  testing_failed: ["🔴 Tests Failed", 0xe74c3c],
  blocked: ["⛔ Blocked", 0xe74c3c],
  review: ["🟣 Review", 0x2ecc71],
  merged: ["✅ Merged", 0x9b59b6],
  completed: ["✅ Completed", 0x9b59b6],
  cancelled: ["⚫ Cancelled", 0x95a5a6],
};
export const REVIEW = { approved: "✅ Approved", changes_requested: "🔁 Changes requested" };
export const CI = { pending: "⏳ Pending", passed: "✅ Passed", failed: "❌ Failed", none: "⚪ No check ran", unknown: "❔ Unknown" };
// A verdict is always shown with its commit: it says nothing about any other.
function agentReview({ round, max_rounds, verdict, commit, stale }) {
  if (!verdict) return "⏳ Abhi nahi hua";
  const what = verdict === "approve" ? "✅ Approved" : `🔁 Changes requested, round ${round}/${max_rounds}`;
  return `${what} (${commit.slice(0, 7)})${stale ? ". ⚠️ Is ke baad naye commit aaye, dobara review chahiye" : ""}`;
}
const FIELD_MAX = 1024;
const names = (list) => list.map((n) => escapeMd(clean(n, 100))).join(", ");
const ciText = ({ state, sha }) => `${CI[state]} (${sha.slice(0, 7)})`;
export const ciFields = (ci) => [
  { name: "CI", value: ciText(ci), inline: true },
  ...(ci.failed?.length ? [{ name: "CI fail", value: names(ci.failed.map((f) => f.name)).slice(0, FIELD_MAX), inline: false }] : []),
  ...(ci.missing?.length ? [{ name: "CI ka intezar", value: names(ci.missing).slice(0, FIELD_MAX), inline: false }] : []),
];

function checklist({ checklist: items = [], checklist_done: done = [] }) {
  const lines = items.map((i) => `${done.includes(i) ? "✅" : "⬜"} ${i.length > 200 ? i.slice(0, 199) + "…" : i}`);
  let text = "";
  for (const [i, line] of lines.entries()) {
    if (text.length + line.length > FIELD_MAX - 30) return `${text}... aur ${lines.length - i}`;
    text += line + "\n";
  }
  return text.trim();
}

function duration(task) {
  if (!task.started_at) return "-";
  const working = task.active && task.status !== "review"; // a draft PR has a finished_at too
  const end = task.merged_at || (working ? null : task.finished_at);
  if (end) return humanDuration(end - task.started_at);
  if (!task.active) return "-";
  return `shuru <t:${Math.floor(task.started_at / 1000)}:R>`; // Discord keeps this up to date
}

// The card itself is built when the message is sent.
export const ticket = (task, content = "New development task") => ({ card: true, content, threadName: `#${task.issue} ${task.title}` });

const tests = (t) => t.tests_summary || (t.tests_verified ? "✅ passed" : "Abhi nahi chale");

export function taskCard(task, projectName) {
  const [status, color] = STATUS[task.status];
  const todo = checklist(task);
  const field = (name, value, inline = true) => ({ name, value: String(value).slice(0, FIELD_MAX), inline });
  return {
    title: `#${task.issue} ${task.title}`.slice(0, 256),
    description: (task.description || "").slice(0, 350),
    color,
    fields: [
      field("Project", projectName),
      field("Agent", task.agent),
      field("Priority", task.priority[0].toUpperCase() + task.priority.slice(1)),
      field("Type", KINDS[task.kind].display),
      field("Status", status),
      field("Duration", duration(task)),
      field("Branch", task.branch ? "`" + task.branch + "`" : "Kaam shuru hone par banegi", false),
      ...(todo ? [field("Acceptance criteria", todo, false)] : []),
      field("Tests", tests(task), false),
      field("Pull Request", task.pr_url ? task.pr_url + (task.pr_draft ? " (draft)" : "") : "Abhi nahi bana", false),
      ...(REVIEW[task.review] ? [field("Code review", REVIEW[task.review])] : []),
      ...(task.team ? [field("Agent review", agentReview(task.team))] : []),
      ...(task.ci ? ciFields(task.ci) : []),
      ...(task.preview ? [field("Preview", `🟢 ${task.preview.url || "Chal raha hai, sirf task-bot wale PC par"} (${task.preview.sha?.slice(0, 7)})`, false)] : []),
      field("Issue", task.issue_url || `#${task.issue}`, false),
    ],
  };
}
