import { DataTable, type ColumnDef } from "@/components/data-table"
import { AsyncView } from "@/components/page"
import { useApi } from "@/hooks/use-api"
import type { toParams } from "./filters"
import { RecordedNote } from "./recorded-note"
import type { IssueRow, PullRequestRow, RecordedPage } from "./types"

type Props<T extends PullRequestRow | IssueRow> = {
  path: string
  params: ReturnType<typeof toParams>
  columns: ColumnDef<T>[]
  emptyTitle: string
  emptyText: string
  onPageChange: (page: number) => void
  onPageSizeChange: (pageSize: number) => void
}

export function RecordedTable<T extends PullRequestRow | IssueRow>({ path, params, columns, emptyTitle, emptyText, onPageChange, onPageSizeChange }: Props<T>) {
  const result = useApi<RecordedPage<T>>(path, params)
  return (
    <AsyncView state={result} emptyTitle={emptyTitle} emptyText={emptyText}>
      {(data) => (
        <div className="flex flex-col gap-4">
          <RecordedNote at={data.last_recorded_at} />
          <DataTable
            columns={columns}
            rows={data.items}
            rowKey={(row) => row.task.id}
            total={data.total}
            page={data.page}
            pageSize={data.pageSize}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
            loading={result.loading}
            truncated={data.truncated}
            emptyTitle={emptyTitle}
            emptyText={emptyText}
          />
        </div>
      )}
    </AsyncView>
  )
}
