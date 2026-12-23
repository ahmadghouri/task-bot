import type { ColumnDef } from "@/components/data-table"
import { ProjectLink, TaskLink } from "@/components/links"
import { StatusBadge } from "@/components/status"
import { formatDateTime, formatNumber, formatPercent, formatRelative } from "@/lib/format"

import type { AgentRow, SessionRow } from "./types"
import { failedShare } from "./use-agent-activity"

function Count({ value }: { value: number }) {
  return <span className="tabular-nums">{formatNumber(value)}</span>
}

function FailedCalls({ row }: { row: { tool_calls: number; failed_calls: number } }) {
  return (
    <span className="whitespace-nowrap tabular-nums">
      {formatNumber(row.failed_calls)}{" "}
      <span className="text-muted-foreground">({formatPercent(failedShare(row))})</span>
    </span>
  )
}

function CallTime({ value }: { value: string }) {
  return (
    <div className="whitespace-nowrap">
      <div>{formatDateTime(value)}</div>
      <div className="text-xs text-muted-foreground">{formatRelative(value)}</div>
    </div>
  )
}

function RecentTasks({ session }: { session: SessionRow }) {
  const { recent_tasks: recent, tasks } = session
  if (tasks === 0) return <span className="text-muted-foreground">No task calls</span>
  return (
    <div className="flex min-w-64 flex-col gap-2">
      {recent.length > 0 && (
        <ul className="flex flex-col gap-2">
          {recent.map((task) => (
            <li key={task.id} className="flex flex-wrap items-center gap-2">
              <TaskLink task={task} />
              <StatusBadge status={task.status} />
            </li>
          ))}
        </ul>
      )}
      {tasks > recent.length && (
        <span className="text-xs text-muted-foreground">
          Showing {formatNumber(recent.length)} of {formatNumber(tasks)} tasks
        </span>
      )}
    </div>
  )
}

export const agentColumns: ColumnDef<AgentRow>[] = [
  {
    accessorKey: "agent",
    header: "Agent",
    cell: ({ row }) => <span className="font-medium">{row.original.agent}</span>,
  },
  { accessorKey: "sessions", header: "Sessions", cell: ({ row }) => <Count value={row.original.sessions} /> },
  { accessorKey: "tasks", header: "Tasks", cell: ({ row }) => <Count value={row.original.tasks} /> },
  { accessorKey: "tool_calls", header: "Calls", cell: ({ row }) => <Count value={row.original.tool_calls} /> },
  { accessorKey: "failed_calls", header: "Failed calls", cell: ({ row }) => <FailedCalls row={row.original} /> },
  { accessorKey: "last_seen_at", header: "Last call", cell: ({ row }) => <CallTime value={row.original.last_seen_at} /> },
]

export const sessionColumns: ColumnDef<SessionRow>[] = [
  {
    accessorKey: "agent",
    header: "Agent",
    cell: ({ row }) => <span className="font-medium">{row.original.agent}</span>,
  },
  {
    accessorKey: "projects",
    header: "Projects",
    cell: ({ row }) => (
      <ul className="flex flex-col gap-1">
        {row.original.projects.map((project) => (
          <li key={project.id}>
            <ProjectLink project={project} />
          </li>
        ))}
      </ul>
    ),
  },
  { accessorKey: "recent_tasks", header: "Recent tasks", cell: ({ row }) => <RecentTasks session={row.original} /> },
  { accessorKey: "tool_calls", header: "Calls", cell: ({ row }) => <Count value={row.original.tool_calls} /> },
  { accessorKey: "failed_calls", header: "Failed calls", cell: ({ row }) => <FailedCalls row={row.original} /> },
  { accessorKey: "first_call_at", header: "First call", cell: ({ row }) => <CallTime value={row.original.first_call_at} /> },
  { accessorKey: "last_seen_at", header: "Last call", cell: ({ row }) => <CallTime value={row.original.last_seen_at} /> },
  {
    accessorKey: "ended_at",
    header: "Session end",
    cell: ({ row }) =>
      row.original.ended_at ? (
        <CallTime value={row.original.ended_at} />
      ) : (
        <span className="text-muted-foreground">Unknown</span>
      ),
  },
]
