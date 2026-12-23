// Which Discord channel each project posts to. The webhook URLs live in .env; they are written here but never returned.
import { z } from "zod";
import { checkWebhook, ownWebhook, WEBHOOK_FORMAT, webhookName, webhookOf } from "../../discord.js";
import { saveSetting, setting } from "../../env.js";
import { BotError } from "../../errors.js";
import { AuditLog, Project } from "../../models/index.js";
import { clean } from "../../reports/text.js";
import { parseParams, requireOwner } from "./users-owner.js";

const COMMON = "DISCORD_WEBHOOK_URL";

export const updateChannelParams = z.strictObject({
  id: z.union([z.literal("common"), z.string().regex(/^[a-f\d]{24}$/i)]),
  url: z.string().trim().max(500).nullable(), // null removes it
});

const source = (name) => (ownWebhook(name) ? "own" : webhookOf(name) ? "common" : "none");
const toItem = ({ _id, name }) => ({ id: String(_id), name: clean(name, 100), setting: webhookName(name), channel: source(name) });

export async function listChannels({ actor } = {}, params) {
  parseParams(z.strictObject({}), params);
  await requireOwner(actor);
  const projects = await Project.find().select("name").sort({ name: 1, _id: 1 }).lean();
  return { common: Boolean(setting(COMMON).trim()), items: projects.map(toItem) };
}

// -> { webhook: its name in Discord, or null when it was removed }
export async function updateChannel({ actor } = {}, params) {
  const { id, url } = parseParams(updateChannelParams, params);
  const actorId = await requireOwner(actor);
  const project = id === "common" ? null : await Project.findById(id).select("name").lean();
  if (id !== "common" && !project) throw new BotError("PROJECT_NOT_FOUND", "Yeh project maujood nahi.");
  const name = project ? webhookName(project.name) : COMMON;
  // A variable of the computer wins over .env, so saving would change nothing.
  if (process.env[name] !== undefined) throw new BotError("SETTING_LOCKED", `${name} is PC ke environment variable mein set hai, .env ki value kaam nahi karegi.`);

  let webhook = null;
  if (url !== null) {
    if (!WEBHOOK_FORMAT.test(url)) throw new BotError("WEBHOOK_INVALID", "Yeh Discord webhook URL nahi lagti.");
    webhook = clean(await checkWebhook(url), 100);
  }
  saveSetting(name, url);
  await AuditLog.create({ action: `dashboard:discord.channel=${url === null ? "removed" : "set"}:${id}`, ok: true, actor: `dashboard:${actorId}` });
  return { webhook };
}
