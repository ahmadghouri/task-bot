import { DataTable, type ColumnDef } from "@/components/data-table"
import { AsyncView } from "@/components/page"
import { StatusBadge } from "@/components/status"
import { useApi } from "@/hooks/use-api"
import { formatDateTime } from "@/lib/format"

import { humanize, taskPath } from "./model"
import type { HistoryEvent, Paged } from "./types"
import type { TaskTabs } from "./use-task-tabs"

const columns: ColumnDef<HistoryEvent>[] = [
  {
    id: "at",
    header: "Time",
    cell: ({ row }) => formatDateTime(row.original.at),
  },
  {
    id: "type",
    header: "Event",
    cell: ({ row }) => humanize(row.original.type),
  },
  {
    id: "status",
    header: "Status",
    cell: ({ row }) => <StatusChange event={row.original} />,
  },
  {
    id: "note",
    header: "Details",
    cell: ({ row }) => (
      <p className="max-w-xl min-w-64 break-words whitespace-pre-wrap">
        {row.original.note ?? "—"}
      </p>
    ),
  },
]

function StatusChange({ event }: { event: HistoryEvent }) {
  if (!event.to) return "—"
  return (
    <div className="flex items-center gap-2">
      {event.from && (
        <>
          <StatusBadge status={event.from} />
          <span className="text-muted-foreground">to</span>
        </>
      )}
      <StatusBadge status={event.to} />
    </div>
  )
}

export function HistoryTab({
  taskId,
  tabs,
}: {
  taskId: string
  tabs: TaskTabs
}) {
  const history = useApi<Paged<HistoryEvent>>(
    `${taskPath(taskId)}/history`,
    tabs.paging
  )
  return (
    <AsyncView
      state={history}
      isEmpty={(data) => data.total === 0}
      emptyTitle="No history"
      emptyText="No events were recorded for this task."
    >
      {(data) => (
        <DataTable
          columns={columns}
          rows={data.items}
          rowKey={(event) => event.id}
          total={data.total}
          page={data.page}
          pageSize={data.pageSize}
          loading={history.loading}
          emptyTitle="Nothing on this page"
          {...tabs.tableProps}
        />
      )}
    </AsyncView>
  )
}
