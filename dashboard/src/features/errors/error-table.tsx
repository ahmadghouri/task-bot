import { DataTable, type ColumnDef, type RowData } from "@/components/data-table"
import { AsyncView } from "@/components/page"
import type { useApi } from "@/hooks/use-api"
import type { PanelProps } from "./filters"
import type { Paged } from "./types"

interface Props<T extends RowData, R extends Paged<T>> extends PanelProps {
  state: ReturnType<typeof useApi<R>>
  columns: ColumnDef<T>[]
  rowKey: (row: T) => string
  truncated?: boolean
  emptyTitle: string
  emptyText?: string
}

// One page of failures, with paging kept in the URL.
export function ErrorTable<T extends RowData, R extends Paged<T> = Paged<T>>({ state, columns, rowKey, truncated, emptyTitle, emptyText, setFilters }: Props<T, R>) {
  return (
    <AsyncView state={state} isEmpty={(data) => data.total === 0} emptyTitle={emptyTitle} emptyText={emptyText}>
      {(data) => (
        <DataTable
          columns={columns}
          rows={data.items}
          rowKey={rowKey}
          total={data.total}
          page={data.page}
          pageSize={data.pageSize}
          onPageChange={(page) => setFilters({ page: String(page) })}
          onPageSizeChange={(pageSize) => setFilters({ pageSize: String(pageSize) })}
          loading={state.loading}
          truncated={truncated ?? data.truncated}
          emptyTitle="Nothing on this page"
          emptyText="Go back to an earlier page."
        />
      )}
    </AsyncView>
  )
}
