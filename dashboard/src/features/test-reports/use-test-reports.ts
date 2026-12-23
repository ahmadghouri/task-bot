import { useApi } from "@/hooks/use-api"
import { useProject } from "@/hooks/use-project"
import { useUrlState } from "@/hooks/use-url-state"

import type { CheckRatesResponse, TestRunDetails, TestRunList } from "./types"

const NO_FILTERS = { check: "", result: "", origin: "", from: "", to: "" }

export function useTestReports() {
  const { projectId } = useProject()
  const [values, set] = useUrlState({ page: "1", pageSize: "20", ...NO_FILTERS })
  const { page, pageSize, check, result, origin, from, to } = values

  // The rates take no result or origin filter: they are split by both already.
  const shared = { project: projectId, check, from, to }
  const rates = useApi<CheckRatesResponse>("/api/check-rates", shared)
  const runs = useApi<TestRunList>("/api/test-runs", {
    ...shared,
    result,
    origin,
    page,
    pageSize,
  })

  return {
    values,
    set,
    rates,
    runs,
    filtered: Boolean(check || result || origin || from || to),
    reset: () => set(NO_FILTERS),
  }
}

export const useTestRun = (id: string) =>
  useApi<TestRunDetails>(`/api/test-runs/${encodeURIComponent(id)}`)
