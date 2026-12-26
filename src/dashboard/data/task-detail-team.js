// The coder, tester and reviewer of one task, with what the reviewer wrote. Names are what the agents said about themselves.
import { Task, TaskReview, Team } from "../../models/index.js";
import { iso, MAX_MS, multiline, num, ofTask, text } from "./task-detail-shared.js";

const MAX_REVIEWS = 10; // newest first; the rest is only counted

const toReview = (r, current) => ({
  id: String(r._id), round: num(r.round), commit: text(r.commit, 64), verdict: text(r.verdict, 40), current,
  summary: multiline(r.summary, 2000).text, reviewer: text(r.reviewer, 60), client: text(r.client, 100), same_session: Boolean(r.same_session),
  findings: (r.findings ?? []).map((f) => ({ file: text(f.file, 300), line: num(f.line), severity: text(f.severity, 40), text: multiline(f.text, 2000).text })),
  at: iso(r.created_at),
});

export async function teamDetail(task, projects) {
  const team = await Team.findOne(ofTask(task)).select("members tester_task rounds_used rounds_allowed").maxTimeMS(MAX_MS).lean();
  if (!team) return null;
  const [rows, total, tester] = await Promise.all([
    TaskReview.find(ofTask(task)).sort({ seq: -1 }).limit(MAX_REVIEWS).maxTimeMS(MAX_MS).lean(),
    TaskReview.countDocuments(ofTask(task)).maxTimeMS(MAX_MS),
    team.tester_task ? Task.findOne({ _id: team.tester_task, project: { $in: projects } }).select("number title status").maxTimeMS(MAX_MS).lean() : null,
  ]);
  return {
    members: team.members.map((m) => ({ role: text(m.role, 40), name: text(m.name, 60), client: text(m.client, 100), at: iso(m.at) })),
    tester_task: tester && { id: String(tester._id), number: num(tester.number), title: text(tester.title, 200), status: text(tester.status, 40) },
    rounds_used: num(team.rounds_used), rounds_allowed: num(team.rounds_allowed),
    // The dashboard does not read git: "outdated" is what finish_task or GitHub last showed.
    reviews: rows.map((r, i) => toReview(r, i === 0 && !task.team?.stale)),
    reviews_total: total,
  };
}
