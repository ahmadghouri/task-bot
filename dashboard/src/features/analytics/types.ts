// Responses of /api/analytics/series and /api/analytics/breakdown.
export type Interval = "daily" | "weekly"

export interface AnalyticsRange {
  interval: Interval
  zone: string
  from: string // calendar date, YYYY-MM-DD
  to: string
  start: string
  end: string
  partial: boolean
}

export interface SeriesValues {
  tasks: { started: number; merged: number; completed: number }
  development: { tasks: number; average_ms: number | null }
  checks: { runs: number; passed: number; failed: number; pass_rate: number | null }
}

export interface SeriesPoint extends SeriesValues {
  date: string
  to: string
  partial: boolean
}

export interface AnalyticsSeries {
  range: AnalyticsRange
  points: SeriesPoint[]
  totals: SeriesValues
  token_usage: null
  truncated: boolean
}

export interface BreakdownValues {
  created: number
  by_type: Record<string, number>
  by_status: Record<string, number>
}

export interface TaskBreakdown {
  range: AnalyticsRange
  types: string[]
  statuses: string[]
  points: (BreakdownValues & { date: string; to: string; partial: boolean })[]
  totals: BreakdownValues
  truncated: boolean
}
