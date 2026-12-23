// POST /webhooks/github: check, store, answer. The work happens afterwards in queue.js.
import { connectDb, isDuplicateKey } from "../db/connection.js";
import { setting } from "../env.js";
import { readBody } from "../http/body.js";
import { WebhookEvent } from "../models/index.js";
import { redact } from "../redact.js";
import { parseEvent } from "./parse.js";
import { isValid, looksSigned } from "./signature.js";

const MAX_BODY = 2 * 1024 * 1024;

export const githubWebhook = (onStored) => async (req) => {
  const secret = setting("GITHUB_WEBHOOK_SECRET");
  if (!secret) return { status: 503, body: { error: "webhooks_disabled" } };
  const denied = { status: 401, body: { error: "unauthorized" } };
  const signature = req.headers["x-hub-signature-256"];
  if (!looksSigned(signature)) return denied; // without reading the body

  const raw = await readBody(req, MAX_BODY);
  if (!isValid(secret, raw, signature)) return denied;

  const event = req.headers["x-github-event"];
  const delivery_id = req.headers["x-github-delivery"];
  if (!event || !/^[\w-]{1,100}$/.test(delivery_id || "")) return { status: 400, body: { error: "bad_request" } };
  let fields;
  try {
    fields = parseEvent(event, JSON.parse(raw));
  } catch {
    return { status: 400, body: { error: "bad_request" } }; // also when the webhook sends form data instead of JSON
  }
  if (!fields) return { status: 202, body: { result: "ignored" } };

  try {
    await connectDb();
    await WebhookEvent.create({ delivery_id, ...fields });
  } catch (e) {
    if (isDuplicateKey(e)) return { status: 200, body: { result: "duplicate" } };
    console.error(`[task-bot] webhook save nahi hua: ${redact(e.message)}`);
    return { status: 503, body: { error: "unavailable" } };
  }
  onStored();
  return { status: 202, body: { result: "accepted" } };
};
