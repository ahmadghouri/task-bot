// Response of /api/audit, see src/dashboard/data/audit.js.
export interface AuditActor {
  type: string // "agent", "dashboard", "discord", "unknown" or a part of Task Bot such as "cli"
  id: string | null
  name: string | null
}

export interface AuditEntry {
  id: string
  at: string | null
  action: string
  ok: boolean
  code: string | null
  duration_ms: number | null
  actor: AuditActor
  target: { id: string; email: string | null } | null
  project: { id: string; name: string | null } | null
  task: { id: string; number: number | null; title: string | null } | null
}

export interface AuditList {
  items: AuditEntry[]
  total: number
  page: number
  pageSize: number
  truncated: boolean
}

// The part of /api/users that the actor filter needs.
export interface UserList {
  items: { id: string; email: string }[]
}
