// Turns any error into { status, code, message }. Only messages written for users leave the server.
import { BotError } from "../../errors.js";
import { redact } from "../../redact.js";
import { clean } from "../../reports/text.js";

export const log = (m) => console.error(`[dashboard] ${redact(m)}`);

// An error of the server itself, which knows its own status.
export class HttpError extends BotError {
  constructor(status, code, message, headers = {}) {
    super(code, message);
    this.status = status;
    this.headers = headers;
  }
}

const STATUS = { FORBIDDEN: 403, LAST_OWNER: 409, QUERY_TOO_SLOW: 503, BAD_PARAMS: 400, INVALID_PARAMS: 400, PARAMS_INVALID: 400, WEBHOOK_INVALID: 400, MENTION_INVALID: 400, WEBHOOK_REJECTED: 400, SETTING_LOCKED: 409, DUPLICATE_TASK: 409, INCIDENT_CHANGED: 409, LESSON_INVALID: 400, LESSON_CHANGED: 409, LESSON_DUPLICATE: 409, LESSONS_FULL: 409, DISCORD_UNREACHABLE: 503 };

function statusOf(e) {
  if (e instanceof HttpError) return e.status;
  if (!(e instanceof BotError)) return 500;
  if (Object.hasOwn(STATUS, e.code)) return STATUS[e.code];
  if (e.code.endsWith("_NOT_FOUND")) return 404;
  return e.code.startsWith("DATE_") ? 400 : 500;
}

export function describeError(e) {
  const status = statusOf(e);
  if (status === 500) {
    log(e?.stack || e);
    return { status, code: "INTERNAL_ERROR", message: "Server mein masla aaya. Tafseel dashboard ke terminal mein hai." };
  }
  return { status, code: e.code, message: clean(e.message, 500), headers: e.headers };
}
