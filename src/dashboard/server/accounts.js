// Creates users and resets passwords. Used only by npm run dashboard:user; the web server has no such route.
import { z } from "zod";
import { inTransaction, isDuplicateKey } from "../../db/connection.js";
import { BotError } from "../../errors.js";
import { AuditLog, User } from "../../models/index.js";
import { hashPassword } from "./password.js";
import { revokeSessions } from "./sessions.js";

export const ROLES = User.schema.path("role").enumValues;
export function readEmail(text) {
  const { success, data } = z.email().max(254).safeParse(String(text ?? "").trim().toLowerCase());
  if (!success) throw new BotError("EMAIL_INVALID", "Email sahi nahi.");
  return data;
}

export const findAccount = (email) => User.findOne({ email }).select("role disabled").lean();
const audit = (action, userId, session) => AuditLog.create([{ action: `dashboard:user.${action}:${userId}`, ok: true, actor: "cli" }], { session });

export async function createAccount({ email, role, password }) {
  const password_hash = await hashPassword(password);
  try {
    return await inTransaction(async (session) => {
      const [user] = await User.create([{ email, role, password_hash }], { session });
      await audit("create", user._id, session);
      return { id: String(user._id) };
    });
  } catch (e) {
    if (isDuplicateKey(e)) throw new BotError("USER_EXISTS", "Yeh user pehle se hai.");
    throw e;
  }
}

// Ends every session of the user. -> { revoked }
export async function resetPassword({ email, password }) {
  const password_hash = await hashPassword(password);
  return inTransaction(async (session) => {
    const user = await User.findOneAndUpdate({ email }, { $set: { password_hash } }, { session, returnDocument: "after" }).select("_id").lean();
    if (!user) throw new BotError("USER_NOT_FOUND", "Yeh user nahi mila.");
    const revoked = await revokeSessions(user._id, session);
    await audit("password", user._id, session);
    return { revoked };
  });
}
