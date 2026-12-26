import { ProjectLink, TaskLink } from "@/components/links"
import { IncidentBadge, StatusBadge } from "@/components/status"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Fact, Facts } from "@/features/task-detail/facts"
import { EMPTY, formatDateTime, formatNumber } from "@/lib/format"

import { explain } from "./model"
import type { IncidentDetail } from "./types"

const listed = (values: string[]) => values.join(", ") || EMPTY

export function FactsCard({ incident }: { incident: IncidentDetail }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <h2>What happened</h2>
          <IncidentBadge state={incident.state} />
          {incident.regressions > 0 && (
            <Badge variant="outline">
              Came back {formatNumber(incident.regressions)}×
            </Badge>
          )}
        </CardTitle>
        <CardDescription>{explain(incident)}</CardDescription>
      </CardHeader>
      <CardContent>
        <Facts>
          <Fact label="Project">
            {incident.project ? (
              <ProjectLink project={incident.project} />
            ) : (
              EMPTY
            )}
          </Fact>
          <Fact label="Ticket">
            {incident.task ? (
              <>
                <TaskLink task={{ ...incident.task, title: null }} />
                <StatusBadge status={incident.task.status} />
              </>
            ) : (
              EMPTY
            )}
          </Fact>
          <Fact label="Times">{formatNumber(incident.count)}</Fact>
          <Fact label="Environments">{listed(incident.environments)}</Fact>
          <Fact label="First seen">
            {formatDateTime(incident.first_seen_at)}
          </Fact>
          <Fact label="Last seen">{formatDateTime(incident.last_seen_at)}</Fact>
          <Fact label="Resolved">{formatDateTime(incident.resolved_at)}</Fact>
          <Fact label="Releases">{listed(incident.releases)}</Fact>
          <Fact label="Places in your code">{listed(incident.frames)}</Fact>
          {incident.previous_tasks.length > 0 && (
            <Fact label="Earlier tickets">
              {incident.previous_tasks.map((task) => (
                <TaskLink key={task.id} task={{ ...task, title: null }} />
              ))}
            </Fact>
          )}
        </Facts>
      </CardContent>
    </Card>
  )
}
