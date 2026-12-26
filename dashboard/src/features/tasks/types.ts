import type { Page } from "@/lib/types"

// One row of GET /api/tasks, see src/dashboard/data/tasks.js
export type TaskRow = {
  id: string
  number: number
  title: string
  status: string
  kind: string | null
  priority: string | null
  agent: string | null
  project: { id: string; name: string | null }
  issue: number | null
  issueUrl: string | null
  branch: string | null
  prUrl: string | null
  prDraft: boolean | null
  testsVerified: boolean | null
  review: string | null
  ci: string | null
  ciWaiting: string | null // see ci_waiting in lib/next-step.ts
  startedAt: string | null
  updatedAt: string | null
}

export type TaskList = Page<TaskRow>
