import { ListTodo, SquareKanban } from "lucide-react"
import { Link, useParams } from "react-router"

import { AsyncView, Page } from "@/components/page"
import { Button } from "@/components/ui/button"
import { useApi } from "@/hooks/use-api"

import { boardHref, projectPath, tasksHref } from "./logic"
import { ChecksCard, DetailsCard, TasksCard } from "./project-cards"
import type { ProjectDetail } from "./types"

export function ProjectPage() {
  const { id = "" } = useParams()
  // The key drops the previous project's data when the id changes.
  return <ProjectView key={id} id={id} />
}

function ProjectView({ id }: { id: string }) {
  const project = useApi<ProjectDetail>(id ? projectPath(id) : null)

  return (
    <Page
      title={project.data?.name ?? "Project"}
      actions={
        project.data && (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link to={tasksHref(id)}>
                <ListTodo aria-hidden />
                View tasks
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to={boardHref(id)}>
                <SquareKanban aria-hidden />
                View board
              </Link>
            </Button>
          </div>
        )
      }
    >
      <AsyncView state={project} emptyTitle="Project not found">
        {(data) => (
          <div className="grid gap-4 lg:grid-cols-2">
            <DetailsCard project={data} />
            <TasksCard tasks={data.tasks} />
            <div className="min-w-0 lg:col-span-2">
              <ChecksCard configured={data.configured_checks} recorded={data.recorded_checks} />
            </div>
          </div>
        )}
      </AsyncView>
    </Page>
  )
}
