import type { ColumnDef } from "@/components/data-table"
import { useApi } from "@/hooks/use-api"
import { formatNumber } from "@/lib/format"
import { ExplanationCell, TimeCell } from "./cells"
import { ErrorTable } from "./error-table"
import { explainWebhook } from "./explain"
import type { PanelProps } from "./filters"
import type { FailedWebhookEvent, Paged } from "./types"

const columns: ColumnDef<FailedWebhookEvent>[] = [
  {
    id: "event",
    header: "Event",
    cell: ({ row: { original } }) => (
      <div className="flex flex-col gap-1">
        <span>{[original.event, original.action].filter(Boolean).join(": ") || "—"}</span>
        <span className="text-muted-foreground">{original.repo ?? "Unknown repository"}</span>
      </div>
    ),
  },
  { id: "explanation", header: "What it means", cell: ({ row }) => <ExplanationCell explanation={explainWebhook(row.original)} error={row.original.error} /> },
  { id: "attempts", header: "Attempts", cell: ({ row }) => (row.original.attempts === null ? "—" : formatNumber(row.original.attempts)) },
  { id: "received", header: "Received", cell: ({ row }) => <TimeCell value={row.original.received_at} /> },
  { id: "failed", header: "Gave up", cell: ({ row }) => <TimeCell value={row.original.failed_at} /> },
  { id: "delivery", header: "Delivery ID", cell: ({ row }) => <span className="text-muted-foreground">{row.original.delivery_id ?? "—"}</span> },
]

// Rendered for owners only: events belong to no project, so the project selector does not apply either.
export function WebhooksPanel({ filters, setFilters }: PanelProps) {
  const state = useApi<Paged<FailedWebhookEvent>>("/api/errors/webhooks", { page: filters.page, pageSize: filters.pageSize })
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">Events of all repositories, whichever project is selected. Failed events are deleted after 30 days.</p>
      <ErrorTable<FailedWebhookEvent>
        state={state}
        columns={columns}
        rowKey={(row) => row.id}
        filters={filters}
        setFilters={setFilters}
        emptyTitle="No failed webhook events"
        emptyText="GitHub events that Task Bot gave up on appear here."
      />
    </div>
  )
}
