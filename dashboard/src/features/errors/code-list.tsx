import type { ColumnDef } from "@/components/data-table"
import { useMemo } from "react"
import { Button } from "@/components/ui/button"
import { useApi } from "@/hooks/use-api"
import { useProject } from "@/hooks/use-project"
import { formatNumber } from "@/lib/format"
import { ExplanationCell, TimeCell } from "./cells"
import { ErrorTable } from "./error-table"
import { explainCode } from "./explain-codes"
import type { PanelProps } from "./filters"
import type { FailureCode, FailureCodes } from "./types"

const columnsFor = (open: (code: string) => void): ColumnDef<FailureCode>[] => [
  {
    id: "code",
    header: "Error code",
    cell: ({ row: { original } }) =>
      original.code ? (
        <Button variant="link" className="px-0" aria-label={`Show calls that failed with ${original.code}`} onClick={() => open(original.code ?? "")}>
          {original.code}
        </Button>
      ) : (
        <span className="text-muted-foreground">No code</span>
      ),
  },
  { id: "calls", header: "Failed calls", cell: ({ row }) => formatNumber(row.original.calls) },
  { id: "explanation", header: "What it means", cell: ({ row }) => <ExplanationCell explanation={explainCode(row.original.code)} /> },
  {
    id: "tools",
    header: "Tools",
    cell: ({ row }) => (
      <ul className="flex flex-col gap-1">
        {row.original.tools.map(({ tool, calls }) => (
          <li key={tool}>
            {tool} <span className="text-muted-foreground">({formatNumber(calls)})</span>
          </li>
        ))}
      </ul>
    ),
  },
  { id: "last", header: "Last time", cell: ({ row }) => <TimeCell value={row.original.last_at} /> },
]

export function CodeList({ filters, setFilters }: PanelProps) {
  const { projectId } = useProject()
  const state = useApi<FailureCodes>("/api/errors/codes", { page: filters.page, pageSize: filters.pageSize, days: filters.days, project: projectId })
  const columns = useMemo(() => columnsFor((code) => setFilters({ code })), [setFilters])
  const { data } = state
  return (
    <>
      <p className="text-sm text-muted-foreground">
        Failed calls are not repeated automatically. The agent decides what to do next.
        {data && data.calls > 0 && ` ${formatNumber(data.calls)}${data.truncated ? "+" : ""} failed calls in the last ${data.days} days.`}
        {data?.truncated && " Only the newest ones are counted."}
      </p>
      <ErrorTable<FailureCode, FailureCodes>
        state={state}
        columns={columns}
        rowKey={(row) => row.code ?? "none"}
        truncated={false}
        filters={filters}
        setFilters={setFilters}
        emptyTitle="No failed tool calls in this period"
        emptyText="Calls that fail before Task Bot knows the project are not recorded."
      />
    </>
  )
}
