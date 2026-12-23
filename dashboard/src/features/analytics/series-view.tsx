import { Info } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { formatDuration, formatNumber, formatPercent } from "@/lib/format"

import { countRows, countText, durationRows, hoursText, passRateRows, periodLabel, seriesSummary, sharedMax } from "./analytics"
import { CountChart, TrendChart } from "./charts"
import type { AnalyticsSeries } from "./types"

const TASK_CHARTS = [
  { key: "started", name: "Started" },
  { key: "merged", name: "Merged" },
  { key: "completed", name: "Completed" },
] as const

export function TruncatedNotice() {
  return (
    <Alert>
      <Info />
      <AlertTitle>This range has more data than one chart can read</AlertTitle>
      <AlertDescription>The oldest records are missing, so counts are minimums and averages are incomplete. Choose a shorter range.</AlertDescription>
    </Alert>
  )
}

function Charts({ data }: { data: AnalyticsSeries }) {
  const { points, totals, truncated, range } = data
  const max = sharedMax(points)
  const each = range.interval === "weekly" ? "week" : "day"
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Tasks per {each}</CardTitle>
          <CardDescription>All three charts use the same scale.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6 md:grid-cols-3">
          {TASK_CHARTS.map(({ key, name }) => {
            const total = countText(totals.tasks[key], truncated)
            return (
              <div key={key} className="flex min-w-0 flex-col gap-2">
                <h3 className="text-sm font-medium">{name}: {total}</h3>
                <CountChart name={name} summary={`Tasks ${name.toLowerCase()} per ${each}, ${total} in total`} rows={countRows(points, key)} max={max} />
              </div>
            )
          })}
        </CardContent>
      </Card>
      <Card className="min-w-0">
        <CardHeader>
          <CardTitle>Average development time</CardTitle>
          <CardDescription>
            Elapsed time from start to review, by merge {each}. Not working hours. A gap means no measured merge.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <TrendChart
            name="Average"
            summary={`Average development time per ${each}, ${formatDuration(totals.development.average_ms)} over the whole range`}
            rows={durationRows(points)}
            formatTick={(hours) => `${formatNumber(hours)}h`}
            formatValue={hoursText}
          />
        </CardContent>
      </Card>
      <Card className="min-w-0">
        <CardHeader>
          <CardTitle>Check pass rate</CardTitle>
          <CardDescription>Only checks that Task Bot ran itself. A gap means no check runs.</CardDescription>
        </CardHeader>
        <CardContent>
          <TrendChart
            name="Passed"
            summary={`Check pass rate per ${each}, ${formatPercent(totals.checks.pass_rate)} over the whole range`}
            rows={passRateRows(points)}
            domain={[0, 1]}
            formatTick={formatPercent}
            formatValue={formatPercent}
          />
        </CardContent>
      </Card>
    </div>
  )
}

function PointsTable({ data }: { data: AnalyticsSeries }) {
  return (
    <Table>
      <TableCaption>The same figures as the charts. A dash means there is no data to average.</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Period</TableHead>
          {["Started", "Merged", "Completed", "Average development", "Tasks measured", "Check runs", "Pass rate"].map((name) => (
            <TableHead key={name} className="text-right">{name}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.points.map((p) => (
          <TableRow key={p.date}>
            <TableCell>{periodLabel(p)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatNumber(p.tasks.started)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatNumber(p.tasks.merged)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatNumber(p.tasks.completed)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatDuration(p.development.average_ms)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatNumber(p.development.tasks)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatNumber(p.checks.runs)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatPercent(p.checks.pass_rate)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

export function SeriesView({ data }: { data: AnalyticsSeries }) {
  return (
    <div className="flex flex-col gap-4">
      {data.truncated && <TruncatedNotice />}
      <Card>
        <CardHeader>
          <CardTitle>Summary</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <p>{seriesSummary(data)}</p>
          {data.range.partial && (
            <p className="text-muted-foreground">
              The current {data.range.interval === "weekly" ? "week" : "day"} is not over yet. It is drawn as a fainter bar or a hollow dot.
            </p>
          )}
        </CardContent>
      </Card>
      <Tabs defaultValue="charts">
        <TabsList aria-label="View">
          <TabsTrigger value="charts">Charts</TabsTrigger>
          <TabsTrigger value="table">Table</TabsTrigger>
        </TabsList>
        <TabsContent value="charts"><Charts data={data} /></TabsContent>
        <TabsContent value="table"><PointsTable data={data} /></TabsContent>
      </Tabs>
    </div>
  )
}
