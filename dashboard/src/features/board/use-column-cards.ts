import { useState } from "react"
import { api, ApiError } from "@/lib/api"
import { mergeCards } from "./board"
import type { BoardCard, BoardColumnData, BoardColumnPage, BoardParams } from "./types"

// The first cards come with the board; the rest of one column is loaded on request.
// The board gives the column a new key for each response, which drops the extra pages.
export function useColumnCards(column: BoardColumnData, boardTruncated: boolean, params: BoardParams) {
  const [more, setMore] = useState<BoardCard[]>([])
  const [last, setLast] = useState({
    page: column.page,
    total: column.total,
    full: column.items.length === column.pageSize,
    truncated: boardTruncated,
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()

  async function loadMore() {
    if (loading) return
    setLoading(true)
    setError(undefined)
    try {
      const next = await api.get<BoardColumnPage>("/api/board/column", {
        ...params,
        status: column.status,
        page: last.page + 1,
        pageSize: column.pageSize,
      })
      setMore((cards) => [...cards, ...next.items])
      setLast({
        page: next.page,
        total: next.total,
        full: next.items.length === next.pageSize,
        truncated: next.truncated,
      })
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "The tasks could not be loaded.")
    } finally {
      setLoading(false)
    }
  }

  return {
    cards: mergeCards(column.items, more),
    total: last.total,
    truncated: last.truncated,
    // A truncated total is a lower bound, so only a page that is not full ends the column.
    hasMore: last.full && (last.truncated || last.page * column.pageSize < last.total),
    loading,
    error,
    loadMore,
  }
}
