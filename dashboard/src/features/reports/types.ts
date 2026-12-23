// Response of GET /api/reports. Dates are ISO text; `from`, `to` and the *_date fields are calendar days.
export type ReportKind = "daily" | "weekly"

export interface ReportTask {
  id: string
  number: number
  title: string
  issue: number | null
  issue_url: string | null
  // Each list fills only some of these.
  status?: string | null
  since?: string | null
  at?: string | null
  elapsed_ms?: number | null
  pr_url?: string | null
  draft?: boolean | null
  reason?: string | null
}

export interface CheckCount {
  check: string
  runs: number
  passed: number
  failed: number
}

export interface AgentActivity {
  client: string
  sessions: number
  calls: number
  failed_calls: number
}

export interface ProjectReport {
  id: string
  name: string
  completed: ReportTask[]
  merged: ReportTask[]
  prs_opened: ReportTask[]
  in_progress: ReportTask[]
  pending: ReportTask[]
  blocked: ReportTask[]
  cancelled: ReportTask[]
  tests: { runs: number; passed: number; failed: number; checks: CheckCount[] }
  development: { tasks: number; total_ms: number; average_ms: number | null }
  activity: {
    status_changes: number
    progress_updates: number
    agents: AgentActivity[]
  }
}

export interface ReportPeriod {
  kind: ReportKind
  zone: string
  from: string
  to: string
  start: string
  end: string
  partial: boolean
}

export interface Report {
  period: ReportPeriod
  generated_at: string
  scope: string
  token_usage: null // Task Bot does not record it
  truncated: boolean
  projects: ProjectReport[]
}

export interface ReportResponse {
  report: Report
  markdown: string
  previous_date: string | null
  next_date: string | null
}
