import { SearchXIcon } from "lucide-react"
import { Link, useParams } from "react-router"

import { AsyncView, Page } from "@/components/page"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { useApi } from "@/hooks/use-api"

import { taskPath } from "./model"
import { TaskView } from "./task-view"
import type { TaskDetail } from "./types"

export function TaskPage() {
  const { id = "" } = useParams()
  // The key drops the old task at once when a link opens another one.
  return <TaskLoader key={id} id={id} />
}

function TaskLoader({ id }: { id: string }) {
  const task = useApi<TaskDetail>(taskPath(id))

  if (task.error?.status === 404) return <TaskNotFound />
  const { data } = task
  return (
    <Page
      title={data ? `TB-${data.number}: ${data.title}` : "Task"}
      description={data?.project.repository ?? undefined}
    >
      <AsyncView state={task} emptyTitle="No task data">
        {(loaded) => <TaskView task={loaded} />}
      </AsyncView>
    </Page>
  )
}

function TaskNotFound() {
  return (
    <Page title="Task not found">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <SearchXIcon aria-hidden />
          </EmptyMedia>
          <EmptyTitle>This task was not found</EmptyTitle>
          <EmptyDescription>
            The link may be wrong, or the task is in a project you cannot
            access.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild variant="outline">
            <Link to="/tasks">View all tasks</Link>
          </Button>
        </EmptyContent>
      </Empty>
    </Page>
  )
}
