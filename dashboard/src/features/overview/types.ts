// Responses of /api/overview and /api/activity (src/dashboard/data/overview.js).
export type ProjectRef = { id: string; name: string; repo: string | null }

export type AttentionTask = {
  id: string
  number: number
  title: string | null
  project: ProjectRef | null
  status: string | null
  kind: string | null
  priority: string | null
  agent: string | null
  issue: number | null
  issue_url: string | null
  branch: string | null
  pr_url: string | null
  pr_draft: boolean | null
  review: string | null
  ci_waiting?: string | null // only on waiting_review
  updated_at: string | null
}

export type BlockedTask = AttentionTask & {
  blocked_since: string | null
  reason: string | null
}
export type FailingCheck = {
  check: string | null
  at: string | null
  timed_out: boolean
}
export type FailingTask = AttentionTask & { failing_checks: FailingCheck[] }

export type AttentionList<T> = { items: T[]; total: number }

export type Overview = {
  generated_at: string
  projects: number
  tasks: {
    total: number
    active: number
    statuses: Record<string, number>
    truncated: boolean
  }
  attention: {
    blocked: AttentionList<BlockedTask>
    checks_failing: AttentionList<FailingTask> & { truncated: boolean }
    waiting_review: AttentionList<AttentionTask>
    stale: AttentionList<AttentionTask> & { days: number }
  }
  token_usage: null
}

export type ActivityEvent = {
  id: string
  at: string | null
  type: string | null
  from: string | null
  to: string | null
  note: string | null
  task: { id: string; number: number; title: string | null } | null
  project: ProjectRef | null
}

export type ActivityPage = {
  items: ActivityEvent[]
  total: number
  page: number
  pageSize: number
  truncated: boolean
}
