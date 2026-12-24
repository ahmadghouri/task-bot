import { useApi } from "@/hooks/use-api"
import { useProject } from "@/hooks/use-project"
import { useUrlState } from "@/hooks/use-url-state"
import { KIND, optionsOf, PRIORITY, STATUS } from "@/lib/status"

import type { TaskList } from "./types"

const FILTERS = { q: "", status: "", kind: "", priority: "" }
const DEFAULTS = { ...FILTERS, sort: "recent", page: "1", pageSize: "20" }

export const TABS = [
  { value: "all", label: "All" },
  { value: "needs_you", label: "Need you" },
  { value: "backlog", label: "Waiting" },
  { value: "working", label: "Agents working" },
  { value: "done", label: "Done" },
]
export const STATUS_OPTIONS = [
  { value: "active", label: "All open" },
  { value: "closed", label: "All closed" },
  ...optionsOf(STATUS),
]
export const PRIORITY_OPTIONS = optionsOf(PRIORITY)
export const KIND_OPTIONS = Object.entries(KIND).map(([value, label]) => ({
  value,
  label,
}))
export const SORT_OPTIONS = [
  { value: "recent", label: "Active, then last change" },
  { value: "newest", label: "Newest task" },
  { value: "oldest", label: "Oldest task" },
]

// Filters, sorting and page of the task table, and the rows they give.
export function useTasks() {
  const { projectId } = useProject()
  const [filters, setFilters] = useUrlState(DEFAULTS)
  const state = useApi<TaskList>("/api/tasks", {
    ...filters,
    project: projectId,
  })
  return {
    state,
    filters,
    setFilters,
    filtered: Object.keys(FILTERS).some(
      (name) => filters[name as keyof typeof FILTERS] !== ""
    ),
    reset: () => setFilters(FILTERS),
  }
}
