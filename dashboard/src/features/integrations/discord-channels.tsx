import { useState } from "react"

import { AsyncView } from "@/components/page"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item"
import { useApi } from "@/hooks/use-api"

import { ChannelDialog, type ChannelTarget } from "./channel-dialog"
import type { DiscordChannel, DiscordChannelsResponse } from "./types"

const WHERE: Record<DiscordChannel["channel"], string> = {
  own: "Posts to its own channel.",
  common: "Posts to the common channel.",
  none: "Posts nowhere. Add a webhook here or for the common channel.",
}

export function DiscordChannels({ onChanged }: { onChanged: () => void }) {
  const channels = useApi<DiscordChannelsResponse>("/api/discord-channels")
  const [target, setTarget] = useState<ChannelTarget | null>(null)

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Discord channels</h2>
        </CardTitle>
        <CardDescription>
          Choose where the tickets of each project go. A project without its own
          webhook uses the common channel.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <AsyncView state={channels}>
          {(data) => (
            <ItemGroup className="gap-2">
              {[
                {
                  id: "common",
                  name: "Common channel",
                  isSet: data.common,
                  text: "For every project without its own webhook.",
                },
                ...data.items.map((p) => ({
                  id: p.id,
                  name: p.name,
                  isSet: p.channel === "own",
                  text: WHERE[p.channel],
                })),
              ].map((row) => (
                <Item key={row.id} variant="outline" role="listitem">
                  <ItemContent>
                    <ItemTitle className="flex-wrap [overflow-wrap:anywhere]">
                      {row.name}
                      <Badge variant={row.isSet ? "secondary" : "outline"}>
                        {row.isSet ? "Webhook set" : "No webhook"}
                      </Badge>
                    </ItemTitle>
                    <ItemDescription>{row.text}</ItemDescription>
                  </ItemContent>
                  <ItemActions>
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`${row.isSet ? "Change" : "Add"} webhook for ${row.name}`}
                      onClick={() => setTarget(row)}
                    >
                      {row.isSet ? "Change" : "Add webhook"}
                    </Button>
                  </ItemActions>
                </Item>
              ))}
              {data.items.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  No project yet. Run setup_project in a project and it appears
                  here.
                </p>
              )}
            </ItemGroup>
          )}
        </AsyncView>
      </CardContent>
      {target && (
        <ChannelDialog
          target={target}
          onClose={() => setTarget(null)}
          onSaved={() => {
            channels.reload()
            onChanged()
          }}
        />
      )}
    </Card>
  )
}
