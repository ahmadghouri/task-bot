import { Link } from "react-router"

import { TaskLink } from "@/components/links"
import { AsyncView } from "@/components/page"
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
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item"
import type { TaskList } from "@/features/tasks/types"
import { useApi } from "@/hooks/use-api"
import { useProject, useProjectHref } from "@/hooks/use-project"
import { formatRelative } from "@/lib/format"

const SHOWN = 5

export function WorkingNow() {
  const { projectId } = useProject()
  const href = useProjectHref()
  const tasks = useApi<TaskList>("/api/tasks", {
    project: projectId,
    status: "working",
    pageSize: SHOWN,
  })
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Agents are working on</h2>
        </CardTitle>
        <CardDescription>You do not need to do anything here.</CardDescription>
        {(tasks.data?.total ?? 0) > SHOWN && (
          <CardAction>
            <Button variant="outline" size="sm" asChild>
              <Link to={href("/tasks?status=working")}>
                See all {tasks.data?.total}
              </Link>
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        <AsyncView state={tasks}>
          {(data) =>
            data.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No agent is working right now.
              </p>
            ) : (
              <ItemGroup className="gap-1">
                {data.items.map((task) => (
                  <Item key={task.id} role="listitem" className="px-0">
                    <ItemContent className="min-w-0">
                      <ItemTitle>
                        <TaskLink task={task} />
                      </ItemTitle>
                      <ItemDescription>
                        {[
                          task.project.name,
                          task.agent,
                          formatRelative(task.updatedAt),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </ItemDescription>
                    </ItemContent>
                    <ItemActions>
                      <StatusBadge status={task.status} />
                    </ItemActions>
                  </Item>
                ))}
              </ItemGroup>
            )
          }
        </AsyncView>
      </CardContent>
    </Card>
  )
}
