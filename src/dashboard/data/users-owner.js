// Shared by the two owner-only areas, users and audit.
import { BotError } from "../../errors.js";
import { User } from "../../models/index.js";

export const ENABLED_OWNER = { role: "owner", disabled: { $ne: true } };

// Reads the user again: the document of a signed-in user can be older than a demotion.
export async function requireOwner(actor, session = null) {
  const owner = actor?._id && (await User.findOne({ _id: String(actor._id), ...ENABLED_OWNER }).select("_id").session(session).lean());
  if (!owner) throw new BotError("FORBIDDEN", "Yeh sirf owner dekh ya badal sakta hai.");
  return owner._id;
}

export function parseParams(schema, params) {
  const { success, data, error } = schema.safeParse(params ?? {});
  if (!success) throw new BotError("INVALID_PARAMS", `Ghalat filter ya value: ${error.issues.map((i) => i.path.join(".") || i.code).join(", ")}`);
  return data;
}
