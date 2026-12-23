// Settings and access rules of the Discord bot. Everything is denied unless it is listed.
import { setting } from "../env.js";
import { BotError } from "../errors.js";

const ID = /^\d{17,20}$/;
const HELP = "Tafseel: docs/DISCORD_BOT.md";
const missing = (name, why) => new BotError("DISCORD_CONFIG", `${name} ${why} Discord bot start nahi hua. ${HELP}`);

function idList(name, who) {
  const ids = setting(name).split(/[\s,]+/).filter(Boolean);
  if (!ids.length) throw missing(name, `khali hai, yani kisi ${who} ko ijazat nahi. Kam se kam ek ID .env mein likhein.`);
  const bad = ids.find((id) => !ID.test(id));
  if (bad) throw missing(name, `mein '${bad}' Discord ID nahi hai (17-20 hindson ka number chahiye).`);
  return new Set(ids);
}

export function readBotConfig() {
  const token = setting("DISCORD_BOT_TOKEN").trim();
  if (!token) throw missing("DISCORD_BOT_TOKEN", ".env mein set nahi.");
  const guild = setting("DISCORD_GUILD_ID").trim();
  if (!ID.test(guild)) throw missing("DISCORD_GUILD_ID", "set nahi ya sahi nahi (server ki ID chahiye).");
  return { token, guild, users: idList("DISCORD_ALLOWED_USERS", "user"), channels: idList("DISCORD_ALLOWED_CHANNELS", "channel") };
}

// Returns the reason for a refusal, or undefined. A thread counts as part of its channel.
export function refusal({ guildId, userId, channelId, parentId }, { guild, users, channels }) {
  if (guildId !== guild) return "GUILD_NOT_ALLOWED";
  if (!users.has(userId)) return "USER_NOT_ALLOWED";
  if (!channels.has(channelId) && !channels.has(parentId)) return "CHANNEL_NOT_ALLOWED";
}
