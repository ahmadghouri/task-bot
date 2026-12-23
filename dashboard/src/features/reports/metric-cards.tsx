import type { ReactNode } from "react"

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatDuration, formatNumber } from "@/lib/format"
import { hasActivity } from "./report"
import type { ProjectReport } from "./types"

function MetricCard({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>
          <h4>{title}</h4>
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {children}
      </CardContent>
    </Card>
  )
}

const None = ({ children }: { children: ReactNode }) => (
  <p className="text-muted-foreground">{children}</p>
)

function CountTable({
  columns,
  rows,
}: {
  columns: string[]
  rows: { name: string; counts: number[] }[]
}) {
  const [first, ...numbers] = columns
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{first}</TableHead>
          {numbers.map((name) => (
            <TableHead key={name} className="text-right">
              {name}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ name, counts }) => (
          <TableRow key={name}>
            <TableCell className="whitespace-normal wrap-anywhere">
              {name}
            </TableCell>
            {counts.map((count, index) => (
              <TableCell
                key={numbers[index]}
                className="text-right tabular-nums"
              >
                {formatNumber(count)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

export function TestsCard({ tests }: { tests: ProjectReport["tests"] }) {
  return (
    <MetricCard title="Test results">
      {tests.runs === 0 ? (
        <None>No check runs were recorded in this period.</None>
      ) : (
        <>
          <p>
            {formatNumber(tests.runs)} check runs: {formatNumber(tests.passed)}{" "}
            passed, {formatNumber(tests.failed)} failed
          </p>
          <CountTable
            columns={["Check", "Runs", "Passed", "Failed"]}
            rows={tests.checks.map((c) => ({
              name: c.check,
              counts: [c.runs, c.passed, c.failed],
            }))}
          />
        </>
      )}
    </MetricCard>
  )
}

export function DurationCard({
  development,
}: {
  development: ProjectReport["development"]
}) {
  return (
    <MetricCard
      title="Development duration"
      description="Elapsed time from start to review or merge, including idle time."
    >
      {development.tasks === 0 ? (
        <None>No merged tasks to measure in this period.</None>
      ) : (
        <p>
          Average {formatDuration(development.average_ms)} (merged tasks
          measured: {formatNumber(development.tasks)})
        </p>
      )}
    </MetricCard>
  )
}

export function ActivityCard({ project }: { project: ProjectReport }) {
  const { activity } = project
  return (
    <MetricCard
      title="Recorded activity"
      description="Counts what Task Bot recorded. This is not a measure of working hours."
    >
      {!hasActivity(project) ? (
        <None>No activity was recorded in this period.</None>
      ) : (
        <>
          <p>
            Status changes: {formatNumber(activity.status_changes)}. Progress
            updates: {formatNumber(activity.progress_updates)}.
          </p>
          {activity.agents.length > 0 && (
            <CountTable
              columns={["Agent", "Sessions", "Calls", "Failed"]}
              rows={activity.agents.map((a) => ({
                name: a.client,
                counts: [a.sessions, a.calls, a.failed_calls],
              }))}
            />
          )}
        </>
      )}
    </MetricCard>
  )
}
