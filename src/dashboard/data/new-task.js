// The owner writes a task on the dashboard; an agent takes it later.
import { z } from "zod";
import { KIND_NAMES } from "../../domain/kinds.js";
import { BotError } from "../../errors.js";
import { AuditLog, Project } from "../../models/index.js";
import { queueTask } from "../../services/queue.js";
import { parseParams, requireOwner } from "./users-owner.js";

export const newTaskParams = z.strictObject({
  project: z.string().regex(/^[a-f\d]{24}$/i),
  title: z.string().trim().min(1).max(200).regex(/^[^\r\n\0]*$/),
  description: z.string().trim().max(5000).default(""),
  checklist: z.array(z.string().trim().min(1).max(300).regex(/^[^\r\n\0]*$/)).max(15).default([]),
  kind: z.enum(KIND_NAMES).default("feat"),
  priority: z.enum(["low", "medium", "high"]).default("medium"),
});

export async function createNewTask({ actor } = {}, params) {
  const { project: id, checklist, ...fields } = parseParams(newTaskParams, params);
  const actorId = await requireOwner(actor);
  const project = await Project.findById(id).lean();
  if (!project) throw new BotError("PROJECT_NOT_FOUND", "Yeh project maujood nahi.");
  const { task, problem } = await queueTask(project, { ...fields, checklist: [...new Set(checklist)] });
  await AuditLog.create({ action: "dashboard:task.create", ok: true, project: project._id, task: task._id, actor: `dashboard:${actorId}` });
  return { id: String(task._id), number: task.number, issue: task.issue ?? null, problem };
}
