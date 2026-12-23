// Check runs (lint, typecheck, test, build): a list, pass rate per check, one run.
import { z } from "zod";
import { BotError } from "../../errors.js";
import { Task, TestRun } from "../../models/index.js";
import { CHECKS } from "../../quality/config.js";
import { periodFor, reportZone } from "../../reports/period.js";
import { findPage, iso, LIMITS, MAX_ROWS, number, objectId, paging, parseParams, projectRefs, scopeOf, text } from "./pulls-common.js";

const day = z.iso.date().optional(); // YYYY-MM-DD in the report time zone; both ends are included
const filters = { project: objectId.optional(), check: z.enum(CHECKS).optional(), from: day, to: day };
const inOrder = (schema) => schema.refine((p) => !p.from || !p.to || p.from <= p.to, { path: ["from"], message: "must not be after 'to'" });

export const listTestRunsParams = inOrder(z.strictObject({
  ...filters, result: z.enum(["passed", "failed"]).optional(), trust: z.enum(["verified", "unverified"]).optional(),
  origin: z.enum(["project_check", "agent_command", "reported"]).optional(), ...paging,
}));
export const checkPassRatesParams = inOrder(z.strictObject(filters));
export const getTestRunParams = z.strictObject({ id: objectId });

const FIELDS = "project task check command source commit passed exception exit_code timed_out duration_ms tests_passed tests_failed agent note created_at";

// Only the project's own command, run by Task Bot, is proof. Every other source, also one added later, is unverified.
const VERIFIED = "project";
const ORIGIN = { project: "project_check", agent: "agent_command" }; // anything else: "reported", Task Bot did not run it

// The same split as `origin` of a run: an unknown or missing source is a report.
function sourceOf(origin) {
  const source = Object.keys(ORIGIN).find((s) => ORIGIN[s] === origin);
  return source ? { source } : { source: { $nin: Object.keys(ORIGIN) } };
}

// `now` is moved so that a range may end in the future.
const dayOf = (date, zone) => periodFor("daily", { date, zone, now: new Date(Date.parse(date) + 2 * 86_400_000) });

function filterOf(projects, { project, check, from, to, result, trust, origin }) {
  const zone = reportZone();
  const filter = {
    project: scopeOf(projects, project),
    ...(check && { check: check === "test" ? { $in: ["test", null] } : check }), // runs from before Phase 3 have no check
    ...(result && { passed: result === "passed" }),
    ...(trust && { source: trust === "verified" ? VERIFIED : { $ne: VERIFIED } }),
    ...(origin && { $and: [sourceOf(origin)] }), // $and: trust may ask for a source as well
    ...((from || to) && { created_at: { ...(from && { $gte: dayOf(from, zone).start }), ...(to && { $lt: dayOf(to, zone).end }) } }),
  };
  return { filter, period: { from: from ?? null, to: to ?? null, zone } };
}

const toRun = (r, names, tasks, commandLength) => ({
  id: String(r._id), project: names.get(String(r.project)) ?? null, task: tasks.get(String(r.task)) ?? null,
  check: text(r.check, 60) ?? "test",
  result: { true: "passed", false: "failed" }[r.passed] ?? "unknown",
  verified: r.source === VERIFIED, origin: ORIGIN[r.source] ?? "reported",
  allowed_failure: text(r.exception), // the user's reason; the run still counts as failed
  command: text(r.command, commandLength), commit: text(r.commit, 64), // null: not tied to a commit
  exit_code: number(r.exit_code), timed_out: r.timed_out === true, duration_ms: number(r.duration_ms),
  tests_passed: number(r.tests_passed), tests_failed: number(r.tests_failed),
  reported_by: text(r.agent, 100), note: text(r.note, 500), // only on reported runs
  created_at: iso(r.created_at),
});

async function describe(runs, project, commandLength) {
  const [names, tasks] = await Promise.all([
    projectRefs(runs.map((r) => r.project)),
    Task.find({ _id: { $in: runs.map((r) => r.task) }, project }, null, LIMITS).select("number title").lean(),
  ]);
  const byId = new Map(tasks.map((t) => [String(t._id), { id: String(t._id), number: t.number, title: text(t.title, 200) }]));
  return runs.map((r) => toRun(r, names, byId, commandLength));
}

export async function listTestRuns({ projects } = {}, params) {
  const p = parseParams(listTestRunsParams, params);
  const { filter, period } = filterOf(projects, p);
  const found = await findPage(TestRun, filter, { ...p, select: FIELDS, sort: { created_at: -1, _id: -1 } });
  return { ...found, items: await describe(found.items, filter.project, 200), period };
}

const count = (value) => ({ $sum: { $cond: [{ $eq: ["$passed", value] }, 1, 0] } });
const NONE = { runs: 0, passed: 0, failed: 0 };
const GROUP = { $switch: { branches: Object.entries(ORIGIN).map(([source, origin]) => ({ case: { $eq: ["$source", source] }, then: origin })), default: "reported" } };

// The three origins are never added together; only project_check is verified. pass_rate is 0 to 1, null without runs.
// Reported runs are claims, so they get counts but no pass rate.
// truncated: only the newest MAX_ROWS runs were counted.
export async function checkPassRates({ projects } = {}, params) {
  const { filter, period } = filterOf(projects, parseParams(checkPassRatesParams, params));
  const [rows, found] = await Promise.all([
    TestRun.aggregate([
      { $match: filter },
      { $sort: { created_at: -1 } },
      { $limit: MAX_ROWS },
      { $group: { _id: { check: { $ifNull: ["$check", "test"] }, origin: GROUP }, runs: { $sum: 1 }, passed: count(true), failed: count(false) } },
    ]).option(LIMITS),
    TestRun.countDocuments(filter, { limit: MAX_ROWS + 1, ...LIMITS }),
  ]);
  const checks = new Map();
  for (const { _id, runs, passed, failed } of rows) {
    const c = checks.get(_id.check) ?? { check: text(_id.check, 60), project_check: { ...NONE, pass_rate: null }, agent_command: { ...NONE, pass_rate: null }, reported: NONE };
    const rate = passed + failed ? passed / (passed + failed) : null;
    c[_id.origin] = { runs, passed, failed, ...(_id.origin !== "reported" && { pass_rate: rate }) };
    checks.set(_id.check, c);
  }
  const place = (c) => (CHECKS.includes(c.check) ? CHECKS.indexOf(c.check) : CHECKS.length);
  return { checks: [...checks.values()].sort((a, b) => place(a) - place(b) || a.check.localeCompare(b.check)), period, truncated: found > MAX_ROWS };
}

export async function getTestRun({ projects } = {}, params) {
  const { id } = parseParams(getTestRunParams, params);
  const project = scopeOf(projects);
  const run = await TestRun.findOne({ _id: id, project }, null, LIMITS).select(FIELDS).lean();
  if (!run) throw new BotError("TEST_RUN_NOT_FOUND", "This check run was not found.");
  const [item] = await describe([run], project, 1000);
  // Task Bot never stores command output: it can hold secrets that no filter recognises.
  return { ...item, output: null, output_recorded: false };
}
