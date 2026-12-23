// "Errors" page: GitHub operations, Discord messages and webhook events that did not go through.
// Failed tool calls are in errors-calls.js.
import { z } from "zod";
import { NotificationJob, Operation, WebhookEvent } from "../../models/index.js";
import { CARD_SEQ } from "../../repositories/notifications.js";
import { describe, emptyPage, errorCleaner, iso, MAX_MS, pageOf, paging, parse, projectFilter, scope } from "./errors-common.js";

export { failedCallsParams, failureCodesParams, listFailedCalls, listFailureCodes } from "./errors-calls.js";

const STUCK_MS = 60_000;

export const failedOperationsParams = z.strictObject({ ...paging, ...projectFilter });

// failed: GitHub said no. stuck: the agent died halfway, so nobody knows if the issue or PR was created.
export async function listFailedOperations(ctx, params) {
  const p = parse(failedOperationsParams, params);
  const projects = scope(ctx, p.project);
  if (!projects.length) return emptyPage(p);
  const now = new Date();
  const { rows, ...page } = await pageOf(Operation, {
    project: { $in: projects },
    status: { $in: ["failed", "pending"] },
    // $not also matches an operation that has no lease
    $or: [{ status: "failed" }, { updated_at: { $lte: new Date(now - STUCK_MS) }, "leases.run.until": { $not: { $gt: now } } }],
  }, p, { sort: { updated_at: -1 }, select: "project task type status attempts last_error leases created_at updated_at" });
  const [about, text] = [await describe(rows, projects), errorCleaner()];
  return {
    items: rows.map((o) => ({
      id: String(o._id), ...about(o), type: o.type, state: o.status === "failed" ? "failed" : "stuck",
      retrying: o.leases?.run?.until > now, // an agent is trying it again right now
      attempts: o.attempts ?? 0, error: text(o.last_error), created_at: iso(o.created_at), updated_at: iso(o.updated_at),
    })),
    ...page,
  };
}

const STATES = { waiting: ["pending"], failed: ["failed"] };
export const notificationProblemsParams = z.strictObject({ ...paging, ...projectFilter, state: z.enum(["waiting", "failed"]).optional() });

// waiting: still in the queue, also when it is brand new. failed: Discord refused it, it is not sent again.
export async function listNotificationProblems(ctx, params) {
  const p = parse(notificationProblemsParams, params);
  const projects = scope(ctx, p.project);
  if (!projects.length) return emptyPage(p);
  const { rows, ...page } = await pageOf(NotificationJob, { project: { $in: projects }, status: { $in: STATES[p.state] ?? ["pending", "failed"] } }, p,
    { sort: { updated_at: -1 }, select: "project task seq kind status attempts next_attempt_at last_error created_at updated_at" });
  const [about, first, text] = [await describe(rows, projects), await firstInQueue(rows, projects), errorCleaner()];
  return {
    items: rows.map((n) => {
      const waiting = n.status === "pending";
      const head = waiting ? first.get(String(n.task)) ?? n : null;
      return {
        id: String(n._id), ...about(n), kind: n.kind ?? "message", state: waiting ? "waiting" : "failed", attempts: n.attempts ?? 0,
        next_retry_at: iso(head?.next_attempt_at), // in the past: due, sent as soon as a worker runs
        behind_earlier: waiting && place(head) < place(n),
        error: text(n.last_error), created_at: iso(n.created_at), updated_at: iso(n.updated_at),
      };
    }),
    ...page,
  };
}

// Same order as nextFor() in repositories/notifications.js: messages by seq, then the card.
const place = ({ seq }) => (seq === CARD_SEQ ? Infinity : seq);

// The first job of a task decides when the others can go.
async function firstInQueue(rows, projects) {
  const tasks = [...new Map(rows.filter((r) => r.status === "pending").map((r) => [String(r.task), r.task])).values()];
  if (!tasks.length) return new Map();
  const heads = await NotificationJob.aggregate([
    { $match: { task: { $in: tasks }, project: { $in: projects }, status: "pending" } },
    { $set: { last: { $eq: ["$seq", CARD_SEQ] } } },
    { $sort: { last: 1, seq: 1 } },
    { $group: { _id: "$task", seq: { $first: "$seq" }, next_attempt_at: { $first: "$next_attempt_at" } } },
  ]).option({ maxTimeMS: MAX_MS });
  return new Map(heads.map((h) => [String(h._id), h]));
}

export const failedWebhooksParams = z.strictObject({ ...paging, isOwner: z.boolean().default(false) });

// A webhook event belongs to no project, so only an owner may see it.
// SECURITY: the route must set isOwner from the signed-in session. Never copy it from the query string or the body.
export async function listFailedWebhookEvents(ctx, params) {
  const p = parse(failedWebhooksParams, params);
  const restricted = !p.isOwner;
  if (!scope(ctx).length || restricted) return { ...emptyPage(p), restricted };
  const { rows, ...page } = await pageOf(WebhookEvent, { status: "failed" }, p,
    { sort: { created_at: -1 }, select: "delivery_id event action repo attempts last_error created_at processed_at" });
  const text = errorCleaner();
  return {
    items: rows.map((e) => ({
      id: String(e._id), delivery_id: text(e.delivery_id), event: text(e.event), action: text(e.action), repo: text(e.repo),
      attempts: e.attempts ?? null, error: text(e.last_error), received_at: iso(e.created_at), failed_at: iso(e.processed_at),
    })),
    ...page, restricted,
  };
}
