// Data of the daily and weekly report page. The report itself comes from src/reports. Never syncs with GitHub.
import mongoose from "mongoose";
import { z } from "zod";
import { BotError } from "../../errors.js";
import { collectReport } from "../../reports/collect.js";
import { formatReport } from "../../reports/format.js";
import { addDays, dateIn, periodFor } from "../../reports/period.js";
import { clean } from "../../reports/text.js";

const FIRST_DATE = "1000-01-01"; // periodFor refuses anything older

export const reportParams = z.strictObject({
  kind: z.enum(["daily", "weekly"]).default("daily"),
  date: z.iso.date().optional(), // any day of the period, today when it is missing
  project: z.string().regex(/^[a-f\d]{24}$/i).optional(), // only this one of the visible projects
});

// collectReport reads a missing list as "all projects", so nothing but a real list of ids may reach it.
function visible(projects) {
  if (!Array.isArray(projects) || !projects.every((id) => id instanceof mongoose.Types.ObjectId))
    throw new BotError("PROJECTS_REQUIRED", "Projects ki list zaroori hai.");
  return projects;
}

// The report copies stored links as they are. Drop credentials, query and anything that is not a web address.
function webUrl(value) {
  if (typeof value !== "string" || !URL.canParse(value)) return null;
  const { protocol, origin, pathname } = new URL(value);
  const url = origin + pathname;
  return /^https?:$/.test(protocol) && clean(url, 2000) === url ? url : null;
}

const pick = (from, keys) => Object.fromEntries(keys.map((k) => [k, from[k] ?? null]));
const tasks = (list, ...keys) => list.map((t) => ({
  ...pick(t, ["id", "number", "title", "issue", ...keys]),
  issue_url: webUrl(t.issue_url),
  ...(keys.includes("pr_url") && { pr_url: webUrl(t.pr_url) }),
}));

// Whitelist: a field added to the report later stays hidden until it is added here.
const safeProject = (p) => ({
  id: p.id,
  name: p.name,
  completed: tasks(p.completed, "at"),
  merged: tasks(p.merged, "at", "pr_url", "elapsed_ms"),
  prs_opened: tasks(p.prs_opened, "at", "pr_url", "draft"),
  in_progress: tasks(p.in_progress, "status", "since", "elapsed_ms"),
  pending: tasks(p.pending, "status", "since"),
  blocked: tasks(p.blocked, "status", "since", "reason"),
  cancelled: tasks(p.cancelled, "at"),
  tests: { ...pick(p.tests, ["runs", "passed", "failed"]), checks: p.tests.checks.map((c) => pick(c, ["check", "runs", "passed", "failed"])) },
  development: pick(p.development, ["tasks", "total_ms", "average_ms"]),
  activity: {
    ...pick(p.activity, ["status_changes", "progress_updates"]),
    agents: p.activity.agents.map((a) => pick(a, ["client", "sessions", "calls", "failed_calls"])),
  },
});

function neighbours({ kind, zone, from, to }, now) {
  const previous = addDays(from, kind === "weekly" ? -7 : -1);
  const next = addDays(to, 1);
  return { previous_date: previous >= FIRST_DATE ? previous : null, next_date: next <= dateIn(zone, now) ? next : null };
}

// `now` comes from the server or a test, never from the user.
export async function getReport({ projects, now = new Date() } = {}, params = {}) {
  let ids = visible(projects);
  const parsed = reportParams.safeParse(params);
  if (!parsed.success) throw new BotError("PARAMS_INVALID", `Report ki ye values sahi nahi: ${parsed.error.issues.map((i) => i.path.join(".") || "params").join(", ")}`);
  const { kind, date, project } = parsed.data;
  const period = periodFor(kind, { date, now });
  if (project) ids = ids.filter((id) => id.equals(project));

  const raw = await collectReport({ period, projects: ids, now });
  // Same answer for a project that does not exist and one the caller may not see.
  if (project && !raw.projects.length) throw new BotError("PROJECT_NOT_FOUND", "Project nahi mila.");
  const report = {
    period: pick(raw.period, ["kind", "zone", "from", "to", "start", "end", "partial"]),
    ...pick(raw, ["generated_at", "scope", "token_usage", "truncated"]),
    projects: raw.projects.map(safeProject),
  };
  const markdown = formatReport(report); // from the safe copy, so both show the same
  return { report: JSON.parse(JSON.stringify(report)), markdown, ...neighbours(period, now) }; // dates -> ISO text
}
