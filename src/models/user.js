// Dashboard users and their sign-ins.
import { define, ObjectId } from "./shared.js";

export const User = define("User", "users", {
  email: { type: String, required: true, lowercase: true, trim: true },
  role: { type: String, enum: ["owner", "member", "viewer"], default: "viewer" },
  projects: [{ type: ObjectId, ref: "Project" }],
  disabled: { type: Boolean, default: false },
  password_hash: { type: String, select: false }, // scrypt; only loaded when asked for by name
}, [[{ email: 1 }, { unique: true }]]);

export const DashboardSession = define("DashboardSession", "dashboard_sessions", {
  token_hash: { type: String, required: true }, // the token itself is only in the browser's cookie
  user: { type: ObjectId, ref: "User", required: true },
  credential: { type: String, required: true }, // marks the password used: another password ends the session
  expires_at: { type: Date, required: true },
}, [
  [{ token_hash: 1 }, { unique: true }],
  [{ user: 1 }],
  [{ expires_at: 1 }, { expireAfterSeconds: 0 }],
]);
