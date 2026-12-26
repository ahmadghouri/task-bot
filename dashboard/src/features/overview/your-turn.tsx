import { CircleCheckIcon } from "lucide-react"
import { Link } from "react-router"

import { TaskLink } from "@/components/links"
import { StatusBadge } from "@/components/status"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item"
import { useProjectHref } from "@/hooks/use-project"
import { formatRelative } from "@/lib/format"

import { SHOWN, type TurnRow } from "./home-data"

function Row({ row: { task, text } }: { row: TurnRow }) {
  const href = useProjectHref()
  const canMerge =
    task.status === "review" &&
    task.review !== "changes_requested" &&
    !task.ci_waiting &&
    /^https?:\/\//i.test(task.pr_url ?? "")
  return (
    <Item variant="outline" role="listitem">
      <ItemContent className="min-w-0 basis-64">
        <ItemTitle className="flex-wrap">
          <TaskLink task={task} />
          <StatusBadge status={task.status} />
        </ItemTitle>
        <ItemDescription className="text-foreground">{text}</ItemDescription>
        <p className="text-xs text-muted-foreground">
          {task.project?.name ?? "Unknown project"} ·{" "}
          {formatRelative(task.updated_at)}
        </p>
      </ItemContent>
      <ItemActions>
        {canMerge ? (
          <Button size="sm" asChild>
            <a
              href={task.pr_url ?? undefined}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open pull request
              <span className="sr-only">
                of TB-{task.number} (opens in a new tab)
              </span>
            </a>
          </Button>
        ) : (
          <Button size="sm" variant="outline" asChild>
            <Link to={href(`/tasks/${task.id}`)}>
              See task<span className="sr-only"> TB-{task.number}</span>
            </Link>
          </Button>
        )}
      </ItemActions>
    </Item>
  )
}

export function YourTurn({ rows, total }: { rows: TurnRow[]; total: number }) {
  const href = useProjectHref()
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Your turn</h2>
        </CardTitle>
        <CardDescription>These tasks wait for you.</CardDescription>
        {total > SHOWN && (
          <CardAction>
            <Button variant="outline" size="sm" asChild>
              <Link to={href("/tasks?status=needs_you")}>See all {total}</Link>
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CircleCheckIcon aria-hidden />
              </EmptyMedia>
              <EmptyTitle>Nothing to do</EmptyTitle>
              <EmptyDescription>
                You will see a task here when it is ready to merge or needs your
                help.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ItemGroup className="gap-2">
            {rows.slice(0, SHOWN).map((row) => (
              <Row key={row.task.id} row={row} />
            ))}
          </ItemGroup>
        )}
      </CardContent>
    </Card>
  )
}
