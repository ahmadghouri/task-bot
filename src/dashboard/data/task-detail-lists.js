// Paginated lists of one task's page: history, test runs, memory. Newest first.
import { z } from "zod";
import { TaskEvent, TaskMemory, TestRun } from "../../models/index.js";
import { bool, idParam, iso, MAX_MS, multiline, num, ofTask, openTask, pageOf, pageParams, text } from "./task-detail-shared.js";

const MAX_TEXT = 5000; // the models allow no more
const MAX_RUNS = 5000; // for the summary
const MAX_MEMORY = 1000; // a task holds at most 300 memory entries

export const taskHistoryParams = z.strictObject({ id: idParam, ...pageParams });
export const taskTestRunsParams = taskHistoryParams;
// Any kind is accepted, because new ones are being added; an unknown kind finds nothing.
export const taskMemoryParams = z.strictObject({ id: idParam, ...pageParams, kind: z.string().regex(/^[a-z_]{1,40}$/).optional() });

// resume_task writes the folder of a task; a folder name with spaces would be hidden only in part.
const note = (v) => multiline(typeof v === "string" ? v.replace(/^Kaam ka folder:[^\r\n]*/, "Kaam ka folder: [local path]") : v, MAX_TEXT).text;

export async function taskHistory(access, raw) {
  const { task, params } = await openTask(access, taskHistoryParams, raw);
  return pageOf(TaskEvent, ofTask(task), { seq: -1 }, "seq type from to note created_at", params, (e) => ({
    id: String(e._id), seq: num(e.seq), type: text(e.type, 40), from: text(e.from, 40), to: text(e.to, 40), note: note(e.note), at: iso(e.created_at),
  }));
}

// Same names as in test-reports.js. Only the project's own command, run by Task Bot, is verified.
// Every other source, also one added later, is "reported": an agent says so and Task Bot ran nothing.
const ORIGIN = { project: "project_check", agent: "agent_command" };
const RAN = Object.keys(ORIGIN);
const trust = (source) => ({ verified: source === "project", origin: ORIGIN[source] ?? "reported" });

// Totals of what Task Bot ran itself, and the newest result of each check, kept apart by origin.
// Reported runs are claims: they are only counted in `reported`.
async function summarise(task) {
  const count = (value) => ({ $sum: { $cond: [{ $eq: ["$passed", value] }, 1, 0] } });
  const [rows, reported] = await Promise.all([
    TestRun.aggregate([
      { $match: { ...ofTask(task), source: { $in: RAN } } },
      { $sort: { created_at: -1, _id: -1 } },
      { $limit: MAX_RUNS + 1 },
      { $project: { check: { $ifNull: ["$check", "test"] }, source: 1, passed: 1, created_at: 1 } },
      { $group: { _id: { check: "$check", source: "$source" }, runs: { $sum: 1 }, passed: count(true), failed: count(false), last: { $first: "$passed" }, at: { $first: "$created_at" } } },
      { $sort: { "_id.check": 1, "_id.source": -1 } }, // the project's own check first
    ]).option({ maxTimeMS: MAX_MS }),
    TestRun.countDocuments({ ...ofTask(task), source: { $nin: RAN } }).maxTimeMS(MAX_MS),
  ]);
  const total = (list) => Object.fromEntries(["runs", "passed", "failed"].map((key) => [key, list.reduce((n, r) => n + r[key], 0)]));
  const all = total(rows);
  return {
    ...all,
    project_check: total(rows.filter((r) => r._id.source === "project")),
    agent_command: total(rows.filter((r) => r._id.source === "agent")),
    reported,
    checks: rows.map((r) => ({
      check: text(r._id.check, 40), ...trust(r._id.source), runs: r.runs, passed: r.passed, failed: r.failed, last_passed: bool(r.last), last_run_at: iso(r.at),
    })),
    truncated: all.runs > MAX_RUNS,
  };
}

const RUN_FIELDS = "check command source commit passed exception exit_code timed_out duration_ms tests_passed tests_failed agent note created_at";

export async function taskTestRuns(access, raw) {
  const { task, params } = await openTask(access, taskTestRunsParams, raw);
  const [list, summary] = await Promise.all([
    pageOf(TestRun, ofTask(task), { created_at: -1, _id: -1 }, RUN_FIELDS, params, (r) => ({
      id: String(r._id),
      check: text(r.check, 40) ?? "test", // unset on runs from before Phase 3
      command: text(r.command, 1000), ...trust(r.source), commit: text(r.commit, 64),
      passed: bool(r.passed), exception: text(r.exception, 300), exit_code: num(r.exit_code), timed_out: Boolean(r.timed_out), duration_ms: num(r.duration_ms),
      tests_passed: num(r.tests_passed), tests_failed: num(r.tests_failed),
      reported_by: text(r.agent, 100), note: text(r.note, 500), // only on reported runs
      output_excerpt: null, // Task Bot does not store command output: it can hold secrets no filter recognises
      at: iso(r.created_at),
    })),
    summarise(task),
  ]);
  return { ...list, summary };
}

// Entries are never changed: a newer one closes an older one by naming its number (seq).
// States: current, superseded, resolved, closing_note (it only says why an entry was closed).
async function memoryStates(task) {
  const rows = await TaskMemory.find({ ...ofTask(task), seq: { $type: "number" } })
    .select("seq kind supersedes resolves").sort({ seq: -1 }).limit(MAX_MEMORY).maxTimeMS(MAX_MS).lean();
  const kinds = new Map(rows.map((r) => [r.seq, r.kind]));
  const out = new Map(rows.map((r) => [r.seq, { state: r.resolves && kinds.get(r.resolves) === r.kind ? "closing_note" : "current", closed_by: null }]));
  for (const r of rows) if (r.supersedes || r.resolves) out.set(r.supersedes || r.resolves, { state: r.supersedes ? "superseded" : "resolved", closed_by: r.seq });
  return out;
}

export async function taskMemory(access, raw) {
  const { task, params } = await openTask(access, taskMemoryParams, raw);
  const filter = { ...ofTask(task), ...(params.kind && { kind: params.kind }) };
  const [list, states] = await Promise.all([
    pageOf(TaskMemory, filter, { created_at: -1, _id: -1 }, "seq kind text agent created_at", params, (m) => ({
      id: String(m._id), seq: num(m.seq), kind: text(m.kind, 40), text: multiline(m.text, MAX_TEXT).text, agent: text(m.agent, 100), at: iso(m.created_at),
    })),
    memoryStates(task),
  ]);
  return { ...list, items: list.items.map((m) => ({ ...m, ...(states.get(m.seq) ?? { state: "current", closed_by: null }) })) };
}
