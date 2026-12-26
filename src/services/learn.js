// Finds lessons in what a task left behind: check runs the bot made itself, and what agents wrote in the task's memory.
// Safe to repeat: every piece of evidence has its own name and counts once.
import fs from "node:fs";
import { isConnectionError } from "../db/connection.js";
import { areaOf, filesIn, folderOf, MAX_PER_TASK } from "../domain/lessons.js";
import { git } from "../exec.js";
import { changedFiles, compareCommits, subjects } from "../git/branch.js";
import { withState } from "../memory/plan.js";
import { LessonEvidence, Project, Task, TaskReview, TestRun } from "../models/index.js";
import { redact } from "../redact.js";
import { clean } from "../reports/text.js";
import { entriesOf } from "../repositories/memory.js";
import { recordLesson, withdraw } from "./lessons.js";

const LABEL = { bug: "Problem", blocker: "Blocker", root_cause: "Root cause", fix: "Fix" };
const PART = 380; // characters of one half of a lesson
const RUNS_READ = 500;
const sentence = (text) => clean(text, PART).replace(/([^.!?…])$/, "$1.");
const FEW_FILES = 5;

// Pure. What the memory of one task teaches: problems with their solution, root causes and fixes.
// Not: an open bug (nobody knows the answer yet) and entries that were replaced.
export function fromMemory(entries) {
  const all = withState(entries);
  const bySeq = new Map(all.map((e) => [e.seq, e]));
  const latest = (e) => { while (e?.state === "superseded") e = bySeq.get(e.closed_by); return e; };
  const used = new Set();
  const found = [];
  for (const e of all) {
    if (!LABEL[e.kind] || used.has(e.seq) || ["superseded", "closing_note"].includes(e.state)) continue;
    // A solution can itself be closed by a better one: bug, then its root cause, then the fix.
    const chain = [e];
    for (let at = e; at.state === "resolved"; ) {
      at = latest(bySeq.get(at.closed_by));
      if (!at || chain.includes(at)) break;
      chain.push(at);
      used.add(at.seq);
    }
    if (["bug", "blocker"].includes(e.kind) && chain.length === 1) continue;
    const answer = chain.slice(1).map((c) => c.text).join(" / ");
    found.push({
      source: e.kind === "blocker" ? "blocker" : "bug",
      ref: `M${chain.map((c) => c.seq).join("-")}`,
      text: `${LABEL[e.kind]}: ${sentence(e.text)}${answer && ` Solution: ${sentence(answer)}`}`,
      files: filesIn(chain.map((c) => c.text).join("\n")),
      commit: chain.at(-1).commit,
    });
  }
  return found;
}

// Pure. reviews: oldest first -> serious findings that were dealt with: a later review approved the work.
export function fromReviews(reviews) {
  const approved = reviews.findLastIndex((r) => r.verdict === "approve");
  return reviews.slice(0, Math.max(approved, 0)).flatMap((r) => r.findings.flatMap((f, i) => (r.verdict !== "changes_requested" || f.severity === "minor" ? [] : [{
    source: "review", ref: `${r.seq}:${i}`, text: `Found in review: ${f.text}`, files: f.file ? [f.file] : [], commit: r.commit, note: `Round ${r.round}, ${f.severity}, approved later`,
  }])));
}

// Pure. runs: oldest first -> each time a check failed and the next run of the same command passed.
export function recovered(runs) {
  const last = new Map();
  const found = [];
  for (const run of runs) {
    const check = run.check ?? "test";
    const before = last.get(check);
    if (run.passed && before && !before.passed && before.command === run.command) found.push({ check, failed: before, passed: run });
    last.set(check, run);
  }
  return found;
}

// Files the fix touched. known: false = the record cannot say; then `files` is empty.
async function changesBetween(root, from, to) {
  if (!root || !from || !to) return { known: false, files: [], commits: [] };
  const { relation } = await compareCommits(root, from, to);
  if (relation === "same") return { known: true, files: [], commits: [] };
  if (relation !== "ahead") return { known: false, files: [], commits: [] }; // rebased, or not in this clone
  // Without merges: what came in from the base branch did not fix the check.
  const r = await git(root, "-c", "core.quotePath=false", "log", "--first-parent", "--no-merges", "--name-only", "--format=", `${from}..${to}`);
  if (!r.ok) return { known: false, files: [], commits: [] };
  return { known: true, files: [...new Set(r.out.split(/\r?\n/).filter(Boolean))], commits: await subjects(root, `${from}..${to}`, 3) };
}

async function fromCheck(root, { check, failed, passed }, taskFiles) {
  const fix = await changesBetween(root, failed.commit, passed.commit);
  const same = fix.known && !fix.files.length;
  const files = fix.known ? fix.files : taskFiles;
  const area = files.length ? areaOf(files) || "the project root" : "";
  const name = `The "${check}" check (${clean(failed.command, 120)})`;
  const text = same ? `${name} failed and later passed on the same commit: no code change fixed it.`
    : area ? `${name} failed and passed only after more work ${fix.known ? "on" : "in a task that changed"} ${area}.`
      : `${name} failed at first and passed later in the same task.`;
  const count = failed.tests_failed ? `${failed.tests_failed} failed tests` : failed.timed_out ? "timed out" : `exit code ${failed.exit_code ?? "unknown"}`;
  return {
    source: "check", ref: String(passed._id), text, files, commit: passed.commit,
    key: `check|${check}|${same ? "same commit" : area}`,
    words: "", // its own wording says nothing about a task; its files do
    note: [count, fix.commits.length && `then: ${fix.commits.map((c) => c.replace(/^\S+ /, "")).join("; ")}`].filter(Boolean).join(", "),
  };
}

// -> numbers of the lessons this task added to or made, without repeats. root: null when the project's folder is not here.
export async function learnFromTask(root, task) {
  const [entries, reviews, runs] = await Promise.all([
    entriesOf(task._id),
    TaskReview.find({ task: task._id }).sort({ seq: 1 }).lean(), // the number per task is capped
    TestRun.find({ task: task._id, source: "project" }).sort({ created_at: -1, _id: -1 }).limit(RUNS_READ).lean(),
  ]);
  const notes = fromMemory(entries);
  const checks = recovered(runs.reverse());
  const tip = checks.at(-1)?.passed.commit ?? notes.at(-1)?.commit;
  const taskFiles = root && task.base && tip ? ((await changedFiles(root, task.base, tip)) ?? []).map((f) => f.file) : [];

  // First, so a corrected text can take the place of the old one.
  const current = notes.map((n) => `${n.source}:${task._id}:${n.ref}`);
  const stale = await LessonEvidence.find({ task: task._id, source: { $in: ["bug", "blocker"] }, withdrawn_at: null, ref: { $regex: `^(bug|blocker):${task._id}:M\\d`, $nin: current } }).lean();
  for (const e of stale) await withdraw(e);

  const learned = new Set();
  const save = async (candidate) => {
    try {
      const { lesson, added } = await recordLesson(task, candidate);
      if (added && lesson.status === "active") learned.add(lesson.number);
    } catch (e) {
      if (!["LESSON_INVALID", "LESSONS_FULL"].includes(e.code)) throw e;
    }
  };
  // The whole task's files say little about one note of a big task.
  const few = taskFiles.length <= FEW_FILES ? taskFiles : [];
  for (const n of notes.slice(-MAX_PER_TASK)) await save({ ...n, files: [...new Set([...n.files, ...few])] });
  for (const r of fromReviews(reviews).slice(-MAX_PER_TASK)) await save(r);
  for (const c of checks.slice(-MAX_PER_TASK)) await save(await fromCheck(root, c, taskFiles));
  return [...learned];
}

const PER_ROUND = 5;

// Background job: tasks that were merged. Covers old tasks, pull requests made without finish_task, and a crash in it.
export async function learnFromMerged() {
  const tasks = await Task.find({ lessons_at: null, status: { $in: ["merged", "completed"] } }).sort({ _id: -1 }).limit(PER_ROUND).lean();
  for (const task of tasks) {
    try {
      const project = await Project.findById(task.project).select("paths").lean();
      await learnFromTask(project?.paths?.find((p) => fs.existsSync(p)) ?? null, task);
    } catch (e) {
      if (isConnectionError(e)) throw e; // later
      console.error(`[task-bot] lessons of TB-${task.number}: ${redact(e.message)}`); // one bad task must not hold up the rest
    }
    await Task.updateOne({ _id: task._id }, { $set: { lessons_at: new Date() } }, { timestamps: false });
  }
}
