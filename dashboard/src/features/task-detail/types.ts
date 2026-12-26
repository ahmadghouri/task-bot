// Responses of /api/tasks/:id and its lists (src/dashboard/data/task-detail*.js).

export interface LinkedTask {
  id: string
  number: number
  title: string
  status: string | null
}

export interface LinkedTasks {
  items: LinkedTask[]
  truncated: boolean
}

export interface OperationError {
  id: string
  type: string | null
  status: string
  attempts: number | null
  error: string | null
  at: string | null
}

export interface DeliveryError {
  status: string
  attempts: number | null
  error: string | null
  at: string | null
}

export interface Notifications {
  state: string // of the messages; the card is apart
  pending: number
  sent: number
  failed: number
  last_sent_at: string | null
  next_attempt_at: string | null // of whatever goes next, message or card
  last_error: DeliveryError | null
  card: {
    status: string | null
    last_sent_at: string | null
    last_error: DeliveryError | null
  } | null
  truncated: boolean
}

export interface TeamMember {
  role: string | null
  name: string | null // what the agent called itself
  client: string | null
  at: string | null
}

export interface ReviewFinding {
  file: string | null
  line: number | null
  severity: string | null
  text: string | null
}

export interface AgentReview {
  id: string
  round: number | null
  commit: string | null
  verdict: string | null // approve, changes_requested
  current: boolean // false: older than the newest review, or than the code
  summary: string | null
  reviewer: string | null
  client: string | null
  same_session: boolean
  findings: ReviewFinding[]
  at: string | null
}

export interface TeamDetail {
  members: TeamMember[]
  tester_task: LinkedTask | null
  rounds_used: number | null
  rounds_allowed: number | null
  reviews: AgentReview[] // newest first
  reviews_total: number
}

export interface TaskDetail {
  id: string
  number: number
  title: string
  project: { id: string; name: string | null; repository: string | null }
  description: string | null
  description_truncated: boolean
  checklist: string[]
  checklist_done: boolean[] | null // same order as checklist; null: not recorded
  checklist_truncated: boolean
  labels: string[]
  type: string | null
  priority: string | null
  agent: string | null
  status: string | null
  active: boolean
  blocked_reason: string | null
  issue: { number: number; url: string | null; state: string | null } | null
  branch: string | null
  base: string | null
  pr: {
    number: number | null
    url: string | null
    draft: boolean | null
    state: string | null
  } | null
  review: string | null
  ci: { state: string; sha: string | null } | null
  ci_checks: {
    required: boolean // require_ci in .taskbot.json
    waiting: string | null // see ci_waiting in lib/next-step.ts
    failed: { name: string; url: string | null }[]
    missing: string[]
  }
  tests_verified: boolean | null
  reopened: number
  created_at: string | null
  updated_at: string | null
  started_at: string | null
  finished_at: string | null
  merged_at: string | null
  completed_at: string | null
  durations: {
    development_ms: number | null
    development_running: boolean
    status_since: string | null
    status_ms: number | null
  }
  parent: LinkedTask | null
  depends_on: LinkedTasks
  subtasks: LinkedTasks
  team: TeamDetail | null
  operation_errors: { items: OperationError[]; truncated: boolean }
  notifications: Notifications
}

export interface Paged<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

export interface HistoryEvent {
  id: string
  seq: number | null
  type: string | null
  from: string | null
  to: string | null
  note: string | null
  at: string | null
}

export type RunOrigin = "project_check" | "agent_command" | "reported"

export interface TestRun {
  id: string
  check: string
  command: string | null
  verified: boolean
  origin: RunOrigin
  commit: string | null
  passed: boolean | null
  exception: string | null
  exit_code: number | null
  timed_out: boolean
  duration_ms: number | null
  tests_passed: number | null
  tests_failed: number | null
  reported_by: string | null
  note: string | null
  at: string | null
}

export interface RunTotals {
  runs: number
  passed: number
  failed: number
}

export interface CheckSummary extends RunTotals {
  check: string
  verified: boolean
  origin: RunOrigin
  last_passed: boolean | null
  last_run_at: string | null
}

export interface TestRuns extends Paged<TestRun> {
  summary: RunTotals & {
    project_check: RunTotals
    agent_command: RunTotals
    reported: number
    checks: CheckSummary[]
    truncated: boolean
  }
}

export interface MemoryEntry {
  id: string
  seq: number | null
  kind: string | null
  text: string | null
  agent: string | null
  at: string | null
  state: string // current, superseded, resolved, closing_note
  closed_by: number | null
}
