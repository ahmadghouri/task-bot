import { DataTable } from "@/components/data-table"
import { DateRangeFilter, FilterBar, SelectFilter } from "@/components/filters"
import { AsyncView, Page } from "@/components/page"

import { columns } from "./columns"
import { CHECK_OPTIONS, ORIGIN_OPTIONS, RESULT_OPTIONS } from "./labels"
import { PassRates } from "./pass-rates"
import type { CheckRatesResponse, TestRunList } from "./types"
import { useTestReports } from "./use-test-reports"

export function TestReportsPage() {
  const { values, set, rates, runs, filtered, reset } = useTestReports()

  return (
    <Page
      title="Test reports"
      description="Lint, typecheck, test and build runs. Verified, unverified and claimed results are counted separately."
    >
      <FilterBar onReset={reset} active={filtered}>
        <SelectFilter
          label="Check"
          value={values.check}
          options={CHECK_OPTIONS}
          onChange={(check: string) => set({ check })}
        />
        <SelectFilter
          label="Result"
          value={values.result}
          options={RESULT_OPTIONS}
          onChange={(result: string) => set({ result })}
        />
        <SelectFilter
          label="Origin"
          value={values.origin}
          options={ORIGIN_OPTIONS}
          onChange={(origin: string) => set({ origin })}
        />
        <DateRangeFilter
          from={values.from}
          to={values.to}
          onChange={(range: { from: string; to: string }) => set(range)}
        />
      </FilterBar>

      <section aria-labelledby="pass-rates" className="flex flex-col gap-4">
        <div>
          <h2 id="pass-rates" className="text-lg font-medium">
            Pass rate per check
          </h2>
          <p className="text-sm text-muted-foreground">
            Uses the project, check and date filters, not result or origin.
          </p>
        </div>
        <AsyncView
          state={rates}
          isEmpty={(data: CheckRatesResponse) => data.checks.length === 0}
          emptyTitle="No pass rates"
          emptyText="No check runs are recorded for this selection."
        >
          {(data: CheckRatesResponse) => <PassRates data={data} />}
        </AsyncView>
      </section>

      <section aria-labelledby="check-runs" className="flex flex-col gap-4">
        <div>
          <h2 id="check-runs" className="text-lg font-medium">
            Check runs
          </h2>
          {runs.data && (
            <p className="text-sm text-muted-foreground">
              Newest first. Date filters use the {runs.data.period.zone} time zone.
            </p>
          )}
        </div>
        <AsyncView state={runs} emptyTitle="No check runs">
          {(data: TestRunList) => (
            <DataTable
              columns={columns}
              rows={data.items}
              rowKey={(run) => run.id}
              total={data.total}
              page={data.page}
              pageSize={data.pageSize}
              onPageChange={(page: number) => set({ page: String(page) })}
              onPageSizeChange={(size: number) => set({ pageSize: String(size) })}
              loading={runs.loading}
              truncated={data.truncated}
              emptyTitle="No check runs"
              emptyText={
                filtered
                  ? "No runs match these filters."
                  : "No check runs are recorded yet."
              }
            />
          )}
        </AsyncView>
      </section>
    </Page>
  )
}
