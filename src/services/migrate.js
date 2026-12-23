// Imports the old .git/taskbot-state.json into MongoDB. Safe to run again: imported tasks are recognised.
import fs from "node:fs";
import { inTransaction } from "../db/connection.js";
import { KIND_NAMES } from "../domain/kinds.js";
import { isActive } from "../domain/status.js";
import { BotError } from "../errors.js";
import { NotificationJob, Project, Task, TaskEvent } from "../models/index.js";
import { redact } from "../redact.js";
import { resolveRepo } from "../repo.js";
import { readJson, titleKey } from "../util.js";
import { legacyFile, loadProject } from "./projects.js";

const STATUS = { in_progress: "in_progress", review: "review", done: "completed", closed: "cancelled" };
const date = (v) => (v && !isNaN(new Date(v)) ? new Date(v) : undefined);

function toTask(branch, t, root) {
  const status = t.status === "review" && t.draft ? "in_progress" : STATUS[t.status];
  if (!status || !t.issue || !t.title) return null;
  const kind = t.kind || branch.split("/")[0];
  return {
    title: redact(t.title).slice(0, 200), title_key: titleKey(redact(t.title)), kind: KIND_NAMES.includes(kind) ? kind : "chore",
    priority: t.priority || "medium", agent: t.agent || "AI agent", status, active: isActive(status), version: 1,
    issue: t.issue, issue_url: t.issue_url, branch, base: t.base, worktree: root,
    pr_url: t.pr_url, pr_draft: t.draft, tests_verified: t.tests_verified,
    discord: { thread_id: t.discord_thread_id, mode: t.discord_mode || (t.discord_thread_id ? "thread" : undefined) },
    started_at: date(t.started) || new Date(), finished_at: date(t.finished), import_key: `${branch}@${t.started || t.issue}`,
  };
}

export async function migrate(projectDir, { apply = false } = {}) {
  const repo = await resolveRepo(projectDir);
  const file = legacyFile(repo);
  let old;
  try {
    old = readJson(file);
  } catch (e) {
    throw new BotError("STATE_CORRUPT", `${file} parhi nahi ja saki (${e.message}). Kuch import nahi hua.`);
  }
  if (!old) return { file, found: false };

  const project = await loadProject(repo);
  const report = { file, found: true, applied: apply, imported: [], already: [], skipped: [], messages: 0 };
  const plan = [];
  for (const [branch, t] of Object.entries(old.tasks || {})) {
    const doc = toTask(branch, t, repo.root);
    if (!doc) { report.skipped.push(`${branch}: adhoora record`); continue; }
    if (await Task.exists({ project: project._id, import_key: doc.import_key })) { report.already.push(branch); continue; }
    if (doc.active && (await Task.exists({ project: project._id, active: true, $or: [{ issue: doc.issue }, { title_key: doc.title_key }, { branch }] }))) {
      report.skipped.push(`${branch}: isi issue/title/branch ka task MongoDB mein chal raha hai`);
      continue;
    }
    if (doc.active && plan.some((p) => p.doc.active && (p.doc.issue === doc.issue || p.doc.title_key === doc.title_key))) {
      report.skipped.push(`${branch}: file mein isi issue/title ka doosra chalta task hai`);
      continue;
    }
    const jobs = (old.discord_queue || []).filter((q) => q.branch === branch && q.payload);
    report.imported.push(`${branch}: ${t.status} -> ${doc.status}${jobs.length ? `, ${jobs.length} Discord message` : ""}`);
    report.messages += jobs.length;
    plan.push({ doc, jobs });
  }
  if (!apply) return report;

  report.backup = `${file}.backup-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  fs.copyFileSync(file, report.backup, fs.constants.COPYFILE_EXCL);

  await inTransaction(async (session) => {
    for (const { doc, jobs } of plan) {
      const p = await Project.findByIdAndUpdate(project._id, { $inc: { task_seq: 1 } }, { returnDocument: "after", session }).lean();
      const ids = { project: project._id };
      const [task] = await Task.create([{ ...doc, ...ids, number: p.task_seq, version: 1 + jobs.length }], { session });
      await TaskEvent.create([{ ...ids, task: task._id, seq: 1, type: "imported", to: doc.status, note: "JSON file se import" }], { session });
      if (jobs.length)
        await NotificationJob.create(jobs.map((q, i) => ({ ...ids, task: task._id, seq: 2 + i, payload: redact(q.payload) })), { session, ordered: true });
    }
    await Project.updateOne({ _id: project._id }, { $set: { legacy_imported_at: new Date() } }, { session });
  });
  return report;
}
