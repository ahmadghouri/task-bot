import type { ColumnDef } from "@/components/data-table"
import { FilterBar, SelectFilter } from "@/components/filters"
import { Badge } from "@/components/ui/badge"
import { useApi } from "@/hooks/use-api"
import { useProject } from "@/hooks/use-project"
import { formatNumber } from "@/lib/format"
import { ExplanationCell, TaskCell, TimeCell } from "./cells"
import { ErrorTable } from "./error-table"
import { explainNotification, notificationLabel } from "./explain"
import { DEFAULT_FILTERS, STATE_OPTIONS, type PanelProps } from "./filters"
import type { NotificationProblem, Paged } from "./types"

const columns: ColumnDef<NotificationProblem>[] = [
  {
    id: "message",
    header: "Type",
    cell: ({ row: { original } }) => (
      <div className="flex flex-col items-start gap-1">
        <span>{notificationLabel(original.kind)}</span>
        <Badge variant={original.state === "failed" ? "destructive" : "secondary"}>{original.state === "failed" ? "Failed" : "Waiting"}</Badge>
      </div>
    ),
  },
  { id: "task", header: "Task", cell: ({ row }) => <TaskCell row={row.original} /> },
  { id: "explanation", header: "What it means", cell: ({ row }) => <ExplanationCell explanation={explainNotification(row.original)} error={row.original.error} /> },
  { id: "attempts", header: "Attempts", cell: ({ row }) => formatNumber(row.original.attempts) },
  { id: "updated", header: "Last change", cell: ({ row }) => <TimeCell value={row.original.updated_at} /> },
]

export function DiscordPanel({ filters, setFilters }: PanelProps) {
  const { projectId } = useProject()
  const filtered = filters.state !== DEFAULT_FILTERS.state
  const state = useApi<Paged<NotificationProblem>>("/api/errors/notifications", {
    page: filters.page,
    pageSize: filters.pageSize,
    project: projectId,
    state: filters.state,
  })
  return (
    <div className="flex flex-col gap-4">
      <FilterBar active={filtered} onReset={() => setFilters({ state: DEFAULT_FILTERS.state })}>
        <SelectFilter label="State" allLabel="Waiting and failed" value={filters.state} options={STATE_OPTIONS} onChange={(value) => setFilters({ state: value })} />
      </FilterBar>
      <p className="text-sm text-muted-foreground">Messages are sent in order while Task Bot is running and a Discord webhook is set.</p>
      <ErrorTable<NotificationProblem>
        state={state}
        columns={columns}
        rowKey={(row) => row.id}
        filters={filters}
        setFilters={setFilters}
        emptyTitle={filtered ? "No messages in this state" : "No waiting or failed messages"}
        emptyText="Discord messages that are not delivered yet, or were refused, appear here."
      />
    </div>
  )
}
