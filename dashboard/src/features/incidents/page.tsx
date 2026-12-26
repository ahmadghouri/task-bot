import { PlugIcon } from "lucide-react"

import { DataTable } from "@/components/data-table"
import { FilterBar, SearchFilter, SelectFilter } from "@/components/filters"
import { AsyncView, Page } from "@/components/page"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { useApi } from "@/hooks/use-api"
import { useProject } from "@/hooks/use-project"
import { useUrlState } from "@/hooks/use-url-state"
import { INCIDENT, optionsOf } from "@/lib/status"

import { incidentColumns } from "./columns"
import type { IncidentList } from "./types"

const FILTERS = { q: "", state: "" }

function NotConnected() {
  return (
    <Alert>
      <PlugIcon />
      <AlertTitle>No app is connected</AlertTitle>
      <AlertDescription>
        <p>
          An app can send its errors here, and each new one becomes a ticket.
          The steps and the code to copy are in <code>docs/INCIDENTS.md</code>.
        </p>
      </AlertDescription>
    </Alert>
  )
}

export function IncidentsPage() {
  const { projectId } = useProject()
  const [filters, setFilters] = useUrlState({
    ...FILTERS,
    page: "1",
    pageSize: "20",
  })
  const state = useApi<IncidentList>("/api/incidents", {
    ...filters,
    project: projectId,
  })
  const filtered = Boolean(filters.q || filters.state)
  return (
    <Page
      title="Incidents"
      description="Errors your apps reported by themselves. The same error is one row."
    >
      <FilterBar active={filtered} onReset={() => setFilters(FILTERS)}>
        <SearchFilter
          label="Error or file"
          value={filters.q}
          onChange={(q) => setFilters({ q })}
        />
        <SelectFilter
          label="State"
          value={filters.state}
          options={optionsOf(INCIDENT)}
          onChange={(value) => setFilters({ state: value })}
        />
      </FilterBar>
      <AsyncView state={state}>
        {(data) => (
          <>
            {!data.connected && <NotConnected />}
            <DataTable
              columns={incidentColumns}
              rows={data.items}
              rowKey={(incident) => incident.id}
              total={data.total}
              truncated={data.truncated}
              page={data.page}
              pageSize={data.pageSize}
              onPageChange={(page) => setFilters({ page: String(page) })}
              onPageSizeChange={(size) =>
                setFilters({ pageSize: String(size) })
              }
              loading={state.loading}
              emptyTitle={filtered ? "No matching incidents" : "No incidents"}
              emptyText={
                filtered
                  ? "Change or reset the filters."
                  : "Errors of a connected app appear here."
              }
            />
          </>
        )}
      </AsyncView>
    </Page>
  )
}
