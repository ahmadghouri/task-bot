import type { ColumnDef } from "@/components/data-table"
import { ExternalLink, ProjectLink, TaskLink } from "@/components/links"
import { PriorityBadge, StatusBadge } from "@/components/status"
import { EMPTY, formatDateTime, formatRelative } from "@/lib/format"
import { kindLabel } from "@/lib/status"

import type { TaskRow } from "./types"

const pullNumber = (url: string) => url.match(/\/pull\/(\d+)/)?.[1]

export const taskColumns: ColumnDef<TaskRow>[] = [
  {
    id: "task",
    header: "Task",
    className: "min-w-48 whitespace-normal sm:min-w-64",
    cell: ({ row: { original: task } }) => (
      <div className="flex flex-col gap-1">
        <TaskLink task={task} />
        <span className="text-xs text-muted-foreground">
          {kindLabel(task.kind)}
          {task.agent && ` · ${task.agent}`}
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
    id: "priority",
    header: "Priority",
    cell: ({ row }) => <PriorityBadge priority={row.original.priority} />,
  },
  {
    id: "project",
    header: "Project",
    cell: ({ row }) => <ProjectLink project={row.original.project} />,
  },
  {
    id: "issue",
    header: "Issue",
    cell: ({ row: { original: task } }) =>
      task.issue === null ? (
        EMPTY
      ) : (
        <ExternalLink href={task.issueUrl}>#{task.issue}</ExternalLink>
      ),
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
