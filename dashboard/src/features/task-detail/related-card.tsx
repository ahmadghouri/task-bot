import { TaskLink } from "@/components/links"
import { StatusBadge } from "@/components/status"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

import { progressOf } from "./model"
import type { LinkedTask, TaskDetail } from "./types"

export function RelatedCard({ task }: { task: TaskDetail }) {
  const { parent, depends_on, subtasks } = task
  const none = !parent && !depends_on.items.length && !subtasks.items.length
  return (
    <Card>
      <CardHeader>
        <CardTitle>Related tasks</CardTitle>
        <CardDescription>
          Only tasks in projects you can access are listed.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {none && (
          <p className="text-sm text-muted-foreground">
            No parent, dependencies or subtasks to show.
          </p>
        )}
        {parent && <TaskGroup title="Parent" items={[parent]} />}
        {depends_on.items.length > 0 && (
          <TaskGroup
            title="Depends on"
            detail={progressOf(depends_on)}
            items={depends_on.items}
          />
        )}
        {subtasks.items.length > 0 && (
          <TaskGroup
            title="Subtasks"
            detail={progressOf(subtasks)}
            items={subtasks.items}
          />
        )}
      </CardContent>
    </Card>
  )
}

function TaskGroup({
  title,
  detail,
  items,
}: {
  title: string
  detail?: string
  items: LinkedTask[]
}) {
  return (
    <section className="flex flex-col gap-2 text-sm">
      <h3 className="font-medium">
        {title}
        {detail && (
          <span className="font-normal text-muted-foreground"> · {detail}</span>
        )}
      </h3>
      <ul className="flex flex-col gap-2">
        {items.map((task) => (
          <li
            key={task.id}
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <TaskLink task={task} />
            <StatusBadge status={task.status} />
          </li>
        ))}
      </ul>
    </section>
  )
}
