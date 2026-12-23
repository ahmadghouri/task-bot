import type { ColumnDef } from "@/components/data-table"
import { Badge } from "@/components/ui/badge"
import { useApi } from "@/hooks/use-api"
import { useProject } from "@/hooks/use-project"
import { formatNumber } from "@/lib/format"
import { ExplanationCell, TaskCell, TimeCell } from "./cells"
import { ErrorTable } from "./error-table"
import { explainOperation, operationLabel } from "./explain"
import type { PanelProps } from "./filters"
import type { FailedOperation, Paged } from "./types"

const columns: ColumnDef<FailedOperation>[] = [
  {
    id: "operation",
    header: "Operation",
    cell: ({ row: { original } }) => (
      <div className="flex flex-col items-start gap-1">
        <span>{operationLabel(original.type)}</span>
        <Badge variant={original.state === "failed" ? "destructive" : "outline"}>{original.state === "failed" ? "Failed" : "Interrupted"}</Badge>
      </div>
    ),
  },
  { id: "task", header: "Task", cell: ({ row }) => <TaskCell row={row.original} /> },
  { id: "explanation", header: "What it means", cell: ({ row }) => <ExplanationCell explanation={explainOperation(row.original)} error={row.original.error} /> },
  { id: "attempts", header: "Attempts", cell: ({ row }) => formatNumber(row.original.attempts) },
  { id: "updated", header: "Last change", cell: ({ row }) => <TimeCell value={row.original.updated_at} /> },
]

export function OperationsPanel({ filters, setFilters }: PanelProps) {
  const { projectId } = useProject()
  const state = useApi<Paged<FailedOperation>>("/api/errors/operations", { page: filters.page, pageSize: filters.pageSize, project: projectId })
  return (
    <ErrorTable<FailedOperation>
      state={state}
      columns={columns}
      rowKey={(row) => row.id}
      filters={filters}
      setFilters={setFilters}
      emptyTitle="No failed GitHub operations"
      emptyText="Issues and pull requests that could not be created appear here."
    />
  )
}
