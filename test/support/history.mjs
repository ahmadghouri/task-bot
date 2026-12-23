// Writes tasks with a past, straight into the collections: Mongoose would stamp everything with the current time.
import { AgentSession, AuditLog, Project, Task, TaskEvent, TestRun } from "../../src/models/index.js";
import { isActive } from "../../src/domain/status.js";
import { titleKey } from "../../src/util.js";

let n = 0;
export const newProject = (name = "demo") => Project.create({ key: `history/${++n}/${name}`, name });

// events: [time, { to, note, type }]
export async function addTask(project, title, events, extra = {}) {
  const rows = events.map(([at, e]) => ({ type: e.to ? "status" : "progress", ...e, created_at: new Date(at) }));
  const status = rows.filter((e) => e.to).at(-1).to;
  const number = ++n;
  const doc = {
    project: project._id, number, title, title_key: titleKey(title), kind: "feat", agent: "Codex", status, active: isActive(status), version: rows.length,
    issue: number, branch: `feat/${number}-x`, started_at: rows[0].created_at, created_at: rows[0].created_at, updated_at: rows.at(-1).created_at, ...extra,
  };
  const { insertedId } = await Task.collection.insertOne(doc);
  await TaskEvent.collection.insertMany(rows.map((e, i) => ({ project: project._id, task: insertedId, seq: i + 1, ...e })));
  return { ...doc, _id: insertedId };
}

export const addRun = (task, at, check, passed) =>
  TestRun.collection.insertOne({ project: task.project, task: task._id, ...(check && { check }), command: "x", source: "project", passed, duration_ms: 5, created_at: new Date(at) });

export async function addCalls(project, client, session, calls) {
  await AgentSession.updateOne({ _id: session }, { $set: { client, last_seen_at: new Date() } }, { upsert: true });
  await AuditLog.collection.insertMany(calls.map(([at, ok]) => ({ project: project._id, action: "update_task", ok, session, created_at: new Date(at) })));
}
