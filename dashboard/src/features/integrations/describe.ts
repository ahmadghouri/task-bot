import { formatNumber } from "@/lib/format"

import type { DiscordBotIntegration, Integration } from "./types"

export interface IntegrationFact {
  label: string
  value: string
}

export interface IntegrationView {
  title: string
  description: string
  facts: IntegrationFact[]
  problem: string | null
  /** What the page cannot know about this connection. */
  note: string | null
  /** Names only. The API never returns a value. */
  settings: string[]
  setup: string
  guide: string
}

const setOrNot = (isSet: boolean) => (isSet ? "Set" : "Not set")

function botProblem({ problem, facts }: DiscordBotIntegration): string | null {
  if (!problem) return null
  const allSet =
    facts.token_set && facts.server_set && facts.users_set && facts.channels_set
  return allSet
    ? "All four settings are filled in, but at least one ID is not valid. Discord IDs are numbers with 17 to 20 digits. The bot cannot start until this is fixed."
    : "Some settings are missing. The bot cannot start until all four are set."
}

export function describeIntegration(item: Integration): IntegrationView {
  switch (item.id) {
    case "mongodb":
      return {
        title: "MongoDB",
        description: "Stores projects, tasks and their history.",
        facts: [
          {
            label: "Address",
            value: item.facts.uses_default ? "Local default" : "From MONGO_URI",
          },
          { label: "Dashboard connection", value: item.facts.connection },
        ],
        problem: item.problem
          ? "The dashboard server is not connected to the database. Check that MongoDB is running and that the address is correct."
          : null,
        note: "The connection state is for the dashboard server only. Other Task Bot processes connect separately.",
        settings: ["MONGO_URI"],
        setup:
          "Only needed if the database is not at the local default address. Restart Task Bot processes after a change.",
        guide: "docs/DATABASE.md",
      }
    case "discord_webhook":
      return {
        title: "Discord webhook",
        description: "Posts task tickets and updates to a Discord channel.",
        facts: [
          {
            label: "URL format",
            value:
              item.facts.format_valid === null
                ? "Nothing to check"
                : item.facts.format_valid
                  ? "Valid"
                  : "Not valid",
          },
        ],
        problem: item.problem
          ? "The saved value does not look like a Discord webhook URL. Copy the URL from Discord again."
          : null,
        note: "Only the format is checked. Whether Discord still accepts this webhook is unknown.",
        settings: ["DISCORD_WEBHOOK_URL"],
        setup:
          "In Discord, open the channel settings, then Integrations, Webhooks, New Webhook, and copy its URL.",
        guide: "README.md",
      }
    case "discord_bot":
      return {
        title: "Discord bot",
        description: "Answers read-only commands such as /tasks and /today.",
        facts: [
          { label: "Bot token", value: setOrNot(item.facts.token_set) },
          { label: "Server ID", value: setOrNot(item.facts.server_set) },
          {
            label: "Allowed users",
            value:
              item.facts.allowed_users === null
                ? setOrNot(item.facts.users_set)
                : formatNumber(item.facts.allowed_users),
          },
          {
            label: "Allowed channels",
            value:
              item.facts.allowed_channels === null
                ? setOrNot(item.facts.channels_set)
                : formatNumber(item.facts.allowed_channels),
          },
          { label: "Running", value: "Unknown" },
        ],
        problem: botProblem(item),
        note: "The bot is a separate process and does not report its state, so this page cannot tell whether it is running. The token is not checked with Discord.",
        settings: [
          "DISCORD_BOT_TOKEN",
          "DISCORD_GUILD_ID",
          "DISCORD_ALLOWED_USERS",
          "DISCORD_ALLOWED_CHANNELS",
        ],
        setup: "All four are required. Restart the bot after a change.",
        guide: "docs/DISCORD_BOT.md",
      }
    case "github_webhook":
      return {
        title: "GitHub webhook",
        description:
          "Updates tasks as soon as a pull request, review or check changes.",
        facts: [
          { label: "Webhook secret", value: setOrNot(item.configured) },
        ],
        problem: null,
        note: "This page cannot tell whether the webhook server is running, whether GitHub can reach it, or whether GitHub has the same secret.",
        settings: ["GITHUB_WEBHOOK_SECRET"],
        setup:
          "Use the same secret in the webhook settings of each GitHub repository. Without a secret, webhooks are off.",
        guide: "docs/WEBHOOKS.md",
      }
    case "report_timezone":
      return {
        title: "Report time zone",
        description: "Decides when a day or week starts and ends in reports.",
        facts: [
          { label: "Time zone", value: item.facts.zone ?? "Not valid" },
          {
            label: "Source",
            value:
              item.facts.source === "setting"
                ? "REPORT_TIMEZONE"
                : "System default",
          },
        ],
        problem: item.problem
          ? "The time zone name is not valid. Use an IANA name such as Asia/Karachi or Europe/London."
          : null,
        note: null,
        settings: ["REPORT_TIMEZONE"],
        setup:
          "Use an IANA name such as Asia/Karachi. If it is empty, the time zone of the computer is used.",
        guide: "docs/DISCORD_BOT.md",
      }
  }
}
