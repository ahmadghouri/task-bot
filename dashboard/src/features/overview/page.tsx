import { useState } from "react"

import { AsyncView, Page } from "@/components/page"
import { useApi } from "@/hooks/use-api"
import { useProject } from "@/hooks/use-project"

import { Activity } from "./activity"
import { Attention } from "./attention"
import { KeyCounts } from "./key-counts"
import { attentionSections, keyCounts, LONG_LIST, SHORT_LIST } from "./overview-data"
import type { Overview } from "./types"

export function OverviewPage() {
  const { projectId, projects } = useProject()
  const [expanded, setExpanded] = useState(false)
  const overview = useApi<Overview>("/api/overview", {
    project: projectId,
    limit: expanded ? LONG_LIST : SHORT_LIST,
  })
  const selected = projects.find((project) => project.id === projectId)

  return (
    <Page title="Overview" description={projectId ? (selected?.name ?? "Selected project") : "All projects you have access to"}>
      <div className="flex flex-col gap-8">
        <AsyncView
          state={overview}
          isEmpty={(data) => data.projects === 0}
          emptyTitle={projectId ? "Project not found" : "No projects"}
          emptyText={
            projectId
              ? "It does not exist, or you do not have access to it."
              : "No project is recorded yet, or you have not been given access to one."
          }
        >
          {(data) => (
            <div className="flex flex-col gap-8">
              <KeyCounts counts={keyCounts(data)} />
              <Attention sections={attentionSections(data)} expanded={expanded} loading={overview.loading} onExpandedChange={setExpanded} />
            </div>
          )}
        </AsyncView>
        <Activity />
      </div>
    </Page>
  )
}
