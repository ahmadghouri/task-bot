// Whom Discord calls when a task needs them.
import { z } from "zod";
import { MENTION_SETTING, mentionUser, USER_ID } from "../../discord.js";
import { saveSetting } from "../../env.js";
import { BotError } from "../../errors.js";
import { AuditLog } from "../../models/index.js";
import { parseParams, requireOwner } from "./users-owner.js";

const params = z.strictObject({ user: z.string().trim().max(100).nullable() }); // null switches it off

export async function getMention({ actor } = {}, input) {
  parseParams(z.strictObject({}), input);
  await requireOwner(actor);
  return { user: mentionUser() || null };
}

export async function updateMention({ actor } = {}, input) {
  const { user } = parseParams(params, input);
  const actorId = await requireOwner(actor);
  if (process.env[MENTION_SETTING] !== undefined) throw new BotError("SETTING_LOCKED", `${MENTION_SETTING} is PC ke environment variable mein set hai, .env ki value kaam nahi karegi.`);
  if (user !== null && !USER_ID.test(user)) throw new BotError("MENTION_INVALID", "Yeh Discord user ID nahi. ID 17 se 20 hindson ki hoti hai.");
  saveSetting(MENTION_SETTING, user);
  await AuditLog.create({ action: `dashboard:discord.mention=${user === null ? "removed" : "set"}`, ok: true, actor: `dashboard:${actorId}` });
  return { user };
}
