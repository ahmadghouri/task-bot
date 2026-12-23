import { useState } from "react"

import { TaskLink } from "@/components/links"
import { AsyncView } from "@/components/page"
import { StatusBadge } from "@/components/status"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item"
import { useApi } from "@/hooks/use-api"
import { useProject } from "@/hooks/use-project"
import { formatDateTime, formatRelative } from "@/lib/format"

import { eventLabel } from "./home-data"
import type { ActivityEvent, ActivityPage } from "./types"

const STEP = 6
const MOST = 100 // the most the API returns

function Event({ event: e }: { event: ActivityEvent }) {
  return (
    <Item role="listitem" className="px-0">
      <ItemContent className="min-w-0">
        <ItemTitle className="flex-wrap">
          {e.task ? <TaskLink task={e.task} /> : "Deleted task"}
          {e.to ? (
            <StatusBadge status={e.to} />
          ) : (
            <span className="font-normal">{eventLabel(e.type)}</span>
          )}
        </ItemTitle>
        {e.note && <ItemDescription>{e.note}</ItemDescription>}
        <p className="text-xs text-muted-foreground">
          {e.project?.name && `${e.project.name} · `}
          <time dateTime={e.at ?? undefined} title={formatDateTime(e.at)}>
            {formatRelative(e.at)}
          </time>
        </p>
      </ItemContent>
    </Item>
  )
}

export function Activity() {
  const { projectId } = useProject()
  const [count, setCount] = useState(STEP)
  const activity = useApi<ActivityPage>("/api/activity", {
    project: projectId,
    page: 1,
    pageSize: count,
  })
  const total = activity.data?.total ?? 0
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>What happened lately</h2>
        </CardTitle>
        <CardDescription>Newest first.</CardDescription>
      </CardHeader>
      <CardContent>
        <AsyncView state={activity}>
          {(data) =>
            data.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Changes to tasks will be listed here.
              </p>
            ) : (
              <ItemGroup className="gap-1">
                {data.items.map((event) => (
                  <Event key={event.id} event={event} />
                ))}
              </ItemGroup>
            )
          }
        </AsyncView>
      </CardContent>
      {total > count && count < MOST && (
        <CardFooter>
          <Button
            variant="outline"
            size="sm"
            disabled={activity.loading}
            onClick={() => setCount(Math.min(count + 14, MOST))}
          >
            Show more
          </Button>
        </CardFooter>
      )}
    </Card>
  )
}
