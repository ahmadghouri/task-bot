import { formatNumber } from "@/lib/format"
import type { BoardCard, BoardColumnData, BoardParams } from "./types"

export const FILTER_DEFAULTS = { q: "", kind: "", priority: "", agent: "", closed: "14" }
export type BoardFilters = typeof FILTER_DEFAULTS

const MAX_TEXT = 100 // the API refuses longer text

export const CLOSED_PERIODS = [
  { value: "7", label: "Last 7 days" },
  { value: "14", label: "Last 14 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "365", label: "Last 365 days" },
]

const KIND_LABELS: Record<string, string> = {
  feat: "Feature",
  fix: "Bug fix",
  hotfix: "Hotfix",
  chore: "Chore",
  docs: "Docs",
  refactor: "Refactor",
}
export const kindLabel = (kind: string) => KIND_LABELS[kind] ?? kind

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
export const toOptions = (values: string[] = [], label: (value: string) => string = capitalize) =>
  values.map((value) => ({ value, label: label(value) }))

// A period from an edited link that is not on the list falls back to the default.
export const closedPeriod = (value: string) =>
  CLOSED_PERIODS.some((p) => p.value === value) ? value : FILTER_DEFAULTS.closed

export function toParams(filters: BoardFilters, project?: string): BoardParams {
  return {
    project,
    kind: filters.kind || undefined,
    priority: filters.priority || undefined,
    agent: filters.agent || undefined,
    text: filters.q.trim().slice(0, MAX_TEXT).trim() || undefined,
    closedDays: closedPeriod(filters.closed),
  }
}

export const isFiltered = (filters: BoardFilters) =>
  Boolean(filters.q.trim() || filters.kind || filters.priority || filters.agent)

export const totalLabel = (total: number, truncated: boolean) => formatNumber(total) + (truncated ? "+" : "")

// Tasks can change place between two requests, so a later page may repeat a card.
export function mergeCards(first: BoardCard[], more: BoardCard[]) {
  const seen = new Set(first.map((card) => card.id))
  return [...first, ...more.filter((card) => !seen.has(card.id) && seen.add(card.id))]
}

// The column shown on a phone: the chosen one, else the first with tasks.
export function visibleColumn(columns: BoardColumnData[], chosen: string) {
  const column = columns.find((c) => c.status === chosen) ?? columns.find((c) => c.total > 0) ?? columns[0]
  return column?.status ?? ""
}

export function prLabel(url: string, draft: boolean | null) {
  const number = url.match(/\/pull\/(\d+)/)?.[1]
  return `${draft ? "Draft PR" : "PR"}${number ? ` #${number}` : ""}`
}
