import { ExternalLink, TaskLink } from "@/components/links"
import { CiBadge, PriorityBadge, ReviewBadge } from "@/components/status"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { formatRelative } from "@/lib/format"
import { kindLabel, prLabel } from "./board"
import type { BoardCard } from "./types"

export function TaskCard({ task, showProject }: { task: BoardCard; showProject: boolean }) {
  const hasReview = task.review !== null && task.review !== "none"
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="min-w-0 break-words">
          <TaskLink task={task} />
        </CardTitle>
        {showProject && task.project.name && (
          <CardDescription className="truncate">{task.project.name}</CardDescription>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-1">
          {task.kind && <Badge variant="outline">{kindLabel(task.kind)}</Badge>}
          {task.priority && <PriorityBadge priority={task.priority} />}
          {hasReview && <ReviewBadge review={task.review} />}
          {task.ci && <CiBadge state={task.ci.state} />}
        </div>
        {(task.issue !== null || task.prUrl) && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
            {task.issue !== null &&
              (task.issueUrl ? (
                <ExternalLink href={task.issueUrl}>Issue #{task.issue}</ExternalLink>
              ) : (
                <span>Issue #{task.issue}</span>
              ))}
            {task.prUrl && <ExternalLink href={task.prUrl}>{prLabel(task.prUrl, task.prDraft)}</ExternalLink>}
          </div>
        )}
      </CardContent>
      <CardFooter className="flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="min-w-0 truncate">{task.agent ?? "No agent recorded"}</span>
        <span>
          {task.closedAt ? `Closed ${formatRelative(task.closedAt)}` : `Updated ${formatRelative(task.updatedAt)}`}
        </span>
      </CardFooter>
    </Card>
  )
}
