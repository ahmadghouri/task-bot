// Responses of /api/errors/*, see src/dashboard/data/errors.js and errors-calls.js.
export interface Paged<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
  truncated: boolean
}

export interface TaskRef {
  id: string
  number: number | null
  title: string
  status: string | null
}

export interface RowContext {
  project: { id: string; name: string | null }
  task: TaskRef | null
}

export interface FailedOperation extends RowContext {
  id: string
  type: string
  state: "failed" | "stuck"
  retrying: boolean
  attempts: number
  error: string | null
  created_at: string | null
  updated_at: string | null
}

export interface NotificationProblem extends RowContext {
  id: string
  kind: string
  state: "waiting" | "failed"
  attempts: number
  next_retry_at: string | null
  behind_earlier: boolean
  error: string | null
  created_at: string | null
  updated_at: string | null
}

export interface FailureCode {
  code: string | null
  calls: number
  last_at: string | null
  tools: { tool: string; calls: number }[]
}

// Here `truncated` is about the counted calls, not about the number of codes.
export interface FailureCodes extends Paged<FailureCode> {
  calls: number
  days: number
}

export interface FailedCall extends RowContext {
  id: string
  tool: string
  code: string | null
  client: string | null
  duration_ms: number | null
  at: string | null
}

export interface FailedWebhookEvent {
  id: string
  delivery_id: string | null
  event: string | null
  action: string | null
  repo: string | null
  attempts: number | null
  error: string | null
  received_at: string | null
  failed_at: string | null
}

export interface Explanation {
  meaning: string
  next: string
}
