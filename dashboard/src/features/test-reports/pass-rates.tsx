import type { ReactNode } from "react"

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Separator } from "@/components/ui/separator"
import { formatPercent } from "@/lib/format"

import { OriginBadge } from "./badges"
import { checkLabel, countsText, ORIGIN_TEXT } from "./labels"
import type { CheckRates, CheckRatesResponse, Counts, Origin } from "./types"

function OriginCounts({
  origin,
  counts,
  children,
}: {
  origin: Origin
  counts: Counts
  children?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm">{ORIGIN_TEXT[origin].title}</span>
        <OriginBadge origin={origin} />
      </div>
      {counts.runs > 0 && children}
      <p className="text-sm text-muted-foreground">
        {counts.runs > 0 ? countsText(counts) : "No runs"}
      </p>
    </div>
  )
}

function CheckCard({ rates }: { rates: CheckRates }) {
  const { check, project_check, agent_command, reported } = rates
  const label = checkLabel(check)
  return (
    <Card>
      <CardHeader>
        <CardTitle>{label}</CardTitle>
        <CardDescription>
          {project_check.pass_rate === null
            ? "No verified pass rate"
            : `${formatPercent(project_check.pass_rate)} verified pass rate`}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <OriginCounts origin="project_check" counts={project_check}>
          {project_check.pass_rate !== null && (
            <Progress
              value={project_check.pass_rate * 100}
              aria-label={`${label}: verified pass rate`}
            />
          )}
        </OriginCounts>
        <Separator />
        <OriginCounts origin="agent_command" counts={agent_command}>
          <p className="text-sm">
            {formatPercent(agent_command.pass_rate)} unverified pass rate
          </p>
        </OriginCounts>
        <Separator />
        <OriginCounts origin="reported" counts={reported}>
          <p className="text-sm">No pass rate: Task Bot ran nothing</p>
        </OriginCounts>
      </CardContent>
    </Card>
  )
}

export function PassRates({ data }: { data: CheckRatesResponse }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {data.checks.map((rates) => (
          <CheckCard key={rates.check} rates={rates} />
        ))}
      </div>
      {data.truncated && (
        <p className="text-sm text-muted-foreground">
          More than 10,000 runs match. Only the newest 10,000 are counted here.
        </p>
      )}
    </div>
  )
}
