import type { ColumnDef } from "@/components/data-table"
import { ProjectLink, TaskLink } from "@/components/links"
import { formatDateTime, formatDuration } from "@/lib/format"

import { OriginBadge, ResultBadge } from "./badges"
import { checkLabel } from "./labels"
import { RunSheet } from "./run-sheet"
import type { TestRun } from "./types"

export const columns: ColumnDef<TestRun>[] = [
  {
    id: "check",
    header: "Check",
    cell: ({ row }) => checkLabel(row.original.check),
  },
  {
    id: "result",
    header: "Result",
    cell: ({ row }) => (
      <div className="flex flex-col items-start gap-1">
        <ResultBadge run={row.original} />
        {row.original.allowed_failure && (
          <span className="text-xs text-muted-foreground">Failure allowed</span>
        )}
        {row.original.timed_out && (
          <span className="text-xs text-muted-foreground">Timed out</span>
        )}
      </div>
    ),
  },
  {
    id: "origin",
    header: "Origin",
    cell: ({ row }) => <OriginBadge origin={row.original.origin} />,
  },
  {
    id: "task",
    header: "Task",
    cell: ({ row: { original: run } }) =>
      run.task ? (
        <TaskLink task={{ ...run.task, title: run.task.title ?? undefined }} />
      ) : (
        "—"
      ),
  },
  {
    id: "project",
    header: "Project",
    cell: ({ row: { original: run } }) =>
      run.project ? <ProjectLink project={run.project} /> : "—",
  },
  {
    id: "duration",
    header: "Duration",
    cell: ({ row }) => formatDuration(row.original.duration_ms),
  },
  {
    id: "created_at",
    header: "Date",
    cell: ({ row }) => formatDateTime(row.original.created_at),
  },
  {
    id: "details",
    header: () => <span className="sr-only">Details</span>,
    cell: ({ row }) => <RunSheet run={row.original} />,
  },
]
