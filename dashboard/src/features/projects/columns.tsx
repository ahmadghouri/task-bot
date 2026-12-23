import type { ColumnDef } from "@/components/data-table"

import { ProjectLink } from "@/components/links"
import { formatRelative } from "@/lib/format"

import { formatCount } from "./logic"
import type { ProjectRow } from "./types"

export function projectColumns(truncated: boolean): ColumnDef<ProjectRow>[] {
  return [
    {
      id: "name",
      header: "Project",
      cell: ({ row }) => <ProjectLink project={row.original} />,
    },
    {
      id: "repo",
      header: "Repository",
      cell: ({ row }) => row.original.repo ?? <span className="text-muted-foreground">No remote recorded</span>,
    },
    {
      id: "base_branch",
      header: "Base branch",
      cell: ({ row }) => row.original.base_branch ?? "—",
    },
    {
      id: "active",
      header: "Active tasks",
      cell: ({ row }) => formatCount(row.original.tasks.active, truncated),
    },
    {
      id: "total",
      header: "All tasks",
      cell: ({ row }) => formatCount(row.original.tasks.total, truncated),
    },
    {
      id: "last_activity_at",
      header: "Last activity",
      cell: ({ row }) => formatRelative(row.original.last_activity_at),
    },
  ]
}
