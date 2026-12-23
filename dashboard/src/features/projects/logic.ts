import { formatNumber } from "@/lib/format"

import type { RecordedCheck, TaskCounts } from "./types"

const DEFAULT_PAGE_SIZE = 20
const MAX_PAGE_SIZE = 100
const MAX_PAGE = 100_000

function toInt(value: string, fallback: number, max: number) {
  const n = Number(value)
  return Number.isInteger(n) && n >= 1 && n <= max ? n : fallback
}

// The URL can be edited by hand, so a value the API would reject falls back to the default.
export function listParams(url: { page: string; pageSize: string; q: string }) {
  return {
    page: toInt(url.page, 1, MAX_PAGE),
    pageSize: toInt(url.pageSize, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE),
    search: url.q.trim().slice(0, 100),
  }
}

// A truncated count is a lower bound.
export function formatCount(count: number, truncated: boolean) {
  return truncated ? `${formatNumber(count)}+` : formatNumber(count)
}

export function usedStatuses(tasks: TaskCounts) {
  return Object.entries(tasks.statuses)
    .filter(([, count]) => count > 0)
    .map(([status, count]) => ({ status, count }))
}

export function checkResult(check: RecordedCheck): "passed" | "failed" | "unknown" {
  if (check.last_passed === null) return "unknown"
  return check.last_passed ? "passed" : "failed"
}

export const projectPath = (id: string) => `/api/projects/${encodeURIComponent(id)}`
export const tasksHref = (id: string) => `/tasks?project=${encodeURIComponent(id)}`
export const boardHref = (id: string) => `/board?project=${encodeURIComponent(id)}`
