import { RefreshCw } from "lucide-react"
import { AsyncView, Page } from "@/components/page"
import { Button } from "@/components/ui/button"
import { useApi } from "@/hooks/use-api"
import { useProject } from "@/hooks/use-project"
import { useUrlState } from "@/hooks/use-url-state"
import { formatDate } from "@/lib/format"
import { FILTER_DEFAULTS, isFiltered, toParams, totalLabel, visibleColumn } from "./board"
import { BoardColumn } from "./board-column"
import { BoardFilterBar } from "./board-filters"
import { ColumnPicker } from "./column-picker"
import type { Board, BoardOptions } from "./types"

export function BoardPage() {
  const { projectId } = useProject()
  const [url, setUrl] = useUrlState({ ...FILTER_DEFAULTS, column: "" })
  const params = toParams(url, projectId)
  const board = useApi<Board>("/api/board", params)
  const options = useApi<BoardOptions>("/api/board/options")
  const filtered = isFiltered(url)

  return (
    <Page
      title="Board"
      description="Tasks by status, last changed first. Read-only."
      actions={
        <Button variant="outline" size="sm" onClick={board.reload} disabled={board.loading}>
          <RefreshCw aria-hidden />
          Refresh
        </Button>
      }
    >
      <BoardFilterBar filters={url} options={options.data} onChange={setUrl} />
      <AsyncView
        state={board}
        isEmpty={(data) => data.total === 0}
        emptyTitle={filtered ? "No matching tasks" : "No tasks"}
        emptyText={
          filtered
            ? "No open or recently closed task matches these filters."
            : "There are no open tasks, and none were closed in the selected period."
        }
      >
        {(data) => {
          const selected = visibleColumn(data.columns, url.column)
          return (
            <div className="flex min-w-0 flex-col gap-4">
              <p className="text-sm text-muted-foreground">
                {totalLabel(data.total, data.truncated)} tasks. Merged, completed and cancelled tasks since{" "}
                {formatDate(data.closedSince)}.
                {data.truncated && " Only the most recently changed tasks are counted; use the filters to narrow the board."}
              </p>
              <ColumnPicker board={data} value={selected} onChange={(column) => setUrl({ column })} />
              <div role="region" aria-label="Board columns" tabIndex={0} className="relative flex items-start gap-4 md:overflow-x-auto md:pb-4">
                {data.columns.map((column) => (
                  // closedSince differs for each response, so new data starts every column again.
                  <BoardColumn
                    key={`${column.status}:${data.closedSince}`}
                    column={column}
                    truncated={data.truncated}
                    params={params}
                    showProject={!projectId}
                    selected={column.status === selected}
                    busy={board.loading || Boolean(board.error)}
                  />
                ))}
              </div>
            </div>
          )
        }}
      </AsyncView>
    </Page>
  )
}
