import { DataTable, type ColumnDef } from "@/components/data-table"
import { FilterBar, SelectFilter } from "@/components/filters"
import { AsyncView } from "@/components/page"
import { Badge } from "@/components/ui/badge"
import { useApi } from "@/hooks/use-api"
import { formatDateTime } from "@/lib/format"

import {
  isClosed,
  MEMORY_KINDS,
  memoryKind,
  memoryState,
  taskPath,
} from "./model"
import type { MemoryEntry, Paged } from "./types"
import type { TaskTabs } from "./use-task-tabs"

const columns: ColumnDef<MemoryEntry>[] = [
  {
    id: "seq",
    header: "Entry",
    cell: ({ row }) => (row.original.seq ? `M${row.original.seq}` : "—"),
  },
  {
    id: "kind",
    header: "Type",
    cell: ({ row }) => memoryKind(row.original.kind),
  },
  {
    id: "state",
    header: "State",
    cell: ({ row }) => (
      <Badge variant={isClosed(row.original) ? "outline" : "secondary"}>
        {memoryState(row.original)}
      </Badge>
    ),
  },
  {
    id: "text",
    header: "Text",
    cell: ({ row }) => (
      <p
        className={`max-w-xl min-w-64 break-words whitespace-pre-wrap ${
          isClosed(row.original) ? "text-muted-foreground" : ""
        }`}
      >
        {row.original.text ?? "—"}
      </p>
    ),
  },
  {
    id: "agent",
    header: "Agent",
    cell: ({ row }) => row.original.agent ?? "—",
  },
  {
    id: "at",
    header: "Time",
    cell: ({ row }) => formatDateTime(row.original.at),
  },
]

export function MemoryTab({
  taskId,
  tabs,
}: {
  taskId: string
  tabs: TaskTabs
}) {
  const { kind, paging, setKind, tableProps } = tabs
  const memory = useApi<Paged<MemoryEntry>>(`${taskPath(taskId)}/memory`, {
    ...paging,
    kind,
  })
  return (
    <div className="flex flex-col gap-4">
      <FilterBar active={kind !== ""} onReset={() => setKind("")}>
        <SelectFilter
          label="Type"
          value={kind}
          options={MEMORY_KINDS}
          onChange={setKind}
        />
      </FilterBar>
      <AsyncView
        state={memory}
        isEmpty={(data) => data.total === 0}
        emptyTitle={kind ? "No entries of this type" : "No memory entries"}
        emptyText={
          kind
            ? "Reset the filter to see all entries."
            : "Agents have not saved any notes for this task."
        }
      >
        {(data) => (
          <DataTable
            columns={columns}
            rows={data.items}
            rowKey={(entry) => entry.id}
            total={data.total}
            page={data.page}
            pageSize={data.pageSize}
            loading={memory.loading}
            emptyTitle="Nothing on this page"
            {...tableProps}
          />
        )}
      </AsyncView>
    </div>
  )
}
