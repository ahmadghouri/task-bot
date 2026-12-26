// Previews on the dashboard, for the owner only: what would run, what runs, start and stop.
import path from "node:path";
import { z } from "zod";
import { BotError } from "../../errors.js";
import { AuditLog, Preview, Project } from "../../models/index.js";
import { assertStartable, buildPreviewPlan } from "../../preview/plan.js";
import { ensureSupervisor } from "../../preview/start.js";
import { redact } from "../../redact.js";
import { lastPreview, requestPreview, stopPreview } from "../../services/previews.js";
import { HttpError } from "../server/errors.js";
import { idParam, iso, MAX_MS, multiline, num, openTask, text, webUrl } from "./task-detail-shared.js";
import { requireOwner } from "./users-owner.js";

const FIELDS = "project number active branch worktree pr_state";
const oneTask = z.strictObject({ id: idParam });
const startParams = z.strictObject({ id: idParam, hash: z.string().regex(/^[0-9a-f]{64}$/), phone: z.boolean().default(false), public: z.boolean().default(false) });

// These say what is wrong with the task or its settings, so the browser may show their code.
const known = (e) => (e instanceof BotError && !(e instanceof HttpError) && /^(PREVIEW_|CONFIG_INVALID)/.test(e.code) ? new HttpError(409, e.code, e.message) : e);

async function open(ctx, schema, params) {
  const actor = await requireOwner(ctx?.actor);
  const { task, params: given } = await openTask(ctx, schema, params, FIELDS);
  const project = await Project.findById(task.project).select("name paths").maxTimeMS(MAX_MS).lean();
  return { actor, task, project, given };
}

// The owner decides by these commands, so paths in them stay readable. Only what looks like a secret is hidden.
const commandText = (v) => (v ? redact(v) : null);
function settingsOf(plan, last) {
  const { config } = plan;
  return {
    hash: plan.hash, commit: plan.head, folder: path.basename(plan.dir),
    setup: commandText(config.setup),
    services: config.services.map((s) => ({ name: s.name, command: commandText(s.command), folder: text(s.cwd, 200), path: s.path ?? "/" })),
    env_file: config.env_file ? path.basename(config.env_file) : null,
    idle_minutes: config.idle_minutes, max_minutes: config.max_minutes, allow_public: config.allow_public,
    changed: Boolean(last && last.config_hash !== plan.config_hash), // other settings than at the last start
  };
}

const viewOf = (p) => p && {
  state: p.state, live: p.live, stopping: Boolean(p.live && p.stop_requested), phase: text(p.phase, 40),
  commit: text(p.head, 64), changed_since: Boolean(p.now && (p.now.dirty || p.now.head !== p.head)),
  urls: { local: webUrl(p.urls?.local), phone: webUrl(p.urls?.phone), public: webUrl(p.urls?.public) },
  started_at: iso(p.started_at ?? p.created_at), last_used_at: iso(p.last_used_at), ends_at: p.state === "running" ? iso(p.expires_at) : null, finished_at: iso(p.finished_at),
  code: text(p.code, 60), message: text(p.message, 1000), note: text(p.note, 500), attention: text(p.attention, 500),
  services: (p.services ?? []).map((s) => ({ name: text(s.name, 40), port: num(s.port), output: multiline(s.output, 4000).text })),
};

export async function previewDetail(ctx, params) {
  const { task, project } = await open(ctx, oneTask, params);
  const last = await lastPreview(task._id);
  let settings = null, problem = null;
  try {
    const plan = await buildPreviewPlan(task, project);
    if (!plan) problem = { code: "PREVIEW_NOT_CONFIGURED", message: null };
    else {
      settings = settingsOf(plan, last);
      assertStartable(task, plan);
    }
  } catch (e) {
    const { code, message, status } = known(e);
    if (!status) throw e;
    problem = { code, message: text(message, 500) };
  }
  return { settings, problem, preview: viewOf(last) ?? null };
}

export async function startPreview(ctx, params, { ensure = ensureSupervisor } = {}) {
  const { actor, task, project, given } = await open(ctx, startParams, params);
  const audit = (name) => AuditLog.create({ action: `dashboard:preview.${name}`, ok: true, project: task.project, task: task._id, actor: `dashboard:${actor}` });
  try {
    const plan = await buildPreviewPlan(task, project);
    if (!plan) throw new BotError("PREVIEW_NOT_CONFIGURED", "Is project mein preview set nahi.");
    assertStartable(task, plan);
    // The owner starts what was on the screen, nothing else.
    if (plan.hash !== given.hash) throw new BotError("PREVIEW_CHANGED", "Commit ya setting badal gayi hai. Dobara dekh kar start karein.");
    if (given.public && !plan.config.allow_public) throw new BotError("PREVIEW_PUBLIC_OFF", "Is project mein public link ki ijazat nahi.");
    await requestPreview(task, plan, { actor, phone: given.phone, isPublic: given.public });
  } catch (e) {
    throw known(e);
  }
  await audit(`start${given.public ? "+public" : ""}${given.phone ? "+phone" : ""}`);
  ensure();
  return { ok: true };
}

export async function endPreview(ctx, params, { ensure = ensureSupervisor } = {}) {
  const { actor, task } = await open(ctx, oneTask, params);
  const stopped = await stopPreview(task._id);
  if (stopped) await AuditLog.create({ action: "dashboard:preview.stop", ok: true, project: task.project, task: task._id, actor: `dashboard:${actor}` });
  if (stopped?.live) ensure(); // after a crash somebody has to do it
  return { ok: true };
}

// All that run now, for the pull request list. At most a few: the number is limited.
export async function livePreviews(ctx, params) {
  await requireOwner(ctx?.actor);
  if (!z.strictObject({}).safeParse(params ?? {}).success) throw new BotError("INVALID_PARAMS", "Yahan koi filter nahi.");
  const rows = await Preview.find({ live: true, project: { $in: ctx.projects } }).sort({ created_at: -1 }).limit(50).maxTimeMS(MAX_MS).lean();
  return { items: rows.map((p) => ({ task: String(p.task), ...viewOf({ ...p, services: [] }) })) };
}
