import { TriangleAlert } from "lucide-react"

import { ProjectLink } from "@/components/links"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { formatDateTime } from "@/lib/format"
import { ActivityCard, DurationCard, TestsCard } from "./metric-cards"
import {
  formatCount,
  hasActivity,
  isQuiet,
  periodLabel,
  TASK_LISTS,
  totals,
} from "./report"
import { TaskListCard } from "./task-list-card"
import type { ProjectReport, Report } from "./types"

function Summary({
  projects,
  truncated,
}: {
  projects: ProjectReport[]
  truncated: boolean
}) {
  return (
    <Card size="sm">
      <CardContent>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4 xl:grid-cols-7">
          {totals(projects).map(({ key, title, count }) => (
            <div key={key} className="flex flex-col gap-1">
              <dt className="text-sm text-muted-foreground">{title}</dt>
              <dd className="text-2xl font-semibold tabular-nums">
                {formatCount(count, truncated)}
              </dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  )
}

// `full` also shows the parts without data, each saying that there was none.
function ProjectSection({
  project,
  full,
  truncated,
}: {
  project: ProjectReport
  full: boolean
  truncated: boolean
}) {
  const lists = TASK_LISTS.filter(({ key }) => full || project[key].length > 0)
  return (
    <section
      aria-labelledby={`report-${project.id}`}
      className="flex flex-col gap-4"
    >
      <h3
        id={`report-${project.id}`}
        className="text-lg font-semibold wrap-anywhere"
      >
        <ProjectLink project={project} />
      </h3>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {lists.map((list) => (
          <TaskListCard
            key={list.key}
            list={list}
            tasks={project[list.key]}
            truncated={truncated}
          />
        ))}
        {(full || project.tests.runs > 0) && (
          <TestsCard tests={project.tests} />
        )}
        {(full || project.development.tasks > 0) && (
          <DurationCard development={project.development} />
        )}
        {(full || hasActivity(project)) && <ActivityCard project={project} />}
      </div>
    </section>
  )
}

function QuietProjects({
  projects,
  truncated,
}: {
  projects: ProjectReport[]
  truncated: boolean
}) {
  return (
    <section
      aria-labelledby="report-quiet"
      className="flex flex-col gap-2 text-sm"
    >
      <h3 id="report-quiet" className="font-medium">
        {truncated
          ? "Nothing in the loaded data"
          : "No activity or open tasks"}
      </h3>
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {projects.map((project) => (
          <li key={project.id} className="wrap-anywhere">
            <ProjectLink project={project} />
          </li>
        ))}
      </ul>
    </section>
  )
}

export function ReportView({ report }: { report: Report }) {
  const { period, projects, truncated } = report
  const single = projects.length === 1
  const busy = single ? projects : projects.filter((p) => !isQuiet(p))
  const quiet = single ? [] : projects.filter(isQuiet)

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 aria-live="polite" className="text-xl font-semibold">
            {periodLabel(period)}
          </h2>
          {period.partial && <Badge variant="outline">Not over yet</Badge>}
        </div>
        <p className="text-sm text-muted-foreground">
          Days follow the {period.zone} time zone. Data as of{" "}
          {formatDateTime(report.generated_at)}.
        </p>
      </header>

      {truncated && (
        <Alert>
          <TriangleAlert />
          <AlertTitle>This report is incomplete</AlertTitle>
          <AlertDescription>
            There was too much data for one report. Some tasks are missing, task
            counts are minimums and the average duration may be off. Choose one
            project or a shorter period.
          </AlertDescription>
        </Alert>
      )}

      <Summary projects={projects} truncated={truncated} />
      {busy.map((project) => (
        <ProjectSection
          key={project.id}
          project={project}
          full={single}
          truncated={truncated}
        />
      ))}
      {quiet.length > 0 && (
        <QuietProjects projects={quiet} truncated={truncated} />
      )}

      <p className="text-sm text-muted-foreground">
        Token usage: unavailable. Task Bot does not record it.
      </p>
    </div>
  )
}
