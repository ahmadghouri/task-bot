// Writes logins and refusals to audit_logs. Successful changes are logged by the function that makes them.
import { AuditLog } from "../../models/index.js";
import { log } from "./errors.js";

// The log must not fail the request, nor hold what the client typed.
export const writeAudit = ({ action, actor, code }) =>
  AuditLog.create({ action: `dashboard:${action}`, ok: !code, code, actor: `dashboard:${actor?._id ?? "anonymous"}` }).catch((e) => log(`audit log fail: ${e.message}`));

// The same refusal is written once a minute, so repeating it cannot fill the database.
export function createRefusalAudit(everyMs = 60_000, maxKeys = 1000) {
  const last = new Map();
  return async function auditRefusal(entry) {
    const key = [entry.action, entry.actor?._id, entry.code].join("|");
    if (Date.now() - (last.get(key) ?? -Infinity) < everyMs) return;
    last.delete(key);
    if (last.size >= maxKeys) last.delete(last.keys().next().value);
    last.set(key, Date.now());
    await writeAudit(entry);
  };
}
