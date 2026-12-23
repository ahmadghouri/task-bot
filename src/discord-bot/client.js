// The only file that loads discord.js. The MCP server must never import it.
import { Client, Events, GatewayIntentBits } from "discord.js";
import { BotError } from "../errors.js";
import { redact } from "../redact.js";
import { definitions } from "./commands.js";
import { handleCommand } from "./handle.js";

const log = (m) => console.error(`[discord-bot] ${redact(m)}`);

export function createClient(config) {
  // Guilds is not a privileged intent. Slash commands need no access to messages or members.
  const client = new Client({ intents: [GatewayIntentBits.Guilds], allowedMentions: { parse: [] } });
  client.on(Events.InteractionCreate, (interaction) => {
    if (interaction.isChatInputCommand()) handleCommand(interaction, config).catch((e) => log(`jawab nahi gaya: ${e.message}`));
  });
  client.on(Events.Error, (e) => log(e.message));
  return client;
}

export async function startBot(config) {
  const client = createClient(config);
  const ready = new Promise((r) => client.once(Events.ClientReady, r));
  try {
    await client.login(config.token);
    await ready;
    await client.application.commands.set(definitions, config.guild);
  } catch (e) {
    await client.destroy();
    if (e.code === "TokenInvalid") throw new BotError("DISCORD_LOGIN", "DISCORD_BOT_TOKEN sahi nahi. Developer Portal se naya token lein.");
    if (e.code === 50001) throw new BotError("DISCORD_LOGIN", "Bot is server mein nahi hai ya applications.commands scope nahi mila. docs/DISCORD_BOT.md wala invite link dobara chalayein.");
    throw e;
  }
  return client;
}
