// Turns the API answers into chart rows and text. No JSX here.
import { statusLabel } from "@/components/status"
import { formatDuration, formatNumber, formatPercent } from "@/lib/format"

import type { AnalyticsRange, AnalyticsSeries, Interval, SeriesPoint, TaskBreakdown } from "./types"

const DAY = 86_400_000
const HOUR = 3_600_000
const MAX_DAYS: Record<Interval, number> = { daily: 92, weekly: 371 } // same limits as the API
const DEFAULT_DAYS: Record<Interval, number> = { daily: 30, weekly: 84 }

export const toInterval = (value: string): Interval => (value === "weekly" ? "weekly" : "daily")

// Report dates are calendar dates. Formatting them in the browser's own zone could show the day before.
const shortDate = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" })
const longDate = new Intl.DateTimeFormat("en", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" })
const parse = (date: string) => new Date(`${date}T00:00:00Z`)
export const shortDay = (date: string) => shortDate.format(parse(date))
const longDay = (date: string) => longDate.format(parse(date))

export const periodLabel = (p: { date: string; to: string; partial: boolean }) =>
  `${p.date === p.to ? longDay(p.date) : `${longDay(p.date)} to ${longDay(p.to)}`}${p.partial ? " (so far)" : ""}`

function localToday() {
  const d = new Date()
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
}

// Explains a range the API would refuse. An empty end means today, an empty start the default length.
export function rangeProblem(interval: Interval, from: string, to: string): string | null {
  if (!from) return null
  let first = Date.parse(from)
  let last = to ? Date.parse(to) : localToday()
  if (Number.isNaN(first) || Number.isNaN(last)) return "Enter valid dates."
  if (first > last) return "The start date is after the end date."
  if (interval === "weekly") {
    const monday = (time: number) => time - ((new Date(time).getUTCDay() + 6) % 7) * DAY
    first = monday(first)
    last = monday(last) + 6 * DAY
  }
  const days = Math.round((last - first) / DAY) + 1
  if (days <= MAX_DAYS[interval]) return null
  return interval === "daily"
    ? `The daily view covers up to ${MAX_DAYS.daily} days. Shorten the range or switch to weekly.`
    : `The weekly view covers up to ${MAX_DAYS.weekly / 7} weeks. Shorten the range.`
}

export const defaultRangeText = (interval: Interval) =>
  interval === "daily" ? `last ${DEFAULT_DAYS.daily} days` : `last ${DEFAULT_DAYS.weekly / 7} weeks`

export interface ChartRow {
  date: string
  label: string
  partial: boolean
}
export interface CountRow extends ChartRow {
  full: number | null // exactly one of the two is set, so a running period can be drawn fainter
  running: number | null
}
export interface TrendRow extends ChartRow {
  value: number | null // null leaves a gap
}

const base = (p: SeriesPoint): ChartRow => ({ date: p.date, label: periodLabel(p), partial: p.partial })

export const countRows = (points: SeriesPoint[], key: keyof SeriesPoint["tasks"]): CountRow[] =>
  points.map((p) => ({ ...base(p), full: p.partial ? null : p.tasks[key], running: p.partial ? p.tasks[key] : null }))

// Hours, so the axis gets round numbers.
export const durationRows = (points: SeriesPoint[]): TrendRow[] =>
  points.map((p) => ({ ...base(p), value: p.development.average_ms === null ? null : p.development.average_ms / HOUR }))
export const hoursText = (hours: number) => formatDuration(hours * HOUR)

export const passRateRows = (points: SeriesPoint[]): TrendRow[] => points.map((p) => ({ ...base(p), value: p.checks.pass_rate }))

// One scale for the three task charts, so their bars can be compared.
export function sharedMax(points: SeriesPoint[]) {
  const max = Math.max(1, ...points.flatMap((p) => Object.values(p.tasks)))
  return Math.ceil(max / 4) * 4
}

export const hasActivity = ({ totals: { tasks, checks } }: AnalyticsSeries) =>
  tasks.started + tasks.merged + tasks.completed + checks.runs > 0

export const countText = (n: number, truncated: boolean) => `${formatNumber(n)}${truncated ? "+" : ""}`

const rangeText = (r: AnalyticsRange) => `${longDay(r.from)} to ${longDay(r.to)} (${r.zone})`

export function seriesSummary({ range, totals, truncated }: AnalyticsSeries): string {
  const { tasks, development, checks } = totals
  const n = (value: number) => countText(value, truncated)
  return [
    `${rangeText(range)}. Tasks started: ${n(tasks.started)}, merged: ${n(tasks.merged)}, completed: ${n(tasks.completed)}.`,
    development.average_ms === null
      ? "No merged task has a development time to average."
      : `Development took ${formatDuration(development.average_ms)} on average (merged tasks measured: ${n(development.tasks)}).`,
    checks.pass_rate === null
      ? "No check runs were recorded."
      : `Check pass rate: ${formatPercent(checks.pass_rate)} (runs: ${n(checks.runs)}).`,
  ].join(" ")
}

const TYPE_LABELS: Record<string, string> = {
  feat: "Feature", fix: "Bug fix", hotfix: "Hotfix", chore: "Chore", docs: "Docs", refactor: "Refactor",
}

export interface BreakdownRow {
  key: string
  label: string
  count: number
}
export const typeRows = (b: TaskBreakdown): BreakdownRow[] =>
  b.types.map((key) => ({ key, label: TYPE_LABELS[key] ?? key, count: b.totals.by_type[key] ?? 0 }))
export const statusRows = (b: TaskBreakdown): BreakdownRow[] =>
  b.statuses.map((key) => ({ key, label: statusLabel(key), count: b.totals.by_status[key] ?? 0 }))

export const breakdownSummary = (rows: BreakdownRow[]) =>
  rows.filter((r) => r.count > 0).map((r) => `${r.label}: ${formatNumber(r.count)}`).join(", ")
