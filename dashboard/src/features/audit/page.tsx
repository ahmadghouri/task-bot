import { useMemo } from "react"

import { DataTable } from "@/components/data-table"
import { DateRangeFilter, FilterBar, SelectFilter } from "@/components/filters"
import { AsyncView, Page } from "@/components/page"
import { Button } from "@/components/ui/button"
import { formatNumber } from "@/lib/format"

import { auditColumns } from "./columns"
import { RESULT_OPTIONS } from "./labels"
import { Notice } from "./notice"
import type { AuditList } from "./types"
import { useAuditLog } from "./use-audit-log"

export function AuditPage() {
  const { log, filters, setFilters, problem, tooSlow, inProject, filtered, actions, actors, reset } = useAuditLog()
  const columns = useMemo(() => auditColumns((actor) => setFilters({ actor })), [setFilters])

  return (
    <Page title="Audit log" description="Who did what, and whether it worked. Newest first, in your local time.">
      <div className="flex flex-col gap-4">
        <FilterBar active={filtered} onReset={reset}>
          <SelectFilter label="Action" value={filters.action} options={actions} onChange={(action: string) => setFilters({ action })} />
          <SelectFilter label="Result" value={filters.ok} options={RESULT_OPTIONS} onChange={(ok: string) => setFilters({ ok })} />
          <SelectFilter label="Actor" value={filters.actor} options={actors} onChange={(actor: string) => setFilters({ actor })} />
          <DateRangeFilter
            from={filters.from}
            to={filters.to}
            onChange={(range: { from?: string; to?: string }) => setFilters({ from: range.from ?? "", to: range.to ?? "" })}
          />
        </FilterBar>
        {inProject && (
          <p className="text-sm text-muted-foreground">
            Only the selected project is shown. Sign-ins, user changes and Discord commands belong to no project: select all projects to see them.
          </p>
        )}
        {problem ? (
          <Notice problem title="This date range cannot be shown">
            {problem}
          </Notice>
        ) : tooSlow ? (
          <Notice problem title="The search took too long">
            <p>Choose a shorter date range, or select a project.</p>
            <Button variant="outline" size="sm" disabled={log.loading} onClick={log.reload}>
              Try again
            </Button>
          </Notice>
        ) : (
          <AsyncView state={log} emptyTitle="No audit entries">
            {(data: AuditList) => (
              <div className="flex flex-col gap-4">
                {data.truncated && (
                  <Notice title={`Only the newest ${formatNumber(data.total)} matching entries can be opened`}>
                    Choose an earlier or shorter date range to see older entries.
                  </Notice>
                )}
                <DataTable
                  columns={columns}
                  rows={data.items}
                  rowKey={(entry) => entry.id}
                  total={data.total}
                  page={data.page}
                  pageSize={data.pageSize}
                  onPageChange={(page: number) => setFilters({ page: String(page) })}
                  onPageSizeChange={(pageSize: number) => setFilters({ pageSize: String(pageSize) })}
                  loading={log.loading}
                  truncated={data.truncated}
                  emptyTitle="No audit entries"
                  emptyText={filtered || inProject ? "No entries match this selection. Change the filters or the project." : "Entries appear here once someone uses Task Bot."}
                />
              </div>
            )}
          </AsyncView>
        )}
      </div>
    </Page>
  )
}
