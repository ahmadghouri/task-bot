// Sign-ins of the dashboard. The database holds only hashes of the tokens.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { DashboardSession, User } from "../../models/index.js";

export const SESSION_MS = 12 * 60 * 60_000;
const TOKEN = /^[\w-]{43}$/;
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const credentialOf = (user) => sha256(`credential:${user.password_hash}`);

export async function createSession(user) {
  const token = randomBytes(32).toString("base64url");
  await DashboardSession.create({ token_hash: sha256(token), user: user._id, credential: credentialOf(user), expires_at: new Date(Date.now() + SESSION_MS) });
  return token;
}

// -> the user as stored right now, without the password hash, or null. Read again on every request.
export async function findSessionUser(token) {
  if (!TOKEN.test(token ?? "")) return null;
  const session = await DashboardSession.findOne({ token_hash: sha256(token), expires_at: { $gt: new Date() } }).lean();
  if (!session) return null;
  const user = await User.findById(session.user).select("email role projects disabled +password_hash").lean();
  if (!user || user.disabled || !user.password_hash || credentialOf(user) !== session.credential) {
    await DashboardSession.deleteOne({ _id: session._id });
    return null;
  }
  return { _id: user._id, email: user.email, role: user.role, projects: user.projects ?? [], disabled: false };
}

export const endSession = (token) => (TOKEN.test(token ?? "") ? DashboardSession.deleteOne({ token_hash: sha256(token) }) : null);

// Signs the user out everywhere. -> number of sessions
export async function revokeSessions(userId, session = null) {
  return (await DashboardSession.deleteMany({ user: userId }, { session })).deletedCount;
}

// Made from the token, so it needs no storage and belongs to one session only.
export const csrfToken = (token) => sha256(`csrf:${token}`);
export function csrfMatches(token, given) {
  const want = Buffer.from(csrfToken(token));
  const got = Buffer.from(typeof given === "string" ? given : "");
  return got.length === want.length && timingSafeEqual(got, want);
}
