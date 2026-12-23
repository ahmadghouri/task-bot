// Responses of /api/pull-requests and /api/issues (src/dashboard/data/pulls.js).

/** github: state seen on GitHub when it was recorded. task_status: worked out from the task. null: not known. */
export type StateFrom = "github" | "task_status" | null

export type Issue = {
  number: number | null
  url: string | null
  state: "open" | "closed" | "unknown"
  state_from: StateFrom
}

export type PullRequest = {
  number: number | null
  url: string | null
  state: "open" | "closed" | "merged" | "unknown"
  state_from: StateFrom
  draft: boolean | null
  review: string | null
  ci: { state: string; commit: string | null } | null
}

type RecordedOn = {
  title: string | null
  project: { id: string; name: string } | null
  task: { id: string; number: number; status: string; agent: string | null }
  recorded_at: string | null
}

export type PullRequestRow = PullRequest & RecordedOn & { branch: string | null; base: string | null; issue: Issue | null }
export type IssueRow = Issue & RecordedOn & { pull_request: PullRequest | null }

export type RecordedPage<T> = {
  items: T[]
  total: number
  page: number
  pageSize: number
  truncated: boolean
  live: false
  last_recorded_at: string | null
}
