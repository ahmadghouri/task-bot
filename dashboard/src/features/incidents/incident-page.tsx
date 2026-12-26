import { SearchXIcon } from "lucide-react"
import { Link, useParams } from "react-router"

import { AsyncView, Page } from "@/components/page"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { useApi } from "@/hooks/use-api"

import { IncidentActions } from "./actions"
import { FactsCard } from "./facts-card"
import { ReportsCard } from "./reports-card"
import type { IncidentDetail } from "./types"

export function IncidentPage() {
  const { id = "" } = useParams()
  // The key drops the old incident at once when a link opens another one.
  return <IncidentLoader key={id} id={id} />
}

function IncidentLoader({ id }: { id: string }) {
  const state = useApi<IncidentDetail>(
    `/api/incidents/${encodeURIComponent(id)}`
  )
  const { data } = state
  if (state.error?.status === 404) return <IncidentNotFound />
  return (
    <Page
      title={data ? `${data.type ?? "Error"} (${data.short})` : "Incident"}
      description={data?.message}
      actions={
        data && <IncidentActions incident={data} onChanged={state.reload} />
      }
    >
      <AsyncView state={state}>
        {(incident) => (
          <>
            <FactsCard incident={incident} />
            <ReportsCard incident={incident} />
          </>
        )}
      </AsyncView>
    </Page>
  )
}

function IncidentNotFound() {
  return (
    <Page title="Incident not found">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <SearchXIcon aria-hidden />
          </EmptyMedia>
          <EmptyTitle>This incident was not found</EmptyTitle>
          <EmptyDescription>
            The link may be wrong, the project may not be yours, or it was
            deleted: errors without a ticket are removed after 90 quiet days.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild variant="outline">
            <Link to="/incidents">View all incidents</Link>
          </Button>
        </EmptyContent>
      </Empty>
    </Page>
  )
}
