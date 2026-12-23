// Responses of GET /api/agents and GET /api/agent-sessions.
export interface ActivityRange {
  interval: string
  zone: string
  from: string
  to: string
  start: string
  end: string
  partial: boolean
}

interface ActivityPage<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
  range: ActivityRange
  token_usage: null
  truncated: boolean
}

export interface AgentRow {
  agent: string
  sessions: number
  tasks: number
  tool_calls: number
  failed_calls: number
  last_seen_at: string
}

export interface SessionTask {
  id: string
  project_id: string
  number: number
  title: string
  status: string
}

export interface SessionRow {
  id: string
  agent: string
  projects: { id: string; name: string }[]
  tasks: number
  recent_tasks: SessionTask[]
  tool_calls: number
  failed_calls: number
  first_call_at: string
  last_seen_at: string
  ended_at: string | null
}

export type AgentsResponse = ActivityPage<AgentRow>
export type SessionsResponse = ActivityPage<SessionRow>
