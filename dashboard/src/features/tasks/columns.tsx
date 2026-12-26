import type { ColumnDef } from "@/components/data-table"
import { ExternalLink, TaskLink } from "@/components/links"
import { StatusBadge } from "@/components/status"
import { EMPTY, formatDateTime, formatRelative } from "@/lib/format"
import { nextStep } from "@/lib/next-step"

import type { TaskRow } from "./types"

const pullNumber = (url: string) => url.match(/\/pull\/(\d+)/)?.[1]

export const taskColumns: ColumnDef<TaskRow>[] = [
  {
    id: "task",
    header: "Task",
    className: "min-w-48 whitespace-normal",
    cell: ({ row: { original: task } }) => (
      <div className="flex flex-col gap-1">
        <TaskLink task={task} />
        <span className="text-xs text-muted-foreground">
          {[task.project.name, task.agent].filter(Boolean).join(" · ")}
        </span>
      </div>
    ),
  },
  {
    id: "status",
    header: "Status",
    cell: ({ row }) => <StatusBadge status={row.original.status} />,
  },
  {
    id: "next",
    header: "What next",
    className: "min-w-48 whitespace-normal",
    cell: ({ row: { original: task } }) => {
      const { who, text } = nextStep({
        ...task,
        pr_url: task.prUrl,
        ci_waiting: task.ciWaiting,
      })
      return (
        <span className={who === "you" ? undefined : "text-muted-foreground"}>
          {text}
        </span>
      )
    },
  },
  {
    id: "pr",
    header: "Pull request",
    cell: ({ row: { original: task } }) =>
      task.prUrl === null ? (
        EMPTY
      ) : (
        <ExternalLink href={task.prUrl}>
          #{pullNumber(task.prUrl) ?? "?"}
          {task.prDraft && " (draft)"}
        </ExternalLink>
      ),
  },
  {
    id: "updated",
    header: "Last change",
    cell: ({ row: { original: task } }) => (
      <time
        dateTime={task.updatedAt ?? undefined}
        title={formatDateTime(task.updatedAt)}
      >
        {formatRelative(task.updatedAt)}
      </time>
    ),
  },
]
