import { ChevronLeft, ChevronRight, Copy } from "lucide-react"
import { toast } from "sonner"

import { AsyncView, Page } from "@/components/page"
import { Button } from "@/components/ui/button"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useApi } from "@/hooks/use-api"
import { useProject } from "@/hooks/use-project"
import { useUrlState } from "@/hooks/use-url-state"
import { ReportView } from "./report-view"
import type { ReportKind, ReportResponse } from "./types"

async function copyMarkdown(markdown: string) {
  try {
    await navigator.clipboard.writeText(markdown)
    toast.success("Report copied as Markdown")
  } catch {
    // Denied by the user, or the page is not on localhost or HTTPS.
    toast.error("Could not copy the report", {
      description: "Allow clipboard access for this page and try again.",
    })
  }
}

export function ReportsPage() {
  const { projectId } = useProject()
  const [values, setValues] = useUrlState({ kind: "daily", date: "" })
  const kind: ReportKind = values.kind === "weekly" ? "weekly" : "daily"
  const state = useApi<ReportResponse>("/api/reports", {
    kind,
    date: values.date,
    project: projectId,
  })
  const { data, error, loading } = state
  const unit = kind === "weekly" ? "week" : "day"

  // Old data stays while the next report loads: its neighbours are wrong after a switch, and it must not be copied.
  const current = data?.report.period.kind === kind && !error ? data : undefined
  const previous = current?.previous_date
  const next = current?.next_date

  return (
    <Page
      title="Reports"
      description="What happened in a day or a week, from recorded history."
      actions={
        <Button
          variant="outline"
          disabled={!current || loading}
          onClick={() => current && void copyMarkdown(current.markdown)}
        >
          <Copy data-icon="inline-start" />
          Copy as Markdown
        </Button>
      }
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center gap-3">
          <ToggleGroup
            type="single"
            variant="outline"
            spacing={0}
            aria-label="Report period"
            value={kind}
            onValueChange={(value) => value && setValues({ kind: value })}
          >
            <ToggleGroupItem value="daily">Daily</ToggleGroupItem>
            <ToggleGroupItem value="weekly">Weekly</ToggleGroupItem>
          </ToggleGroup>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              aria-label={`Previous ${unit}`}
              disabled={!previous}
              onClick={() => previous && setValues({ date: previous })}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label={`Next ${unit}`}
              disabled={!next}
              onClick={() => next && setValues({ date: next })}
            >
              <ChevronRight />
            </Button>
            <Button
              variant="ghost"
              disabled={!values.date}
              onClick={() => setValues({ date: "" })}
            >
              {kind === "weekly" ? "This week" : "Today"}
            </Button>
          </div>
        </div>

        <AsyncView
          state={state}
          isEmpty={(response) => response.report.projects.length === 0}
          emptyTitle="No projects to report on"
          emptyText="A project appears here after Task Bot has been used in it and you have access to it."
        >
          {({ report }) => (
            // A new period starts with its long lists closed.
            <ReportView
              key={`${report.period.kind}-${report.period.from}`}
              report={report}
            />
          )}
        </AsyncView>
      </div>
    </Page>
  )
}
