import { useState } from "react"
import { CircleHelpIcon } from "lucide-react"

import { AsyncView, Page } from "@/components/page"
import { Button } from "@/components/ui/button"
import { useApi } from "@/hooks/use-api"
import { NewTaskButton } from "@/features/tasks/new-task-dialog"
import { useProject } from "@/hooks/use-project"

import { Activity } from "./activity"
import { homeCounts, LIMIT, yourTurn } from "./home-data"
import { HowItWorks } from "./how-it-works"
import { KeyCounts } from "./key-counts"
import type { Overview } from "./types"
import { WorkingNow } from "./working-now"
import { YourTurn } from "./your-turn"

const SEEN = "taskbot-how-it-works-seen"

export function OverviewPage() {
  const { projectId, projects } = useProject()
  const [help, setHelp] = useState(() => localStorage.getItem(SEEN) !== "yes")
  const overview = useApi<Overview>("/api/overview", {
    project: projectId,
    limit: LIMIT,
  })
  const selected = projects.find((project) => project.id === projectId)
  const showHelp = (open: boolean) => {
    localStorage.setItem(SEEN, open ? "no" : "yes")
    setHelp(open)
  }

  return (
    <Page
      title="Home"
      description={
        projectId ? (selected?.name ?? "Selected project") : "All projects"
      }
      actions={
        <>
          {!help && (
            <Button variant="ghost" onClick={() => showHelp(true)}>
              <CircleHelpIcon data-icon="inline-start" />
              How it works
            </Button>
          )}
          <NewTaskButton onCreated={overview.reload} />
        </>
      }
    >
      {help && <HowItWorks onClose={() => showHelp(false)} />}
      <AsyncView
        state={overview}
        isEmpty={(data) => data.projects === 0}
        emptyTitle={projectId ? "Project not found" : "No projects yet"}
        emptyText={
          projectId
            ? "It does not exist, or you do not have access to it."
            : "Open a project in your agent and say: run setup_project. It appears here after that."
        }
      >
        {(data) => {
          const counts = homeCounts(data)
          return (
            <div className="flex flex-col gap-6">
              <KeyCounts counts={counts} truncated={data.tasks.truncated} />
              <YourTurn rows={yourTurn(data)} total={counts.needsYou} />
              <div className="grid items-start gap-6 lg:grid-cols-2">
                <WorkingNow />
                <Activity key={projectId} />
              </div>
            </div>
          )
        }}
      </AsyncView>
    </Page>
  )
}
