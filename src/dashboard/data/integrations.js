// "Integrations" page: is each connection set up? Read-only, and no network call is made.
// A setting is never returned, not even its length or a part of it. The one exception is a valid time zone name.
import mongoose from "mongoose";
import { z } from "zod";
import { readBotConfig } from "../../discord-bot/config.js";
import { allWebhooks, WEBHOOK_FORMAT } from "../../discord.js";
import { setting } from "../../env.js";
import { BotError } from "../../errors.js";
import { reportZone } from "../../reports/period.js";

export const integrationsParams = z.strictObject({});

const isSet = (name) => Boolean(setting(name).trim());

function mongo() {
  const configured = isSet("MONGO_URI");
  const connection = mongoose.STATES[mongoose.connection.readyState] ?? "unknown"; // this process only
  return { id: "mongodb", configured, problem: connection === "connected" ? null : "NOT_CONNECTED", facts: { connection, uses_default: !configured } };
}

// All webhooks together, also those of single projects. The format is checked, not whether Discord still accepts the webhook.
function discordWebhook() {
  const urls = allWebhooks(), configured = urls.length > 0;
  const valid = urls.every((url) => WEBHOOK_FORMAT.test(url));
  return { id: "discord_webhook", configured, problem: configured && !valid ? "FORMAT_INVALID" : null, facts: { format_valid: configured ? valid : null } };
}

const BOT_SETTINGS = { token_set: "DISCORD_BOT_TOKEN", server_set: "DISCORD_GUILD_ID", users_set: "DISCORD_ALLOWED_USERS", channels_set: "DISCORD_ALLOWED_CHANNELS" };

// The bot is a separate process that records nothing about itself, so whether it runs is not known here.
function discordBot() {
  const facts = Object.fromEntries(Object.entries(BOT_SETTINGS).map(([fact, name]) => [fact, isSet(name)]));
  const started = Object.values(facts).some(Boolean);
  let config = null;
  try {
    config = readBotConfig();
  } catch {
    // its message can repeat a wrong value, so it is dropped
  }
  return {
    id: "discord_bot", configured: Boolean(config), problem: started && !config ? "SETTINGS_INCOMPLETE" : null,
    facts: { ...facts, allowed_users: config?.users.size ?? null, allowed_channels: config?.channels.size ?? null, running: null },
  };
}

const githubWebhook = () => ({ id: "github_webhook", configured: isSet("GITHUB_WEBHOOK_SECRET"), problem: null, facts: {} });

function timeZone() {
  const configured = isSet("REPORT_TIMEZONE");
  let zone = null;
  try {
    zone = reportZone();
  } catch {
    // same here: a wrong value is not repeated
  }
  return { id: "report_timezone", configured, problem: zone ? null : "TIMEZONE_INVALID", facts: { zone, source: configured ? "setting" : "system" } };
}

// These belong to the whole installation, not to a project. A caller without any project still gets nothing.
export async function getIntegrations(ctx, params) {
  if (!Array.isArray(ctx?.projects)) throw new BotError("PROJECTS_REQUIRED", "projects ki list lazmi hai.");
  if (!integrationsParams.safeParse(params ?? {}).success) throw new BotError("PARAMS_INVALID", "Is page ka koi parameter nahi.");
  return { items: ctx.projects.length ? [mongo(), discordWebhook(), discordBot(), githubWebhook(), timeZone()] : [] };
}
