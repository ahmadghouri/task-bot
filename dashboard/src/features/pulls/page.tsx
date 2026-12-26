import { useMemo } from "react"
import { FilterBar, SearchFilter, SelectFilter } from "@/components/filters"
import { Page } from "@/components/page"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { LivePreviews } from "@/features/previews/live-previews"
import { useProject } from "@/hooks/use-project"
import { hasRole, useSession } from "@/hooks/use-session"
import { useUrlState } from "@/hooks/use-url-state"
import { issueColumns, pullRequestColumns } from "./columns"
import { DEFAULTS, DRAFT_OPTIONS, hasFilters, NO_FILTERS, STATE_OPTIONS, tabOf, toParams } from "./filters"
import { RecordedTable } from "./recorded-table"

export function PullsPage() {
  const { projectId } = useProject()
  const [filters, setFilters] = useUrlState(DEFAULTS)
  const tab = tabOf(filters.tab)
  const filtered = hasFilters(filters)
  const showProject = !projectId
  const isOwner = hasRole(useSession().user, "owner") // only the owner may start a preview
  const pullColumns = useMemo(() => pullRequestColumns(showProject, isOwner), [showProject, isOwner])
  const issuesColumns = useMemo(() => issueColumns(showProject), [showProject])

  const table = {
    params: toParams(tab, filters, projectId),
    onPageChange: (page: number) => setFilters({ page: String(page) }),
    onPageSizeChange: (pageSize: number) => setFilters({ pageSize: String(pageSize) }),
  }

  return (
    <Page title="Issues and pull requests" description="GitHub issues and pull requests linked to Task Bot tasks. One row per task.">
      {/* The tabs have different states, so those filters do not carry over. */}
      <Tabs value={tab} onValueChange={(value) => setFilters({ tab: value, state: "", draft: "" })} className="gap-4">
        <TabsList>
          <TabsTrigger value="pull-requests">Pull requests</TabsTrigger>
          <TabsTrigger value="issues">Issues</TabsTrigger>
        </TabsList>
        <FilterBar active={filtered} onReset={() => setFilters(NO_FILTERS)}>
          <SearchFilter label="Title or #number" value={filters.q} onChange={(q) => setFilters({ q })} />
          <SelectFilter label="State" value={filters.state} options={STATE_OPTIONS[tab]} onChange={(state) => setFilters({ state })} />
          {tab === "pull-requests" && <SelectFilter label="Draft" value={filters.draft} options={DRAFT_OPTIONS} onChange={(draft) => setFilters({ draft })} />}
        </FilterBar>
        <TabsContent value="pull-requests">
          <LivePreviews enabled={isOwner}>
            <RecordedTable
              {...table}
              path="/api/pull-requests"
              columns={pullColumns}
              emptyTitle={filtered ? "No matching pull requests" : "No pull requests recorded"}
              emptyText={filtered ? "Change or reset the filters." : "A pull request appears here once Task Bot has recorded it on a task."}
            />
          </LivePreviews>
        </TabsContent>
        <TabsContent value="issues">
          <RecordedTable
            {...table}
            path="/api/issues"
            columns={issuesColumns}
            emptyTitle={filtered ? "No matching issues" : "No issues recorded"}
            emptyText={filtered ? "Change or reset the filters." : "An issue appears here once a task is linked to it."}
          />
        </TabsContent>
      </Tabs>
    </Page>
  )
}
