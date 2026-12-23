// Response types of src/dashboard/data/test-reports.js

export type Origin = "project_check" | "agent_command" | "reported"
export type Result = "passed" | "failed" | "unknown"

export type Period = { from: string | null; to: string | null; zone: string }

export type TestRun = {
  id: string
  project: { id: string; name: string } | null
  task: { id: string; number: number; title: string | null } | null
  check: string
  result: Result
  verified: boolean
  origin: Origin
  allowed_failure: string | null
  command: string | null
  commit: string | null
  exit_code: number | null
  timed_out: boolean
  duration_ms: number | null
  tests_passed: number | null
  tests_failed: number | null
  reported_by: string | null
  note: string | null
  created_at: string | null
}

export type TestRunDetails = TestRun & { output: null; output_recorded: false }

export type TestRunList = {
  items: TestRun[]
  total: number
  page: number
  pageSize: number
  truncated: boolean
  period: Period
}

export type Counts = { runs: number; passed: number; failed: number }
export type RatedCounts = Counts & { pass_rate: number | null }

export type CheckRates = {
  check: string
  project_check: RatedCounts
  agent_command: RatedCounts
  reported: Counts // claims: never a pass rate
}

export type CheckRatesResponse = {
  checks: CheckRates[]
  period: Period
  truncated: boolean
}
