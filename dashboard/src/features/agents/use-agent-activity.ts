import { useApi } from "@/hooks/use-api"
import { useProject } from "@/hooks/use-project"
import { useUrlState } from "@/hooks/use-url-state"

import type { ActivityRange, AgentRow, AgentsResponse, SessionsResponse } from "./types"

const MAX_AGENTS = 100 // the API's largest page
const DEFAULTS = { page: "1", pageSize: "20", agent: "", from: "", to: "" }

export function useAgentActivity() {
  const [filters, setFilters] = useUrlState(DEFAULTS)
  const { page, pageSize, agent, from, to } = filters
  const { projectId: project } = useProject()

  // One request serves both the summary table and the agent filter.
  const agents = useApi<AgentsResponse>("/api/agents", { project, from, to, pageSize: String(MAX_AGENTS) })
  const sessions = useApi<SessionsResponse>("/api/agent-sessions", { project, from, to, agent, page, pageSize })

  return {
    agents,
    sessions,
    filters,
    agentOptions: agentOptions(agents.data?.items ?? [], agent),
    active: Boolean(agent || from || to),
    setAgent: (value: string) => setFilters({ agent: value }),
    setRange: (range: { from: string; to: string }) => setFilters(range),
    setPage: (value: number) => setFilters({ page: String(value) }),
    setPageSize: (value: number) => setFilters({ pageSize: String(value) }),
    reset: () => setFilters({ agent: "", from: "", to: "" }),
  }
}

// The selected agent stays in the list even when it has no calls in the chosen dates.
function agentOptions(rows: AgentRow[], selected: string) {
  const names = new Set(rows.map((row) => row.agent))
  if (selected) names.add(selected)
  return [...names].sort((a, b) => a.localeCompare(b)).map((name) => ({ value: name, label: name }))
}

// The summary is already loaded, so it is filtered and paged here.
export function agentPage(rows: AgentRow[], agent: string, page: number, pageSize: number) {
  const matching = agent ? rows.filter((row) => row.agent === agent) : rows
  const current = Math.min(page, Math.max(1, Math.ceil(matching.length / pageSize)))
  return {
    rows: matching.slice((current - 1) * pageSize, current * pageSize),
    total: matching.length,
    page: current,
  }
}

export const failedShare = (row: { tool_calls: number; failed_calls: number }) =>
  row.tool_calls > 0 ? row.failed_calls / row.tool_calls : null

export const rangeText = ({ from, to, zone, partial }: ActivityRange) =>
  `${from} to ${to} (${zone})${partial ? ", still in progress" : ""}`
