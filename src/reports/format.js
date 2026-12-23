// Report data -> English Markdown for clients and team members.
import { humanDuration } from "../util.js";
import { escapeMd, link, prLink } from "./text.js";

const MAX_LINES = 15;
const STATUS = { in_progress: "in progress", testing: "tests running", testing_failed: "checks failing", review: "in review" };
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;

const day = (date, options) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(new Date(`${date}T00:00:00Z`));
const FULL = { weekday: "long", day: "numeric", month: "long", year: "numeric" };
function periodLine({ kind, from, to, zone, partial }, now) {
  const when = kind === "weekly" ? `${day(from, FULL)} to ${day(to, FULL)}` : day(from, FULL);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  return `**${when}** (${zone})${partial ? `\n_The period is not over yet. Data as of ${time}._` : ""}`;
}

const task = (t) => {
  const issue = t.issue ? ` (${link(`#${t.issue}`, t.issue_url) || `#${t.issue}`})` : "";
  return `**TB-${t.number}** ${escapeMd(t.title)}${issue}`;
};
const extra = (...parts) => { const p = parts.filter(Boolean); return p.length ? `: ${p.join(", ")}` : ""; };
const list = (items, line) => {
  const out = items.slice(0, MAX_LINES).map((t) => `- ${line(t)}`);
  if (items.length > MAX_LINES) out.push(`- ... and ${items.length - MAX_LINES} more`);
  return out;
};

const counts = (p) => [
  ["Completed", p.completed.length], ["Merged", p.merged.length], ["PRs opened", p.prs_opened.length],
  ["In progress", p.in_progress.length], ["Pending", p.pending.length], ["Blocked", p.blocked.length],
];

// [title, lines, text when there is nothing]
function sections(p) {
  const { tests, development: dev, activity } = p;
  const updates = activity.status_changes + activity.progress_updates;
  return [
    ["Completed", list(p.completed, task), "No tasks were completed in this period."],
    ["Merged changes", list(p.merged, (t) => task(t) + extra(prLink(t.pr_url))), "No changes were merged in this period."],
    ["Pull requests opened", list(p.prs_opened, (t) => task(t) + extra(prLink(t.pr_url), t.draft && "draft")), "No pull requests were opened in this period."],
    ["In progress", list(p.in_progress, (t) => task(t) + extra(STATUS[t.status], t.elapsed_ms !== null && `${humanDuration(t.elapsed_ms)} since start`)), "No tasks were in progress."],
    ["Pending", list(p.pending, task), "No tasks were waiting to start."],
    ["Blocked", list(p.blocked, (t) => `${task(t)}: ${t.reason ? escapeMd(t.reason) : "no reason recorded"}`), "No tasks were blocked."],
    ...(p.cancelled.length ? [["Cancelled", list(p.cancelled, task), ""]] : []),
    ["Test results", tests.runs ? [
      `- ${plural(tests.runs, "check run")}: ${tests.passed} passed, ${tests.failed} failed`,
      ...tests.checks.map((c) => `  - ${c.check}: ${plural(c.runs, "run")}, ${c.passed} passed, ${c.failed} failed`),
    ] : [], "No check runs were recorded in this period."],
    ["Development duration", dev.tasks ? [
      ...list(p.merged.filter((t) => t.elapsed_ms !== null), (t) => `**TB-${t.number}**: ${humanDuration(t.elapsed_ms)}`),
      `- Average for ${plural(dev.tasks, "merged task")}: ${humanDuration(dev.average_ms)}`,
      "- _Elapsed time from start to review (or merge), including idle time._",
    ] : [], "No merged tasks to measure in this period."],
    ["Recorded activity", updates || activity.agents.length ? [
      ...activity.agents.map((a) => `- ${escapeMd(a.client)}: ${plural(a.sessions, "session")}, ${plural(a.calls, "Task Bot call")}${a.failed_calls ? ` (${a.failed_calls} returned an error)` : ""}`),
      `- ${plural(activity.status_changes, "status change")} and ${plural(activity.progress_updates, "progress update")}`,
      "- _Counts what Task Bot recorded. This is not a measure of working hours._",
    ] : [], "No activity was recorded in this period."],
  ];
}

const isQuiet = (p) => sections(p).every(([, lines]) => !lines.length);
const FOOTER = "**Token usage:** unavailable (not recorded by Task Bot)";

function single(p) {
  return [
    ["## Summary", ...counts(p).map(([k, n]) => `- ${k}: ${n}`)],
    ...sections(p).map(([title, lines, none]) => [`## ${title}`, ...(lines.length ? lines : [none])]),
  ];
}

function several(projects) {
  const busy = projects.filter((p) => !isQuiet(p));
  const quiet = projects.filter(isQuiet);
  const totals = counts(projects[0]).map(([k], i) => `- ${k}: ${projects.reduce((n, p) => n + counts(p)[i][1], 0)}`);
  return [
    ["## Summary", `- Projects: ${projects.length}, ${busy.length} with activity or open tasks`, ...totals],
    ...busy.flatMap((p) => [
      [`## ${escapeMd(p.name)}`, counts(p).map(([k, n]) => `${k}: ${n}`).join(" · ")],
      ...sections(p).filter(([, lines]) => lines.length).map(([title, lines]) => [`### ${title}`, ...lines]),
    ]),
    ...(quiet.length ? [[`**No activity or open tasks:** ${quiet.map((p) => escapeMd(p.name)).join(", ")}`]] : []),
  ];
}

export function formatReport(report) {
  const { period, projects, scope } = report;
  const one = scope !== "all" && projects.length === 1;
  const blocks = [
    [`# ${period.kind === "weekly" ? "Weekly" : "Daily"} report: ${one ? escapeMd(projects[0].name) : scope === "all" ? "all projects" : "selected projects"}`, periodLine(period, report.generated_at)],
    ...(!projects.length ? [["No projects are recorded yet."]] : one ? single(projects[0]) : several(projects)),
    ...(report.truncated ? [["**Note:** there was too much data for one report, so some tasks are missing and the counts are too low."]] : []),
    [FOOTER],
  ];
  return blocks.map((b) => b.join("\n")).join("\n\n");
}
