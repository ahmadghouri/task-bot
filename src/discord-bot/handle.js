// One slash command from start to finish: access check, audit entry, answer. `interaction` is a discord.js object,
// but only a few plain fields and methods are used, so tests can pass their own.
import { connectDb, isConnectionError } from "../db/connection.js";
import { BotError } from "../errors.js";
import { AuditLog } from "../models/index.js";
import { redact } from "../redact.js";
import { commands } from "./commands.js";
import { refusal } from "./config.js";
import { splitMessage } from "./split.js";

const EPHEMERAL = 64, SUPPRESS_EMBEDS = 4; // message flags of the Discord API
const NO_MENTIONS = { parse: [] };
const log = (m) => console.error(`[discord-bot] ${redact(m)}`);

async function audit(interaction, code, ms) {
  try {
    await connectDb();
    await AuditLog.create({ action: `discord:/${interaction.commandName}`, ok: !code, code, actor: `discord:${interaction.user.id}`, duration_ms: ms });
  } catch (e) {
    log(`audit log fail: ${e.message}`);
  }
}

async function answer(name, options) {
  try {
    if (!Object.hasOwn(commands, name)) throw new BotError("UNKNOWN_COMMAND", "Ye command maloom nahi.");
    await connectDb();
    return { text: await commands[name].run(options) };
  } catch (e) {
    const code = isConnectionError(e) ? "DB_UNAVAILABLE" : e instanceof BotError ? e.code : "INTERNAL";
    if (code === "DB_UNAVAILABLE" || code === "INTERNAL") log(`/${name}: ${e.stack || e.message}`); // details stay on the PC
    const text = { DB_UNAVAILABLE: "Database se rabta nahi ho saka.", INTERNAL: "Kuch ghalat ho gaya. Tafseel bot ke log mein hai." }[code] || e.message;
    return { code, text: `❌ ${text}` };
  }
}

export async function handleCommand(interaction, config) {
  const began = Date.now();
  const { channel } = interaction;
  const refused = refusal({
    guildId: interaction.guildId, userId: interaction.user.id, channelId: interaction.channelId,
    parentId: channel?.isThread?.() ? channel.parentId : undefined, // for a normal channel the parent is its category
  }, config);
  if (refused) {
    const text = refused === "CHANNEL_NOT_ALLOWED" ? "⛔ Is channel mein ye command allowed nahi." : "⛔ Aap ko is command ki ijazat nahi.";
    await interaction.reply({ content: text, flags: EPHEMERAL, allowedMentions: NO_MENTIONS });
    return audit(interaction, refused);
  }

  await interaction.deferReply(); // Discord waits only 3 seconds for the first answer
  const options = Object.fromEntries(interaction.options.data.map((o) => [o.name, o.value]));
  const { code, text } = await answer(interaction.commandName, options);
  await audit(interaction, code, Date.now() - began);
  const [first, ...rest] = splitMessage(redact(text)).map((content) => ({ content, flags: SUPPRESS_EMBEDS, allowedMentions: NO_MENTIONS }));
  await interaction.editReply(first);
  for (const message of rest) await interaction.followUp(message);
}
