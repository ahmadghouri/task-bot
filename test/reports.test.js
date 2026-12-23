import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { before, test } from "node:test";
import { AuditLog, Task } from "../src/models/index.js";
import { collectReport } from "../src/reports/collect.js";
import { formatReport } from "../src/reports/format.js";
import { periodFor, reportZone } from "../src/reports/period.js";
import { clean } from "../src/reports/text.js";
import { createTask, transition } from "../src/services/tasks.js";
import { BOT, db, makeRepo } from "./support/harness.mjs";
import { addCalls, addRun, addTask, newProject } from "./support/history.mjs";

before(db);

const zone = "Asia/Karachi"; // UTC+5
const now = new Date("2026-03-20T12:00:00Z");
const day = (date, over) => periodFor("daily", { date, zone, now, ...over });
const report = async (projects, period, at = now) => collectReport({ period, projects: projects?.map((p) => p._id), now: at });
const one = async (p, date) => (await report([p], day(date))).projects[0];
const numbers = (list) => list.map((t) => t.number);

test("a day starts at local midnight, a week on Monday", () => {
  const d = day("2026-03-10");
  assert.deepEqual([d.start.toISOString(), d.end.toISOString()], ["2026-03-09T19:00:00.000Z", "2026-03-10T19:00:00.000Z"]);
  assert.equal(periodFor("daily", { zone, now: new Date("2026-03-10T19:30:00Z") }).from, "2026-03-11", "today is the local date");
  for (const date of ["2026-03-09", "2026-03-12", "2026-03-15"]) {
    const w = periodFor("weekly", { date, zone, now });
    assert.deepEqual([w.from, w.to, (w.end - w.start) / 3600_000], ["2026-03-09", "2026-03-15", 168]);
  }
  assert.equal(periodFor("weekly", { date: "2026-01-01", zone, now }).from, "2025-12-29");
});
test("DST: short and long days, and a day that starts at 01:00", () => {
  const hours = (kind, date, zone) => { const p = periodFor(kind, { date, zone, now: new Date("2026-12-01T00:00:00Z") }); return (p.end - p.start) / 3600_000; };
  assert.equal(hours("daily", "2026-03-29", "Europe/London"), 23);
  assert.equal(hours("daily", "2026-10-25", "Europe/London"), 25);
  assert.equal(hours("weekly", "2026-03-29", "Europe/London"), 167);
  const cairo = periodFor("daily", { date: "2024-04-26", zone: "Africa/Cairo", now });
  assert.deepEqual([cairo.start.toISOString(), cairo.end.toISOString()], ["2024-04-25T22:00:00.000Z", "2024-04-26T21:00:00.000Z"]);
  const saoPaulo = periodFor("daily", { date: "2018-02-17", zone: "America/Sao_Paulo", now }); // 24:00 went back to 23:00
  assert.equal((saoPaulo.end - saoPaulo.start) / 3600_000, 25);
});
test("wrong dates and time zones are refused", () => {
  for (const date of ["2026-02-30", "10-03-2026", "x"]) assert.throws(() => day(date), { code: "DATE_INVALID" });
  assert.throws(() => day("2026-03-21"), { code: "DATE_IN_FUTURE" });
  assert.equal(periodFor("weekly", { date: "2026-03-22", zone, now }).from, "2026-03-16", "the current week is fine");
  process.env.REPORT_TIMEZONE = "Mars/Base";
  assert.throws(reportZone, { code: "TIMEZONE_INVALID" });
  delete process.env.REPORT_TIMEZONE;
});

test("local paths in every form are hidden, normal text stays", () => {
  const home = os.homedir();
  for (const p of ["/c/Users/Name/app/a.log", "/mnt/c/Users/Name/a", "\\\\PC\\Users\\Name\\a", "file:///home/name/a", "/home/name/a", "C:\\work\\a.log", home + path.sep + "a.log", home.replaceAll("\\", "/")])
    assert.equal(clean(`see ${p} now`), "see [local path] now", p);
  for (const s of ["https://github.com/home/users/pull/3", "src/home/page.js", "and/or 5/6"]) assert.equal(clean(s), s);
});
test("a merge counts on the day it happened, not when it was noticed", async () => {
  const p = await newProject();
  const t = await addTask(p, "Late notice", [
    ["2026-03-10T05:00:00Z", { to: "in_progress" }],
    ["2026-03-11T05:00:00Z", { to: "merged" }],
  ], { merged_at: new Date("2026-03-10T07:00:00Z") });
  const tenth = await one(p, "2026-03-10");
  assert.deepEqual([numbers(tenth.merged), tenth.in_progress, tenth.development.average_ms], [[t.number], [], 2 * 3600_000]);
  assert.deepEqual((await one(p, "2026-03-11")).merged, []);
});

test("a past report keeps the state of that day after the task moved on", async () => {
  const p = await newProject();
  const url = "https://github.com/x/demo/pull/7";
  const t = await addTask(p, "Add login", [
    ["2026-03-09T20:00:00Z", { to: "planning", type: "created" }],
    ["2026-03-10T05:00:00Z", { to: "in_progress" }],
    ["2026-03-10T08:00:00Z", { to: "blocked", note: "first reason" }],
    ["2026-03-10T09:00:00Z", { note: "API key ka intezar" }],
    ["2026-03-10T09:30:00Z", { note: "Kaam ka folder: C:/Users/someone/demo" }],
    ["2026-03-11T05:00:00Z", { to: "in_progress" }],
    ["2026-03-11T09:00:00Z", { to: "review", note: `PR ${url}` }],
    ["2026-03-12T05:00:00Z", { note: `PR ${url}. lint FAIL` }], // finish_task ran again
    ["2026-03-12T10:00:00Z", { to: "merged" }],
    ["2026-03-12T10:01:00Z", { to: "completed" }],
  ], { started_at: new Date("2026-03-10T05:00:00Z"), pr_url: url });

  assert.deepEqual((await report([p], day("2026-03-09"))).projects[0].pending, [], "did not exist yet");
  const tenth = await one(p, "2026-03-10");
  assert.equal(tenth.blocked[0].reason, "API key ka intezar");
  assert.deepEqual([tenth.completed, tenth.merged, tenth.prs_opened, tenth.in_progress], [[], [], [], []]);
  const eleventh = await one(p, "2026-03-11");
  assert.deepEqual([eleventh.in_progress[0].status, eleventh.prs_opened[0].pr_url, eleventh.prs_opened[0].draft], ["review", url, false]);
  const twelfth = await one(p, "2026-03-12");
  assert.deepEqual([numbers(twelfth.completed), numbers(twelfth.merged), twelfth.prs_opened, twelfth.in_progress], [[t.number], [t.number], [], []]);
  assert.equal(twelfth.development.average_ms, 28 * 3600_000, "start to review");
  const later = await one(p, "2026-03-13");
  assert.deepEqual([later.completed, later.merged, later.in_progress], [[], [], []]);
  const week = (await report([p], periodFor("weekly", { date: "2026-03-10", zone, now }))).projects[0];
  assert.deepEqual([week.completed.length, week.merged.length, week.prs_opened.length, week.blocked.length], [1, 1, 1, 0]);
});
test("cancelled, reopened and imported tasks are not reported as finished work", async () => {
  const p = await newProject();
  await addTask(p, "Reopened", [["2026-03-10T05:00:00Z", { to: "in_progress" }], ["2026-03-10T06:00:00Z", { to: "cancelled" }], ["2026-03-10T07:00:00Z", { to: "in_progress" }]]);
  const gone = await addTask(p, "Dropped", [["2026-03-10T05:00:00Z", { to: "in_progress" }], ["2026-03-10T06:00:00Z", { to: "cancelled" }]]);
  await addTask(p, "Old", [["2026-03-10T05:00:00Z", { to: "completed", type: "imported" }]]);
  const r = await one(p, "2026-03-10");
  assert.deepEqual([numbers(r.cancelled), r.in_progress.length, r.completed.length], [[gone.number], 1, 0]);
});
test("test runs and agent activity are counted inside the period only", async () => {
  const p = await newProject();
  const t = await addTask(p, "T", [["2026-03-10T05:00:00Z", { to: "in_progress" }]]);
  for (const [at, check, ok] of [["2026-03-10T06:00:00Z", "test", true], ["2026-03-10T07:00:00Z", undefined, false], ["2026-03-10T07:00:00Z", "lint", true], ["2026-03-10T19:00:00Z", "test", true]]) await addRun(t, at, check, ok);
  await addCalls(p, "claude-code", "s1", [["2026-03-10T06:00:00Z", true], ["2026-03-10T06:01:00Z", false], ["2026-03-12T06:00:00Z", true]]);
  await addCalls(p, "claude-code", "s2", [["2026-03-10T08:00:00Z", true]]);
  await AuditLog.collection.insertOne({ project: p._id, action: "webhook", ok: true, created_at: new Date("2026-03-10T06:00:00Z") }); // no agent
  const r = await one(p, "2026-03-10");
  assert.deepEqual(r.tests, { runs: 3, passed: 2, failed: 1, checks: [{ check: "lint", runs: 1, passed: 1, failed: 0 }, { check: "test", runs: 2, passed: 1, failed: 1 }] });
  assert.deepEqual(r.activity.agents, [{ client: "claude-code", sessions: 2, calls: 3, failed_calls: 1 }]);
  const text = formatReport(await report([p], day("2026-03-10")));
  assert.match(text, /3 check runs: 2 passed, 1 failed/);
  assert.match(text, /claude-code: 2 sessions, 3 Task Bot calls \(1 returned an error\)/);
  assert.match(text, /not a measure of working hours/);
});
test("the real services produce a history the report understands", async () => {
  const p = await newProject();
  let t = await createTask(p, { title: "Live", kind: "feat", status: "in_progress", started_at: new Date() });
  t = await transition(t, "review", { note: "PR https://github.com/x/demo/pull/9 (draft)" });
  await transition(t, "merged");
  const at = new Date();
  const [r] = (await report([p], periodFor("daily", { zone, now: at }), at)).projects;
  assert.deepEqual([r.merged.length, r.prs_opened[0].draft, r.completed.length], [1, true, 0]);
});

test("empty period: every section says so and no number is invented", async () => {
  const r = await report([await newProject("empty")], day("2026-03-10"));
  const text = formatReport(r);
  assert.match(text, /^# Daily report: empty\n\*\*Tuesday,? 10 March 2026\*\* \(Asia\/Karachi\)/);
  for (const s of ["No tasks were completed", "No changes were merged", "No pull requests", "No tasks were in progress", "No tasks were blocked", "No check runs", "No merged tasks to measure", "No activity was recorded"]) assert.ok(text.includes(s), s);
  assert.match(text, /Token usage:\*\* unavailable/);
  assert.equal(r.token_usage, null);
  assert.doesNotMatch(text, /NaN|undefined|null|not over yet/);
  assert.match(formatReport(await report([], day("2026-03-10"))), /No projects are recorded/);
});
test("several projects: totals, one part per project, quiet ones in one line, equal names kept apart", async () => {
  const [a, b, quiet] = [await newProject("shop"), await newProject("shop"), await newProject("quiet")];
  await addTask(a, "In A", [["2026-03-10T05:00:00Z", { to: "in_progress" }]]);
  await addTask(b, "In B", [["2026-03-10T05:00:00Z", { to: "blocked" }]]);
  const text = formatReport(await report([a, b, quiet], day("2026-03-10")));
  assert.match(text, /Projects: 3, 2 with activity/);
  assert.match(text, /- In progress: 1\n- Pending: 0\n- Blocked: 1/);
  assert.equal(text.match(/^## \d+\/shop$/gm).length, 2);
  assert.match(text, /In B.*: no reason recorded/);
  assert.match(text, /No activity or open tasks:\*\* quiet/);
  const all = await report(undefined, day("2026-03-10"));
  assert.equal(all.scope, "all");
  assert.ok(all.projects.length >= 3);
});
test("secrets, local folders and Markdown in task text do not reach the report", async () => {
  const p = await newProject();
  await addTask(p, "Fix *bold* [x](http://evil) API_TOKEN=abcdef123", [["2026-03-10T05:00:00Z", { to: "blocked", note: "see C:\\Users\\Some One\\app\\a.log\nand /home/someone/x password: hunter22" }]]);
  const r = await report([p], day("2026-03-10"));
  for (const text of [formatReport(r), JSON.stringify(r)]) assert.doesNotMatch(text, /abcdef123|hunter22|Some One|someone/);
  assert.match(formatReport(r), /Fix \\\*bold\\\* \\\[x\\\]/);
  assert.ok(!clean("M" + "a".repeat(25) + ".Gabcde." + "b".repeat(38)).includes("bbbb"), "Discord bot token");
  assert.equal(clean("see https://github.com/x/home/a and/or 10:30"), "see https://github.com/x/home/a and/or 10:30");
});
test("long lists are shortened with the real rest count", async () => {
  const p = await newProject();
  for (let i = 0; i < 18; i++) await addTask(p, `Task ${i}`, [["2026-03-10T05:00:00Z", { to: "planning" }]]);
  assert.match(formatReport(await report([p], day("2026-03-10"))), /- Pending: 18[\s\S]*- \.\.\. and 3 more/);
});

test("MCP tools and command line give the same report", async (t) => {
  const x = makeRepo(t);
  const s = await x.server({ REPORT_TIMEZONE: "Asia/Karachi" });
  await s.start("Report me");
  assert.equal(await Task.countDocuments({ title: "Report me" }), 1);
  const daily = await s.call("get_daily_report");
  assert.match(daily.text, /^# Daily report: [\s\S]*not over yet[\s\S]*Report me/);
  assert.match((await s.call("get_weekly_report")).text, /^# Weekly report: /);
  assert.match((await s.call("get_daily_report", { all_projects: true, project_dir: "Z:/nowhere" })).text, /^# Daily report: all projects/);
  assert.equal((await s.call("get_daily_report", { date: "2026-13-01" })).code, "DATE_INVALID");

  const cli = (...args) => spawnSync(process.execPath, [path.join(BOT, "scripts/report.js"), ...args], { encoding: "utf8", env: { ...process.env, REPORT_TIMEZONE: "Asia/Karachi" } });
  const own = cli("daily", "--project", x.dir);
  assert.equal(own.status, 0, own.stderr);
  assert.match(own.stdout, /^# Daily report: [\s\S]*Report me/);
  assert.match(cli("weekly", "--all", "--date", "2026-03-10").stdout, /^# Weekly report: all projects\n\*\*Monday,? 9 March 2026 to Sunday,? 15 March 2026/);
  for (const bad of [["monthly"], ["daily", "--nope"]]) {
    const r = cli(...bad);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Istemal/);
  }
});
