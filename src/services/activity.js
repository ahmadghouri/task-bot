import { randomUUID } from "node:crypto";
import os from "node:os";
import { AgentSession, AuditLog } from "../models/index.js";

export const session = randomUUID();
let seen = false;

// Bookkeeping must never fail the tool call it describes.
const quiet = (p) => p.catch((e) => console.error(`[task-bot] activity log fail: ${e.message}`));

export async function logCall({ action, client, meta, code, ms }) {
  const refs = { ...(meta.project && { project: meta.project }), ...(meta.task && { task: meta.task }) };
  seen = true;
  await quiet(AgentSession.updateOne(
    { _id: session },
    { $set: { client: client || "unknown", last_seen_at: new Date(), ...refs }, $setOnInsert: { host: os.hostname(), pid: process.pid } },
    { upsert: true }
  ));
  await quiet(AuditLog.create({ action, ok: !code, code, session, duration_ms: ms, ...refs }));
}

export const endSession = () => (seen ? quiet(AgentSession.updateOne({ _id: session }, { $set: { ended_at: new Date() } })) : undefined);
