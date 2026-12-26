// Works through stored GitHub events. An event only says "look at this task": services/refresh.js asks GitHub
// for the current state, so processing one twice, late or in another order has no extra effect.
import { Project, WebhookEvent } from "../models/index.js";
import { redact } from "../redact.js";
import { findByBranch, findByIssue } from "../repositories/tasks.js";
import { deliver, retryDelay } from "../services/notifications.js";
import { refreshTask } from "../services/refresh.js";

const CLAIM_MS = 3 * 60_000; // after a crash the event is free again once this is over
const MAX_ATTEMPTS = 20; // about half a day
const TRUST_GITHUB_AFTER = 5; // attempts
const CHECKS = ["check_suite", "check_run"];

const claim = () =>
  WebhookEvent.findOneAndUpdate(
    { status: "received", next_attempt_at: { $lte: new Date() } },
    { $set: { next_attempt_at: new Date(Date.now() + CLAIM_MS) }, $inc: { attempts: 1 } },
    { sort: { next_attempt_at: 1 }, returnDocument: "after" }
  ).lean();

const settle = (filter, status) => WebhookEvent.updateMany({ ...filter, status: "received" }, { $set: { status, processed_at: new Date() }, $unset: { last_error: 1 } });

async function findTask({ repo, branch, issue, pr_url }) {
  const project = await Project.findOne({ key: repo }).select("_id").lean();
  if (!project) return null;
  const task = await (issue ? findByIssue(project._id, issue) : findByBranch(project._id, branch));
  return task && !(pr_url && task.pr_url && pr_url !== task.pr_url) ? task : null;
}

async function handle(ev) {
  let task;
  try {
    task = await findTask(ev);
    if (!task) return await settle({ _id: ev._id }, "ignored");
    const asked = new Date();
    const at = ev.attempts <= TRUST_GITHUB_AFTER ? ev.at : undefined;
    const r = await refreshTask(task._id, {
      repo: ev.repo, prUrl: ev.pr_url, checkIssue: Boolean(ev.issue), reopened: ev.action === "reopened",
      ...(ev.issue ? { issue_at: at } : { pr_at: at }),
    });
    if (r.error) throw r.error;
    await settle({ _id: ev._id }, "processed");
    // One answer from GitHub covers every check that had finished before it.
    if (CHECKS.includes(ev.event)) await settle({ repo: ev.repo, branch: ev.branch, event: { $in: CHECKS }, created_at: { $lt: asked } }, "processed");
  } catch (e) {
    const last_error = redact(`${e.code || e.name}: ${e.message}`).slice(0, 500);
    const next = ev.attempts >= MAX_ATTEMPTS ? { status: "failed", processed_at: new Date() } : { next_attempt_at: new Date(Date.now() + retryDelay(ev.attempts - 1)) };
    await WebhookEvent.updateOne({ _id: ev._id, status: "received" }, { $set: { last_error, ...next } });
  }
  if (task) await deliver(task._id);
}

// Works through stored items. claim() -> the next one or null; handle() must not throw for a single bad item.
export function workQueue(name, claim, handle) {
  let stopped = false;
  let running;
  let again = false;
  const drain = async () => {
    do {
      again = false;
      for (let ev; !stopped && (ev = await claim()); ) await handle(ev);
    } while (again && !stopped);
  };
  return {
    // One loop per process. Safe to call at any time.
    run() {
      again = true;
      return (running ||= drain()
        .catch((e) => console.error(`[task-bot] ${name}: ${redact(e.message)}`))
        .finally(() => { running = undefined; }));
    },
    async stop() {
      stopped = true;
      await running;
    },
  };
}

export const eventQueue = () => workQueue("webhook queue", claim, handle);
