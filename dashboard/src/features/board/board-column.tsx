import { useId } from "react"
import { StatusBadge } from "@/components/status"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { formatNumber } from "@/lib/format"
import { cn } from "@/lib/utils"
import { totalLabel } from "./board"
import { TaskCard } from "./task-card"
import type { BoardColumnData, BoardParams } from "./types"
import { useColumnCards } from "./use-column-cards"

type Props = {
  column: BoardColumnData
  truncated: boolean
  params: BoardParams
  showProject: boolean
  selected: boolean // the one column a phone shows
  busy: boolean // the board itself is being replaced
}

export function BoardColumn({ column, truncated, params, showProject, selected, busy }: Props) {
  const heading = useId()
  const { cards, total, truncated: atLeast, hasMore, loading, error, loadMore } = useColumnCards(column, truncated, params)
  return (
    <section
      aria-labelledby={heading}
      className={cn("w-full shrink-0 flex-col gap-3 md:flex md:w-72", selected ? "flex" : "hidden")}
    >
      <h2 id={heading} className="flex items-center justify-between gap-2">
        <StatusBadge status={column.status} />
        <span className="text-sm text-muted-foreground tabular-nums">
          {totalLabel(total, atLeast)}
          <span className="sr-only"> tasks</span>
        </span>
      </h2>
      {cards.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tasks</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {cards.map((task) => (
            <li key={task.id}>
              <TaskCard task={task} showProject={showProject} />
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {cards.length > 0 && (
        <p aria-live="polite" className="text-xs text-muted-foreground">
          Showing {formatNumber(cards.length)} of {totalLabel(total, atLeast)}
        </p>
      )}
      {hasMore && (
        <Button variant="outline" size="sm" onClick={loadMore} disabled={loading || busy}>
          {loading && <Spinner />}
          {error ? "Try again" : "Load more"}
        </Button>
      )}
    </section>
  )
}
