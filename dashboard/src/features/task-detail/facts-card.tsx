import { ExternalLink, ProjectLink } from "@/components/links"
import {
  CiBadge,
  PriorityBadge,
  ReviewBadge,
  UnverifiedBadge,
} from "@/components/status"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { formatDateTime, formatDuration, formatNumber } from "@/lib/format"

import { Fact, Facts } from "./facts"
import { humanize } from "./model"
import type { TaskDetail } from "./types"

// What most people want to know.
export function MainFacts({ task }: { task: TaskDetail }) {
  return (
    <Card>
      <CardContent>
        <Facts>
          <Fact label="Project">
            <ProjectLink
              project={{
                id: task.project.id,
                name: task.project.name ?? "Unnamed project",
              }}
            />
          </Fact>
          <Fact label="Agent">{task.agent ?? "—"}</Fact>
          <Fact label="Issue">
            <Issue issue={task.issue} />
          </Fact>
          <Fact label="Pull request">
            <PullRequest pr={task.pr} />
          </Fact>
          <Fact label="Tests">
            <TestsState verified={task.tests_verified} />
          </Fact>
          <Fact label="Priority">
            <PriorityBadge priority={task.priority} />
          </Fact>
          <Fact label="Started">{formatDateTime(task.started_at)}</Fact>
          <Fact label="Time spent">
            {formatDuration(task.durations.development_ms)}
            {task.durations.development_running && (
              <span className="text-muted-foreground">so far</span>
            )}
          </Fact>
        </Facts>
      </CardContent>
    </Card>
  )
}

export function MoreFacts({ task }: { task: TaskDetail }) {
  const { durations } = task
  return (
    <Card>
      <CardHeader>
        <CardTitle>Details</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{humanize(task.type)}</Badge>
          {task.reopened > 0 && (
            <Badge variant="outline">
              Reopened {formatNumber(task.reopened)}×
            </Badge>
          )}
          {task.labels.map((label, i) => (
            <Badge key={i} variant="secondary">
              {label}
            </Badge>
          ))}
        </div>
      </CardHeader>
      <CardContent>
        <Facts>
          <Fact label="Branch">{task.branch ?? "—"}</Fact>
          <Fact label="Base branch">{task.base ?? "—"}</Fact>
          <Fact label="Review">
            {task.review ? <ReviewBadge review={task.review} /> : "—"}
          </Fact>
          <Fact label="CI">
            {task.ci ? (
              <>
                <CiBadge state={task.ci.state} />
                {task.ci.sha && <code>{task.ci.sha.slice(0, 7)}</code>}
              </>
            ) : (
              "—"
            )}
          </Fact>
          <Fact label="In this status">
            {formatDuration(durations.status_ms)}
            {durations.status_since && (
              <span className="text-muted-foreground">
                since {formatDateTime(durations.status_since)}
              </span>
            )}
          </Fact>
          <Fact label="Created">{formatDateTime(task.created_at)}</Fact>
          <Fact label="Pull request published">
            {formatDateTime(task.finished_at)}
          </Fact>
          <Fact label="Merged">{formatDateTime(task.merged_at)}</Fact>
          <Fact label="Completed">{formatDateTime(task.completed_at)}</Fact>
        </Facts>
      </CardContent>
    </Card>
  )
}

function Issue({ issue }: { issue: TaskDetail["issue"] }) {
  if (!issue) return "—"
  const label = `#${issue.number}`
  return (
    <>
      {issue.url ? (
        <ExternalLink href={issue.url}>{label}</ExternalLink>
      ) : (
        label
      )}
      {issue.state && <Badge variant="outline">{humanize(issue.state)}</Badge>}
    </>
  )
}

function PullRequest({ pr }: { pr: TaskDetail["pr"] }) {
  if (!pr) return "—"
  const label = pr.number === null ? "Pull request" : `#${pr.number}`
  return (
    <>
      {pr.url ? <ExternalLink href={pr.url}>{label}</ExternalLink> : label}
      {pr.draft && <Badge variant="outline">Draft</Badge>}
      {pr.state && <Badge variant="outline">{humanize(pr.state)}</Badge>}
    </>
  )
}

function TestsState({ verified }: { verified: boolean | null }) {
  if (verified === null) return "—"
  if (verified) return <Badge variant="secondary">Passed</Badge>
  return (
    <UnverifiedBadge reason="The project's own checks did not all run and pass when the pull request was published." />
  )
}
