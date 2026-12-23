import { useState } from "react"

import { ExternalLink, TaskLink } from "@/components/links"
import { StatusBadge } from "@/components/status"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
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
import { formatDateTime, formatDuration } from "@/lib/format"
import { formatCount, pullRequestLabel, type TaskList } from "./report"
import type { ReportTask } from "./types"

const FIRST_ROWS = 10

function TaskRow({ task, list }: { task: ReportTask; list: TaskList }) {
  return (
    <Item size="sm" role="listitem" className="px-0">
      <ItemContent className="min-w-0">
        <ItemTitle className="line-clamp-none w-auto wrap-anywhere">
          <TaskLink task={task} />
        </ItemTitle>
        {list.key === "blocked" && (
          <ItemDescription className="line-clamp-none wrap-anywhere">
            {task.reason || "No reason recorded."}
          </ItemDescription>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {task.status && <StatusBadge status={task.status} />}
          {task.draft && <Badge variant="outline">Draft</Badge>}
          {task.issue !== null &&
            (task.issue_url ? (
              <ExternalLink href={task.issue_url}>
                Issue #{task.issue}
              </ExternalLink>
            ) : (
              <span>Issue #{task.issue}</span>
            ))}
          {task.pr_url && (
            <ExternalLink href={task.pr_url}>
              {pullRequestLabel(task.pr_url)}
            </ExternalLink>
          )}
          {task.at && <time dateTime={task.at}>{formatDateTime(task.at)}</time>}
          {task.since && (
            <span>
              Since{" "}
              <time dateTime={task.since}>{formatDateTime(task.since)}</time>
            </span>
          )}
          {list.elapsed && typeof task.elapsed_ms === "number" && (
            <span>
              {formatDuration(task.elapsed_ms)} {list.elapsed}
            </span>
          )}
        </div>
      </ItemContent>
    </Item>
  )
}

export function TaskListCard({
  list,
  tasks,
  truncated,
}: {
  list: TaskList
  tasks: ReportTask[]
  truncated: boolean
}) {
  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? tasks : tasks.slice(0, FIRST_ROWS)

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>
          <h4>{list.title}</h4>
        </CardTitle>
        <CardAction>
          <Badge variant="secondary">
            {formatCount(tasks.length, truncated)}
          </Badge>
        </CardAction>
      </CardHeader>
      <CardContent>
        {tasks.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {truncated ? "None in the loaded data." : list.none}
          </p>
        ) : (
          <ItemGroup>
            {/* A task can be listed twice, e.g. when it opened two pull requests. */}
            {shown.map((task, index) => (
              <TaskRow key={`${task.id}-${index}`} task={task} list={list} />
            ))}
          </ItemGroup>
        )}
      </CardContent>
      {tasks.length > FIRST_ROWS && (
        <CardFooter>
          <Button
            variant="outline"
            size="sm"
            aria-expanded={showAll}
            onClick={() => setShowAll(!showAll)}
          >
            {showAll
              ? "Show fewer"
              : `Show all ${formatCount(tasks.length, false)}`}
          </Button>
        </CardFooter>
      )}
    </Card>
  )
}
