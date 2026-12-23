import { ArrowRight } from "lucide-react"

import type { ColumnDef } from "@/components/data-table"
import { ProjectLink, TaskLink } from "@/components/links"
import { StatusBadge } from "@/components/status"
import { formatDateTime, formatRelative } from "@/lib/format"

import { eventLabel } from "./overview-data"
import type { ActivityEvent } from "./types"

function Change({ event: { type, from, to } }: { event: ActivityEvent }) {
  if (!to) return eventLabel(type)
  return (
    <div className="flex flex-wrap items-center gap-1">
      {type !== "status" && <span>{eventLabel(type)}</span>}
      {from && (
        <>
          <StatusBadge status={from} />
          <ArrowRight className="size-4 text-muted-foreground" aria-hidden />
          <span className="sr-only">to</span>
        </>
      )}
      <StatusBadge status={to} />
    </div>
  )
}

export const activityColumns: ColumnDef<ActivityEvent>[] = [
  {
    id: "at",
    header: "When",
    cell: ({ row: { original: e } }) => (
      <time dateTime={e.at ?? undefined} title={formatDateTime(e.at)} className="whitespace-nowrap">
        {formatRelative(e.at)}
      </time>
    ),
  },
  {
    id: "task",
    header: "Task",
    cell: ({ row: { original: e } }) =>
      e.task ? <TaskLink task={{ id: e.task.id, number: e.task.number, title: e.task.title ?? undefined }} /> : "Task not found",
  },
  { id: "change", header: "Change", cell: ({ row }) => <Change event={row.original} /> },
  {
    id: "note",
    header: "Note",
    cell: ({ row }) => <div className="min-w-48 whitespace-normal break-words">{row.original.note ?? "—"}</div>,
  },
  {
    id: "project",
    header: "Project",
    cell: ({ row: { original: e } }) => (e.project ? <ProjectLink project={e.project} /> : "—"),
  },
]
