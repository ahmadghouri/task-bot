import { CircleCheck } from "lucide-react"

import { ExternalLink, ProjectLink, TaskLink } from "@/components/links"
import { PriorityBadge, ReviewBadge, StatusBadge } from "@/components/status"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from "@/components/ui/item"

import { LONG_LIST, SHORT_LIST, type AttentionRow, type AttentionSection } from "./overview-data"

function TaskRow({ row: { task, detail } }: { row: AttentionRow }) {
  return (
    <Item size="sm" role="listitem">
      <ItemContent className="min-w-0">
        <ItemTitle>
          <TaskLink task={{ id: task.id, number: task.number, title: task.title ?? undefined }} />
        </ItemTitle>
        <ItemDescription>{detail}</ItemDescription>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {task.project && <ProjectLink project={task.project} />}
          <StatusBadge status={task.status} />
          <PriorityBadge priority={task.priority} />
          {task.review && task.review !== "none" && <ReviewBadge review={task.review} />}
        </div>
      </ItemContent>
      {task.pr_url && (
        <ItemActions>
          <ExternalLink href={task.pr_url}>Pull request</ExternalLink>
        </ItemActions>
      )}
    </Item>
  )
}

type Props = {
  sections: AttentionSection[]
  expanded: boolean
  loading: boolean
  onExpandedChange: (expanded: boolean) => void
}

export function Attention({ sections, expanded, loading, onExpandedChange }: Props) {
  const canExpand = sections.some((section) => section.total > SHORT_LIST)
  return (
    <section aria-labelledby="attention-title" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="attention-title" className="text-lg font-semibold">
          Needs attention
        </h2>
        {canExpand && (
          <Button variant="outline" size="sm" aria-expanded={expanded} disabled={loading} onClick={() => onExpandedChange(!expanded)}>
            {expanded ? "Show fewer" : "Show more"}
          </Button>
        )}
      </div>
      {sections.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CircleCheck aria-hidden />
            </EmptyMedia>
            <EmptyTitle>Nothing needs attention</EmptyTitle>
            <EmptyDescription>No task is blocked, failing its checks, waiting for review or stale.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {sections.map(({ key, title, description, count, total, rows }) => (
            <Card key={key}>
              <CardHeader>
                <CardTitle>{title}</CardTitle>
                <CardDescription>{description}</CardDescription>
                <CardAction>
                  <Badge variant="secondary">{count}</Badge>
                </CardAction>
              </CardHeader>
              <CardContent>
                <ItemGroup>
                  {rows.map((row) => (
                    <TaskRow key={row.task.id} row={row} />
                  ))}
                </ItemGroup>
              </CardContent>
              {rows.length < total && (
                <CardFooter className="text-sm text-muted-foreground">
                  Showing {rows.length} of {count}
                  {expanded && rows.length >= LONG_LIST && ". This page lists no more than that."}
                </CardFooter>
              )}
            </Card>
          ))}
        </div>
      )}
    </section>
  )
}
