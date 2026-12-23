import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

import { breakdownSummary, countText, statusRows, typeRows } from "./analytics"
import { BreakdownChart } from "./charts"
import { TruncatedNotice } from "./series-view"
import type { TaskBreakdown } from "./types"

export function BreakdownView({ data }: { data: TaskBreakdown }) {
  const total = countText(data.totals.created, data.truncated)
  const charts = [
    { title: "Tasks by type", text: `Created in this range: ${total}.`, rows: typeRows(data) },
    { title: "Tasks by status", text: "The same tasks, by the status they have now.", rows: statusRows(data) },
  ]
  return (
    <div className="flex flex-col gap-4">
      {data.truncated && <TruncatedNotice />}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {charts.map(({ title, text, rows }) => (
          <Card key={title} className="min-w-0">
            <CardHeader>
              <CardTitle>{title}</CardTitle>
              <CardDescription>{text}</CardDescription>
            </CardHeader>
            <CardContent>
              <BreakdownChart summary={`${title}. ${breakdownSummary(rows)}`} rows={rows} />
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
