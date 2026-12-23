// Responses of /api/projects and /api/projects/:id.
export type TaskCounts = {
  total: number
  active: number
  statuses: Record<string, number> // "other" = a status this version does not know
}

export type ProjectRow = {
  id: string
  name: string
  repo: string | null
  base_branch: string | null
  tasks: TaskCounts
  last_activity_at: string | null
}

export type ProjectList = {
  items: ProjectRow[]
  total: number
  page: number
  pageSize: number
  truncated: boolean // true: the task counts are too low, `total` is still exact
}

export type RecordedCheck = {
  name: string
  last_run_at: string | null
  last_passed: boolean | null
}

export type ProjectDetail = {
  id: string
  name: string
  repo: string | null
  repo_url: string | null
  base_branch: string | null
  protected_branches: string[]
  configured_checks: string[] // empty = not recorded
  recorded_checks: RecordedCheck[]
  discord_enabled: boolean
  tasks: TaskCounts & { truncated: boolean }
  last_activity_at: string | null
  created_at: string | null
}
