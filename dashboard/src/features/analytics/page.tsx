import { CircleAlert } from "lucide-react"

import { DateRangeFilter, FilterBar } from "@/components/filters"
import { AsyncView, Page } from "@/components/page"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useApi } from "@/hooks/use-api"
import { useProject } from "@/hooks/use-project"
import { useUrlState } from "@/hooks/use-url-state"

import { defaultRangeText, hasActivity, rangeProblem, toInterval } from "./analytics"
import { BreakdownView } from "./breakdown-view"
import { SeriesView } from "./series-view"
import type { AnalyticsSeries, TaskBreakdown } from "./types"

export function AnalyticsPage() {
  const [filters, setFilters] = useUrlState({ interval: "daily", from: "", to: "" })
  const { projectId } = useProject()
  const { from, to } = filters
  const interval = toInterval(filters.interval)
  const problem = rangeProblem(interval, from, to)
  const params = { project: projectId, interval, from, to }
  const series = useApi<AnalyticsSeries>(problem ? null : "/api/analytics/series", params)
  const breakdown = useApi<TaskBreakdown>(problem ? null : "/api/analytics/breakdown", params)

  return (
    <Page title="Analytics" description={`Task and check trends in the selected project, or in all projects you can see. Without dates: the ${defaultRangeText(interval)}.`}>
      <div className="flex flex-col gap-4">
        <FilterBar active={interval !== "daily" || Boolean(from || to)} onReset={() => setFilters({ interval: "daily", from: "", to: "" })}>
          <ToggleGroup
            type="single"
            variant="outline"
            aria-label="Group by"
            value={interval}
            onValueChange={(value: string) => value && setFilters({ interval: value })}
          >
            <ToggleGroupItem value="daily">Daily</ToggleGroupItem>
            <ToggleGroupItem value="weekly">Weekly</ToggleGroupItem>
          </ToggleGroup>
          <DateRangeFilter from={from} to={to} onChange={setFilters} />
        </FilterBar>
        {problem ? (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>This date range cannot be shown</AlertTitle>
            <AlertDescription>{problem}</AlertDescription>
          </Alert>
        ) : (
          <>
            <AsyncView
              state={series}
              isEmpty={(data) => !hasActivity(data)}
              emptyTitle="No activity in this range"
              emptyText="No task was started, merged or completed, and no check was run. Try a longer range."
            >
              {(data) => <SeriesView data={data} />}
            </AsyncView>
            <AsyncView
              state={breakdown}
              isEmpty={(data) => data.totals.created === 0}
              emptyTitle="No tasks created in this range"
              emptyText="Types and statuses appear here once a task is created in the selected dates."
            >
              {(data) => <BreakdownView data={data} />}
            </AsyncView>
          </>
        )}
      </div>
    </Page>
  )
}
