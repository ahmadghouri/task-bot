import type { ReactNode } from "react"

import { ExternalLink } from "@/components/links"
import { CheckBadge, StatusBadge } from "@/components/status"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatDate, formatDateTime, formatRelative } from "@/lib/format"

import { checkResult, formatCount, usedStatuses } from "./logic"
import type { ProjectDetail, RecordedCheck } from "./types"

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[10rem_1fr]">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  )
}

function Names({ names }: { names: string[] }) {
  return (
    <span className="flex flex-wrap gap-1">
      {names.map((name) => (
        <Badge key={name} variant="outline">
          {name}
        </Badge>
      ))}
    </span>
  )
}

const NotRecorded = () => <span className="text-muted-foreground">Not recorded</span>

export function DetailsCard({ project }: { project: ProjectDetail }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Details</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-3 text-sm">
          <Detail label="Repository">
            {project.repo_url ? (
              <ExternalLink href={project.repo_url}>{project.repo}</ExternalLink>
            ) : (
              (project.repo ?? <NotRecorded />)
            )}
          </Detail>
          <Detail label="Base branch">{project.base_branch ?? <NotRecorded />}</Detail>
          <Detail label="Protected branches">
            {project.protected_branches.length > 0 ? <Names names={project.protected_branches} /> : <NotRecorded />}
          </Detail>
          <Detail label="Discord">{project.discord_enabled ? "Enabled" : "Not enabled"}</Detail>
          <Detail label="Last activity">
            {project.last_activity_at ? (
              <time dateTime={project.last_activity_at} title={formatDateTime(project.last_activity_at)}>
                {formatRelative(project.last_activity_at)}
              </time>
            ) : (
              <NotRecorded />
            )}
          </Detail>
          <Detail label="Added">{formatDate(project.created_at)}</Detail>
        </dl>
      </CardContent>
    </Card>
  )
}

export function TasksCard({ tasks }: { tasks: ProjectDetail["tasks"] }) {
  const statuses = usedStatuses(tasks)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Tasks</CardTitle>
        <CardDescription>
          {formatCount(tasks.active, tasks.truncated)} active, {formatCount(tasks.total, tasks.truncated)} in total
        </CardDescription>
      </CardHeader>
      <CardContent className="text-sm">
        {statuses.length === 0 ? (
          <p className="text-muted-foreground">No tasks recorded for this project.</p>
        ) : (
          <ul className="grid gap-2">
            {statuses.map(({ status, count }) => (
              <li key={status} className="flex items-center justify-between gap-4">
                <StatusBadge status={status} />
                <span className="tabular-nums">{formatCount(count, tasks.truncated)}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

export function ChecksCard({ configured, recorded }: { configured: string[]; recorded: RecordedCheck[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Checks</CardTitle>
        <CardDescription>
          Only the test command is stored here. Other checks in the project configuration may exist without being listed.
          Results come from the newest 200 check runs of the project's own commands, so an older check may be missing.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        <dl>
          <Detail label="Configured checks">{configured.length > 0 ? <Names names={configured} /> : <NotRecorded />}</Detail>
        </dl>
        {recorded.length === 0 ? (
          <p className="text-muted-foreground">No check results recorded for this project.</p>
        ) : (
          <Table aria-label="Latest result of each check">
            <TableHeader>
              <TableRow>
                <TableHead>Check</TableHead>
                <TableHead>Latest result</TableHead>
                <TableHead>Last run</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {recorded.map((check) => (
                <TableRow key={check.name}>
                  <TableCell>{check.name}</TableCell>
                  <TableCell>
                    <CheckBadge result={checkResult(check)} />
                  </TableCell>
                  <TableCell>{formatDateTime(check.last_run_at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
