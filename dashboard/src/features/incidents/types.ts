// Response types of src/dashboard/data/incidents.js
import type { Page } from "@/lib/types"

export type IncidentTask = {
  id: string
  number: number
  title: string | null
  status: string
}

export type Incident = {
  id: string
  short: string
  project: { id: string; name: string } | null
  type: string | null
  message: string | null
  code: string | null
  environments: string[]
  state: "open" | "resolved" | "ignored"
  resolved_at: string | null
  resolved_how: "merged" | "owner" | null
  held: boolean
  regressions: number
  count: number
  first_seen_at: string | null
  last_seen_at: string | null
  task: IncidentTask | null
}

export type IncidentList = Page<Incident> & { connected: boolean }

export type Report = {
  id: string
  at: string | null
  environment: string | null
  release: string | null
  route: string | null
  count: number
  message: string | null
  stack: string | null
}

export type IncidentDetail = Incident & {
  frames: string[]
  releases: string[]
  previous_tasks: IncidentTask[]
  reports: Report[]
}
