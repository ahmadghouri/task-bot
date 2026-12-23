import { useApi } from "@/hooks/use-api"
import { useProject } from "@/hooks/use-project"
import { useUrlState } from "@/hooks/use-url-state"

import { DEFAULTS, hasFilters, NO_FILTERS, rangeProblem, toParams } from "./filters"
import { actionOptions, actorOptions } from "./labels"
import type { AuditList, UserList } from "./types"

const MAX_USERS = 100 // the API's largest page

export function useAuditLog() {
  const { projectId } = useProject()
  const [filters, setFilters] = useUrlState(DEFAULTS)
  const problem = rangeProblem(filters)
  const log = useApi<AuditList>(problem ? null : "/api/audit", toParams(filters, projectId))
  const users = useApi<UserList>("/api/users", { pageSize: MAX_USERS })

  return {
    log,
    filters,
    setFilters,
    problem,
    tooSlow: log.error?.code === "QUERY_TOO_SLOW",
    inProject: Boolean(projectId),
    filtered: hasFilters(filters),
    actions: actionOptions(filters.action),
    actors: actorOptions(users.data?.items ?? [], filters.actor),
    reset: () => setFilters(NO_FILTERS),
  }
}
