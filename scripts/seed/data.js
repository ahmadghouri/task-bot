// Demo rows for every page of the dashboard. All names and links are invented.
import { AgentSession, AuditLog, Incident, IncidentEvent, Lesson, LessonEvidence, NotificationJob, Operation, Project, Task, TaskEvent, TaskMemory, TestRun, WebhookEvent } from "../../src/models/index.js";
import { lessonKey, wordsIn } from "../../src/domain/lessons.js";
import { isActive } from "../../src/domain/status.js";
import { titleKey } from "../../src/util.js";

const HOUR = 3_600_000;
const AGENTS = ["Claude Code", "Codex", "Cursor"];
const KINDS = ["feat", "fix", "docs", "chore"];
const PRIORITIES = ["low", "medium", "high"];
const FLOWS = {
  backlog: ["backlog"],
  planning: ["backlog", "planning"],
  in_progress: ["planning", "in_progress"],
  testing: ["in_progress", "testing"],
  testing_failed: ["in_progress", "testing", "testing_failed"],
  blocked: ["in_progress", "blocked"],
  review: ["in_progress", "testing", "review"],
  merged: ["in_progress", "testing", "review", "merged"],
  completed: ["in_progress", "testing", "review", "merged", "completed"],
  cancelled: ["in_progress", "cancelled"],
};
const TITLES = ["Login page", "Export orders", "Fix total rounding", "Search filter", "Email template", "Slow report query", "Dark mode", "Upload limit", "Price history", "Setup guide"];

// Checked against the schemas, then written directly: Mongoose would stamp every row with the current time.
async function insert(Model, rows) {
  const docs = rows.map((r) => new Model(r));
  for (const d of docs) await d.validate();
  await Model.collection.insertMany(docs.map((d, i) => ({ ...d.toObject(), created_at: rows[i].created_at, ...(rows[i].updated_at && { updated_at: rows[i].updated_at }) })));
  return docs;
}

function buildTask(project, repo, i, now) {
  const status = Object.keys(FLOWS)[i % 10];
  const flow = FLOWS[status];
  const number = i + 1;
  const start = now - (i * 11 + 8) * HOUR;
  const at = (n) => new Date(start + n * HOUR);
  const hasPr = flow.includes("review");
  const kind = KINDS[i % 4];
  const title = `${TITLES[i % 10]}${i >= 10 ? ` ${Math.floor(i / 10) + 1}` : ""}`;
  return {
    flow, at,
    task: {
      project: project._id, number, title, title_key: titleKey(title), description: `Demo task: ${title}.`, checklist: ["Code", "Tests"], kind, priority: PRIORITIES[i % 3], labels: [kind],
      agent: AGENTS[i % 3], status, active: isActive(status), version: flow.length, issue: number, issue_url: `${repo}/issues/${number}`, branch: `${kind}/${number}-demo`, base: "main",
      ...(hasPr && { pr_url: `${repo}/pull/${100 + number}`, pr_draft: i % 4 === 0, tests_verified: true, finished_at: at(flow.indexOf("review")) }),
      ...(flow.includes("merged") && { merged_at: at(flow.indexOf("merged")) }), ...(status === "completed" && { completed_at: at(flow.length - 1) }),
      started_at: at(0), created_at: at(0), updated_at: at(flow.length - 1),
    },
  };
}

async function addTasks(project, repo, count, now) {
  const built = Array.from({ length: count }, (_, i) => buildTask(project, repo, i, now));
  const tasks = await insert(Task, built.map((b) => b.task));
  const each = (fn) => tasks.flatMap((t, i) => fn({ project: project._id, task: t._id }, built[i], i));

  await insert(TaskEvent, each((ids, { flow, at }) => flow.map((to, n) => ({
    ...ids, seq: n + 1, type: n ? "status" : "created", ...(n && { from: flow[n - 1] }), to, ...(to === "blocked" && { note: "API key ka intezar" }), created_at: at(n),
  }))));
  await insert(TestRun, each((ids, { flow, at }, i) => (flow.includes("testing") ? ["lint", "test", "build"] : []).map((check, n) => {
    const passed = !(flow.includes("testing_failed") && check === "test");
    return { ...ids, check, command: `npm run ${check}`, source: "project", commit: String(i + 1).padStart(40, "a"), passed, exit_code: passed ? 0 : 1, duration_ms: 1500 * (n + 1) + i * 90, ...(check === "test" && { tests_passed: passed ? 42 : 40, tests_failed: passed ? 0 : 2 }), created_at: at(1) };
  })));
  await insert(TaskMemory, each((ids, { at }, i) => ["requirement", "decision", "next_step"].map((kind, n) => ({ ...ids, seq: n + 1, kind, text: `Demo ${kind} for task ${i + 1}.`, agent: AGENTS[i % 3], created_at: at(0) }))));
  await insert(NotificationJob, each((ids, { at }, i) => {
    const status = i % 5 === 0 ? "failed" : i % 5 === 1 ? "pending" : "sent";
    return [{ ...ids, seq: 1, payload: { content: "Demo" }, status, attempts: status === "failed" ? 5 : 1, ...(status === "failed" && { last_error: "Discord 503" }), ...(status === "sent" && { sent_at: at(0) }), next_attempt_at: at(1), created_at: at(0), updated_at: at(0) }];
  }));
  await insert(Operation, each((ids, { at }, i) => [{ ...ids, key: `demo:${ids.task}`, type: i % 2 ? "pr_create" : "issue_create", status: i % 6 === 0 ? "failed" : "succeeded", attempts: 1, ...(i % 6 === 0 && { last_error: "GitHub 502" }), created_at: at(0), updated_at: at(0) }]));
  return tasks;
}

const LESSONS = [
  ["check", 'The "test" check (npm test) failed and passed only after more work on src/cart.', "2 failed tests", ["src/cart/total.js"]],
  ["bug", "Problem: Totals are wrong for refunds. Solution: Refunds are stored as negative amounts, add them.", null, ["src/orders/refund.js"]],
  ["blocker", "Blocker: The export needs an API key. Solution: The key is in the password manager, ask the owner.", null, []],
  ["agent", "The upload limit is set in the proxy as well as in the app", "A 5 MB file was still refused", []],
];

async function addLessons(project, tasks, now) {
  const at = (n) => new Date(now - (n * 30 + 2) * HOUR);
  const lessons = await insert(Lesson, LESSONS.map(([kind, text, , files], i) => ({ project: project._id, number: i + 1, kind, text, keys: [lessonKey(text)], words: wordsIn(text), files, task_kinds: ["feat"], repeats: LESSONS.length - i, last_seen_at: at(i), status: i === 3 ? "archived" : "active", created_at: at(i), updated_at: at(i) })));
  await insert(LessonEvidence, lessons.flatMap((l, i) => tasks.slice(0, l.repeats).map((t, n) => ({ project: project._id, task: t._id, lesson: l._id, source: l.kind, ref: `demo:${i}:${n}`, note: LESSONS[i][2] ?? undefined, created_at: at(i + n) }))));
}

async function addAgents(project, tasks, now) {
  const sessions = AGENTS.map((client, i) => ({ _id: `demo-${project._id}-${i}`, client, host: "demo-pc", pid: 1000 + i, project: project._id, task: tasks[i]._id, last_seen_at: new Date(now - i * 5 * HOUR), ...(i && { ended_at: new Date(now - i * 5 * HOUR) }), created_at: new Date(now - (i * 5 + 3) * HOUR), updated_at: new Date(now - i * 5 * HOUR) }));
  await insert(AgentSession, sessions);
  await insert(AuditLog, tasks.flatMap((t, i) => ["start_task", "update_task", "finish_task"].map((action, n) => {
    const ok = (i + n) % 4 !== 0;
    return { action, ok, ...(!ok && { code: "CHECKS_FAILED" }), project: project._id, task: t._id, session: sessions[i % 3]._id, duration_ms: 200 + i * 10, created_at: new Date(now - (i * 7 + n) * HOUR) };
  })));
}

async function addIncidents(project, tasks, now) {
  const at = (hours) => new Date(now - hours * HOUR);
  const later = new Date(now + 30 * 24 * HOUR);
  const base = { project: project._id, environments: ["production"], releases: ["v1"], first_seen_at: at(90) };
  const incidents = await insert(Incident, [
    { ...base, type: "TypeError", message: "Cannot read properties of undefined (reading 'total')", frames: ["src/orders.js:42", "src/routes/checkout.js:10"], count: 17, last_seen_at: at(1), task: tasks[0]._id, ticket_at: at(90) },
    { ...base, type: "Error", message: "Order {n} not found", frames: ["src/orders.js:88"], count: 4, last_seen_at: at(5), task: tasks[7]._id, state: "resolved", resolved_how: "merged", resolved_at: at(20), ticket_at: at(80) },
    { ...base, type: "MongoServerError", message: "E{n} duplicate key error collection: shop.users", frames: ["src/users.js:12"], count: 2, last_seen_at: at(9), held_at: at(9), expires_at: later },
    { ...base, type: "AbortError", message: "The operation was aborted", frames: [], count: 230, last_seen_at: at(2), state: "ignored", expires_at: later },
  ].map((row, i) => ({ ...row, fingerprint: String(i + 1).repeat(64), created_at: at(90), updated_at: row.last_seen_at })));
  await insert(IncidentEvent, incidents.flatMap((incident, i) => [0, 1, 2].map((n) => ({
    project: project._id, incident: incident._id, event_id: `demo-report-${i}-${n}-00000000`, type: incident.type, message: incident.message.replace("{n}", String(1000 + n)), environment: "production", release: "v1", route: "GET /orders/:id",
    stack: [`${incident.type}: ${incident.message}`, ...incident.frames.map((f) => `    at handler (${f}:5)`)].join("\n"), status: "processed", expires_at: later, created_at: at(n + 1), updated_at: at(n + 1),
  }))));
}

// -> the projects
export async function seed(now = Date.now()) {
  const names = ["shop", "billing"];
  const created_at = new Date(now - 60 * 24 * HOUR);
  const projects = await insert(Project, names.map((name) => ({ key: `github.com/example/${name}`, name, base_branch: "main", test_command: "npm test", protected_branches: ["main"], discord: { enabled: true }, task_seq: 30, lesson_seq: LESSONS.length, created_at, updated_at: created_at })));
  for (const [i, project] of projects.entries()) {
    const tasks = await addTasks(project, `https://github.com/example/${names[i]}`, i ? 12 : 30, now);
    await addAgents(project, tasks, now);
    await addIncidents(project, tasks, now);
    await addLessons(project, tasks, now);
  }
  const repo = WebhookEvent.schema.path("repo") && { repo: projects[0].key }; // a field the webhook server needs
  await insert(WebhookEvent, ["processed", "ignored", "failed", "processed"].map((status, i) => ({ delivery_id: `demo-${i}`, event: i % 2 ? "issues" : "pull_request", ...repo, status, ...(status === "failed" && { last_error: "Demo error" }), created_at: new Date(now - i * HOUR), updated_at: new Date(now - i * HOUR) })));
  return projects;
}
