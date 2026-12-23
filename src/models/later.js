// Schemas for later phases. Nothing writes to these yet.
import { define, ObjectId } from "./shared.js";

// Phase 6: dashboard access
export const User = define("User", "users", {
  email: { type: String, required: true, lowercase: true, trim: true },
  role: { type: String, enum: ["owner", "member", "viewer"], default: "viewer" },
  projects: [{ type: ObjectId, ref: "Project" }],
  disabled: { type: Boolean, default: false },
}, [[{ email: 1 }, { unique: true }]]);
