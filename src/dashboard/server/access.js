// Roles and the projects a user may see. Anything unknown is denied.
import { Project } from "../../models/index.js";
import { HttpError } from "./errors.js";

const RANK = new Map([["viewer", 1], ["member", 2], ["owner", 3]]);
export const isRole = (role) => RANK.has(role);

export function requireRole(user, minimum) {
  if (!((RANK.get(user.role) ?? 0) >= (RANK.get(minimum) ?? Infinity))) throw new HttpError(403, "FORBIDDEN", "Is ki ijazat aap ke role ko nahi.");
}

// An owner sees every project; others only those on their own list.
export async function visibleProjects(user) {
  if (user.role !== "owner") return [...user.projects];
  return (await Project.find().select("_id").lean()).map((p) => p._id);
}
