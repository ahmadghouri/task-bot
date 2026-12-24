import { Info } from "lucide-react"

import { AsyncView, Page } from "@/components/page"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { useApi } from "@/hooks/use-api"

import { DiscordChannels } from "./discord-channels"
import { IntegrationCard } from "./integration-card"
import { MentionCard } from "./mention-card"
import type { IntegrationsResponse } from "./types"

export function IntegrationsPage() {
  const integrations = useApi<IntegrationsResponse>("/api/integrations")

  return (
    <Page
      title="Discord and settings"
      description="Choose a Discord channel for each project, and see what is connected."
    >
      <AsyncView
        state={integrations}
        isEmpty={(data) => data.items.length === 0}
        emptyTitle="No integration status"
        emptyText="Integration status is available once you have access to at least one project."
      >
        {(data) => (
          <div className="flex flex-col gap-4">
            <DiscordChannels onChanged={integrations.reload} />
            <MentionCard />
            <Alert>
              <Info aria-hidden="true" />
              <AlertTitle>Configured does not mean tested</AlertTitle>
              <AlertDescription>
                It means the required settings are filled in. The Discord
                settings above can be changed here; the others are changed in
                the .env file in the Task Bot folder. Values are never shown
                here.
              </AlertDescription>
            </Alert>
            <div className="grid gap-4 lg:grid-cols-2">
              {data.items.map((item) => (
                <IntegrationCard key={item.id} integration={item} />
              ))}
            </div>
          </div>
        )}
      </AsyncView>
    </Page>
  )
}
