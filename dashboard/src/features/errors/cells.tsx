import { ProjectLink, TaskLink } from "@/components/links"
import { formatDateTime, formatRelative } from "@/lib/format"
import type { Explanation, RowContext } from "./types"

export function TaskCell({ row: { task, project } }: { row: RowContext }) {
  return (
    <div className="flex min-w-40 flex-col gap-1 whitespace-normal">
      {task && task.number !== null ? (
        <TaskLink task={{ id: task.id, number: task.number, title: task.title }} />
      ) : (
        <span className="text-muted-foreground">{task?.title ?? "Task not found"}</span>
      )}
      <ProjectLink project={{ id: project.id, name: project.name ?? "Unnamed project" }} />
    </div>
  )
}

export function ExplanationCell({ explanation, error }: { explanation: Explanation; error?: string | null }) {
  return (
    <div className="flex min-w-64 max-w-prose flex-col gap-1 whitespace-normal">
      <p>{explanation.meaning}</p>
      <p className="text-muted-foreground">Next: {explanation.next}</p>
      {error && <p className="break-words text-muted-foreground">Recorded error: {error}</p>}
    </div>
  )
}

export function TimeCell({ value }: { value: string | null }) {
  return (
    <div className="flex flex-col gap-1">
      <span>{formatRelative(value)}</span>
      {value && <time dateTime={value} className="text-muted-foreground">{formatDateTime(value)}</time>}
    </div>
  )
}
