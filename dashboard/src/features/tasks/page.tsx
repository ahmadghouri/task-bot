import { DataTable } from "@/components/data-table"
import { FilterBar, SearchFilter, SelectFilter } from "@/components/filters"
import { AsyncView, Page } from "@/components/page"

import { taskColumns } from "./columns"
import {
  KIND_OPTIONS,
  PRIORITY_OPTIONS,
  SORT_OPTIONS,
  STATUS_OPTIONS,
  useTasks,
} from "./use-tasks"

export function TasksPage() {
  const { state, filters, setFilters, filtered, reset } = useTasks()
  return (
    <Page
      title="Tasks"
      description="Every task the agents work on or worked on."
    >
      <FilterBar active={filtered} onReset={reset}>
        <SearchFilter
          label="Title or number"
          value={filters.q}
          onChange={(q) => setFilters({ q })}
        />
        <SelectFilter
          label="Status"
          value={filters.status}
          options={STATUS_OPTIONS}
          onChange={(status) => setFilters({ status })}
        />
        <SelectFilter
          label="Priority"
          value={filters.priority}
          options={PRIORITY_OPTIONS}
          onChange={(priority) => setFilters({ priority })}
        />
        <SelectFilter
          label="Type"
          value={filters.kind}
          options={KIND_OPTIONS}
          onChange={(kind) => setFilters({ kind })}
        />
        <SelectFilter
          label="Sort"
          value={filters.sort}
          options={SORT_OPTIONS}
          allLabel={null}
          onChange={(sort) => setFilters({ sort })}
        />
      </FilterBar>
      <AsyncView state={state}>
        {(data) => (
          <DataTable
            columns={taskColumns}
            rows={data.items}
            rowKey={(task) => task.id}
            total={data.total}
            truncated={data.truncated}
            page={data.page}
            pageSize={data.pageSize}
            onPageChange={(page) => setFilters({ page: String(page) })}
            onPageSizeChange={(size) => setFilters({ pageSize: String(size) })}
            loading={state.loading}
            emptyTitle={filtered ? "No matching tasks" : "No tasks yet"}
            emptyText={
              filtered
                ? "Change or reset the filters."
                : "A task appears here when an agent calls start_task."
            }
          />
        )}
      </AsyncView>
    </Page>
  )
}
