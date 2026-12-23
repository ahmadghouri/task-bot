import type { ColumnDef } from "@/components/data-table"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useApi } from "@/hooks/use-api"
import { useProject } from "@/hooks/use-project"
import { formatDuration } from "@/lib/format"
import { ExplanationCell, TaskCell, TimeCell } from "./cells"
import { ErrorTable } from "./error-table"
import { explainCode } from "./explain-codes"
import type { PanelProps } from "./filters"
import type { FailedCall, Paged } from "./types"

const columns: ColumnDef<FailedCall>[] = [
  { id: "tool", header: "Tool", cell: ({ row }) => row.original.tool },
  { id: "task", header: "Task", cell: ({ row }) => <TaskCell row={row.original} /> },
  { id: "client", header: "Agent", cell: ({ row }) => row.original.client ?? "—" },
  { id: "duration", header: "Duration", cell: ({ row }) => formatDuration(row.original.duration_ms) },
  { id: "at", header: "Time", cell: ({ row }) => <TimeCell value={row.original.at} /> },
]

export function CodeCalls({ filters, setFilters }: PanelProps) {
  const { projectId } = useProject()
  const { code, days, page, pageSize } = filters
  const state = useApi<Paged<FailedCall>>("/api/errors/calls", { page, pageSize, days, code, project: projectId })
  return (
    <>
      <div className="flex flex-col items-start gap-2">
        <Button variant="outline" size="sm" onClick={() => setFilters({ code: "" })}>
          <ArrowLeft aria-hidden="true" />
          All error codes
        </Button>
        <h2 className="font-medium break-all">{code}</h2>
        <ExplanationCell explanation={explainCode(code)} />
      </div>
      <ErrorTable<FailedCall>
        state={state}
        columns={columns}
        rowKey={(row) => row.id}
        filters={filters}
        setFilters={setFilters}
        emptyTitle="No calls failed with this code in this period"
      />
    </>
  )
}
