// Response of GET /api/integrations (src/dashboard/data/integrations.js).
interface IntegrationBase<Id extends string, Problem extends string, Facts> {
  id: Id
  configured: boolean
  problem: Problem | null
  facts: Facts
}

export type MongoIntegration = IntegrationBase<
  "mongodb",
  "NOT_CONNECTED",
  { connection: string; uses_default: boolean }
>

export type DiscordWebhookIntegration = IntegrationBase<
  "discord_webhook",
  "FORMAT_INVALID",
  { format_valid: boolean | null }
>

export type DiscordBotIntegration = IntegrationBase<
  "discord_bot",
  "SETTINGS_INCOMPLETE",
  {
    token_set: boolean
    server_set: boolean
    users_set: boolean
    channels_set: boolean
    allowed_users: number | null
    allowed_channels: number | null
    running: null
  }
>

export type GithubWebhookIntegration = IntegrationBase<
  "github_webhook",
  never,
  Record<string, never>
>

export type TimeZoneIntegration = IntegrationBase<
  "report_timezone",
  "TIMEZONE_INVALID",
  { zone: string | null; source: "setting" | "system" }
>

export type Integration =
  | MongoIntegration
  | DiscordWebhookIntegration
  | DiscordBotIntegration
  | GithubWebhookIntegration
  | TimeZoneIntegration

export interface IntegrationsResponse {
  items: Integration[]
}

// Response of GET /api/discord-channels (src/dashboard/data/discord-channels.js).
export interface DiscordChannel {
  id: string
  name: string
  /** Name of the line in .env. */
  setting: string
  channel: "own" | "common" | "none"
}

export interface DiscordChannelsResponse {
  common: boolean
  items: DiscordChannel[]
}
