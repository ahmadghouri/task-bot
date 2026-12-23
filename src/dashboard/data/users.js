// Dashboard users, for owners only. Accounts, passwords and sessions are made elsewhere.
import { z } from "zod";
import { inTransaction } from "../../db/connection.js";
import { BotError } from "../../errors.js";
import { AuditLog, Project, User } from "../../models/index.js";
import { clean } from "../../reports/text.js";
import { revokeSessions } from "../server/sessions.js";
import { ENABLED_OWNER, parseParams, requireOwner } from "./users-owner.js";

const FIELDS = "email role projects disabled created_at"; // a whitelist: password and session fields never leave the database
const id = z.string().regex(/^[a-f\d]{24}$/i).toLowerCase();

export const listUsersParams = z.strictObject({
  page: z.number().int().min(1).max(100_000).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});

export const updateUserParams = z.strictObject({
  id,
  role: z.enum(User.schema.path("role").enumValues).optional(),
  projects: z.array(id).max(200).transform((ids) => [...new Set(ids)]).optional(), // replaces the whole list
  disabled: z.boolean().optional(),
}).refine((p) => p.role !== undefined || p.projects || p.disabled !== undefined, { path: ["role|projects|disabled"] });

async function toItems(users, session = null) {
  const ids = users.flatMap((u) => u.projects ?? []);
  const projects = await Project.find({ _id: { $in: ids } }).select("name").session(session).lean();
  const names = new Map(projects.map((p) => [String(p._id), clean(p.name, 100)]));
  return users.map((u) => ({
    id: String(u._id), email: u.email, role: u.role ?? null, disabled: Boolean(u.disabled),
    projects: (u.projects ?? []).map((p) => ({ id: String(p), name: names.get(String(p)) ?? null })),
    created_at: u.created_at?.toISOString() ?? null,
  }));
}

export async function listUsers({ actor } = {}, params) {
  const { page, pageSize } = parseParams(listUsersParams, params);
  await requireOwner(actor);
  const [users, total] = await Promise.all([
    User.find().select(FIELDS).sort({ email: 1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    User.countDocuments(),
  ]);
  return { items: await toItems(users), total, page, pageSize };
}

// Two transactions that remove two different owners write different documents, so neither would see the other.
// Each one therefore also writes to an owner who stays: if that owner is being removed too, one of them must retry.
async function keepAnOwner(actorId, target, session) {
  const stays = actorId.equals(target._id) ? { $ne: target._id } : actorId;
  const owner = await User.findOne({ ...ENABLED_OWNER, _id: stays }).select("updated_at").session(session).lean();
  if (!owner) throw new BotError("LAST_OWNER", "Yeh aakhri chalu owner hai. Pehle kisi aur ko owner banao.");
  // Always a new value: MongoDB skips a write that changes nothing.
  const updated_at = new Date(Math.max(Date.now(), (owner.updated_at?.getTime() ?? 0) + 1));
  await User.updateOne({ _id: owner._id }, { $set: { updated_at } }, { session, timestamps: false });
}

// AuditLog has no field for the user that was changed, so it is part of the action.
function findChanges(user, { role, projects, disabled }) {
  const before = (user.projects ?? []).map(String);
  const set = {};
  const actions = [];
  if (role !== undefined && role !== user.role) { set.role = role; actions.push(`dashboard:user.role=${role}:${user._id}`); }
  if (disabled !== undefined && disabled !== Boolean(user.disabled)) { set.disabled = disabled; actions.push(`dashboard:user.disabled=${disabled}:${user._id}`); }
  if (projects && (projects.length !== before.length || projects.some((p) => !before.includes(p)))) {
    set.projects = projects;
    actions.push(`dashboard:user.projects=${projects.length}:${user._id}`);
  }
  return { set, actions };
}

// -> { user, changed: names of the fields that changed }
export async function updateUser({ actor } = {}, params) {
  const p = parseParams(updateUserParams, params);
  return inTransaction(async (session) => {
    const actorId = await requireOwner(actor, session);
    const user = await User.findById(p.id).select(FIELDS).session(session).lean();
    if (!user) throw new BotError("USER_NOT_FOUND", "Yeh user nahi mila.");
    const { set, actions } = findChanges(user, p);

    if (set.projects && (await Project.countDocuments({ _id: { $in: set.projects } }).session(session)) !== set.projects.length)
      throw new BotError("PROJECT_NOT_FOUND", "In mein se koi project maujood nahi.");
    const wasOwner = user.role === "owner" && !user.disabled;
    if (wasOwner && ((set.role && set.role !== "owner") || set.disabled)) await keepAnOwner(actorId, user, session);

    if (actions.length) {
      await User.updateOne({ _id: user._id }, { $set: set }, { session, runValidators: true });
      if (set.disabled) await revokeSessions(user._id, session); // enabling the user later must not revive an old login
      await AuditLog.insertMany(actions.map((action) => ({ action, ok: true, actor: `dashboard:${actorId}` })), { session });
    }
    const [item] = await toItems([{ ...user, ...set }], session);
    return { user: item, changed: Object.keys(set) };
  });
}
