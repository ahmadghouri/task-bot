// POST /incidents: check the signature, clean, store, answer. The work happens afterwards in process.js.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { createLimiter } from "../dashboard/server/limiter.js";
import { connectDb, isDuplicateKey } from "../db/connection.js";
import { setting, settingNames } from "../env.js";
import { readBody } from "../http/body.js";
import { IncidentEvent, Project } from "../models/index.js";
import { redact } from "../redact.js";
import { looksSigned } from "../webhooks/signature.js";
import { safeText, safeType } from "./clean.js";

const MAX_BODY = 64 * 1024;
const WINDOW = 5 * 60; // seconds a signed report stays valid
const PER_MINUTE = 120; // reports of one project
const MIN_SECRET = 32;
export const KEEP_EVENT = 30 * 24 * 3600_000;
const PREFIX = "INCIDENT_SECRET_";

// "my-shop" -> INCIDENT_SECRET_MY_SHOP, the same rule as for Discord channels
export const secretName = (project) => PREFIX + project.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "");
const isUsable = (name) => setting(name).trim().length >= MIN_SECRET;
export const incidentSecrets = () => settingNames().filter((n) => n.startsWith(PREFIX) && isUsable(n));

const report = z.strictObject({
  id: z.string().regex(/^[\w-]{16,64}$/),
  type: z.string().min(1).max(200),
  message: z.string().max(2000).default(""),
  stack: z.string().max(8000).default(""),
  environment: z.string().regex(/^[\w.-]{1,30}$/).default("production"),
  release: z.string().regex(/^[\w.+/-]{1,100}$/).optional(),
  route: z.string().max(200).optional(),
  count: z.number().int().min(1).max(100_000).default(1),
});

export const sign = (secret, project, timestamp, body) => createHmac("sha256", secret).update(`${timestamp}.${project}.`).update(body).digest("hex");
const matches = (header, expected) => timingSafeEqual(Buffer.from(header.slice(7), "hex"), Buffer.from(expected, "hex"));

// An unknown project is compared too, so the answer does not tell which projects exist.
const NOBODY = randomBytes(32).toString("hex");
const DENIED = { status: 401, body: { error: "unauthorized" } };

export function incidentIntake(onStored, { perMinute = PER_MINUTE } = {}) {
  const limiter = createLimiter({ max: perMinute, windowMs: 60_000 });
  let hinted = 0;
  // The sender is told nothing, the owner sees the reason in the terminal. Once a minute, so nobody can fill it.
  const deny = (project, why) => {
    if (Date.now() - hinted > 60_000) {
      hinted = Date.now();
      console.error(`[task-bot] incident refuse hua (${project}): ${why}`);
    }
    return DENIED;
  };

  return async (req) => {
    if (!incidentSecrets().length) return { status: 503, body: { error: "incidents_disabled" } };
    const { "x-taskbot-project": project, "x-taskbot-timestamp": timestamp, "x-taskbot-signature": signature } = req.headers;
    // Refused without reading the body.
    if (!/^[\w.-]{1,100}$/.test(project || "") || !/^\d{10}$/.test(timestamp || "") || !looksSigned(signature)) return DENIED;
    if (Math.abs(Date.now() / 1000 - Number(timestamp)) > WINDOW) return deny(project, "waqt 5 minute se zyada alag hai, server ki ghari dekhein");

    const raw = await readBody(req, MAX_BODY);
    const name = secretName(project);
    const known = isUsable(name);
    if (!matches(signature, sign(known ? setting(name).trim() : NOBODY, project, timestamp, raw)) || !known)
      return deny(project, `signature sahi nahi, ya ${name} set nahi (kam se kam ${MIN_SECRET} huroof)`);

    const wait = limiter.wait(name);
    if (wait) return { status: 429, body: { error: "too_many" }, headers: { "Retry-After": String(Math.ceil(wait / 1000)) } };
    limiter.add(name);

    let input;
    try {
      input = report.safeParse(JSON.parse(raw));
    } catch {
      return { status: 400, body: { error: "bad_request" } };
    }
    if (!input.success) return { status: 400, body: { error: "bad_request", fields: input.error.issues.map((i) => i.path.join(".") || i.code).slice(0, 10) } };
    const { id, type, message, stack, route, ...rest } = input.data;

    try {
      await connectDb();
      const found = (await Project.find().select("name").lean()).filter((p) => secretName(p.name) === name);
      if (found.length !== 1) return found.length ? { status: 409, body: { error: "ambiguous_project" } } : { status: 404, body: { error: "unknown_project" } };
      await IncidentEvent.create({
        ...rest, project: found[0]._id, event_id: id, type: safeType(type), message: safeText(message, 2000), stack: safeText(stack, 8000),
        ...(route && { route: safeText(route, 200) }), expires_at: new Date(Date.now() + KEEP_EVENT),
      });
    } catch (e) {
      if (isDuplicateKey(e)) return { status: 200, body: { result: "duplicate" } };
      console.error(`[task-bot] incident save nahi hua: ${redact(e.message)}`);
      return { status: 503, body: { error: "unavailable" } };
    }
    onStored();
    return { status: 202, body: { result: "accepted" } };
  };
}
