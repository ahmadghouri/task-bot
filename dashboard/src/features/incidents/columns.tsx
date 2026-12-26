import { Link } from "react-router"

import type { ColumnDef } from "@/components/data-table"
import { TaskLink } from "@/components/links"
import { IncidentBadge, StatusBadge } from "@/components/status"
import { Badge } from "@/components/ui/badge"
import { useProjectHref } from "@/hooks/use-project"
import {
  EMPTY,
  formatDateTime,
  formatNumber,
  formatRelative,
} from "@/lib/format"

import type { Incident } from "./types"

function IncidentLink({ incident }: { incident: Incident }) {
  const href = useProjectHref()
  return (
    <Link
      to={href(`/incidents/${incident.id}`)}
      className="font-medium wrap-anywhere underline-offset-4 hover:underline"
    >
      {incident.type ?? "Error"}
      {incident.message && `: ${incident.message}`}
    </Link>
  )
}

export const incidentColumns: ColumnDef<Incident>[] = [
  {
    id: "error",
    header: "Error",
    className: "min-w-64 whitespace-normal",
    cell: ({ row: { original: incident } }) => (
      <div className="flex flex-col gap-1">
        <IncidentLink incident={incident} />
        <span className="text-xs wrap-anywhere text-muted-foreground">
          {[incident.project?.name, incident.code, ...incident.environments]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>
    ),
  },
  {
    id: "state",
    header: "State",
    cell: ({ row: { original: incident } }) => (
      <div className="flex flex-col items-start gap-1">
        <IncidentBadge state={incident.state} />
        {incident.regressions > 0 && <Badge variant="outline">Came back</Badge>}
      </div>
    ),
  },
  {
    id: "count",
    header: "Times",
    cell: ({ row }) => formatNumber(row.original.count),
  },
  {
    id: "task",
    header: "Ticket",
    cell: ({ row: { original: incident } }) =>
      incident.task ? (
        <div className="flex flex-col items-start gap-1">
          <TaskLink task={{ ...incident.task, title: null }} />
          <StatusBadge status={incident.task.status} />
        </div>
      ) : incident.held && incident.state === "open" ? (
        "Limit reached"
      ) : (
        EMPTY
      ),
  },
  {
    id: "last",
    header: "Last seen",
    cell: ({ row: { original: incident } }) => (
      <time
        dateTime={incident.last_seen_at ?? undefined}
        title={formatDateTime(incident.last_seen_at)}
      >
        {formatRelative(incident.last_seen_at)}
      </time>
    ),
  },
]
