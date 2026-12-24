import { useState } from "react"
import { SlidersHorizontalIcon } from "lucide-react"

import { DataTable } from "@/components/data-table"
import { FilterBar, SearchFilter, SelectFilter } from "@/components/filters"
import { AsyncView, Page } from "@/components/page"
import { Button } from "@/components/ui/button"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

import { taskColumns } from "./columns"
import { NewTaskButton } from "./new-task-dialog"
import {
  KIND_OPTIONS,
  PRIORITY_OPTIONS,
  SORT_OPTIONS,
  STATUS_OPTIONS,
  TABS,
  useTasks,
} from "./use-tasks"

export function TasksPage() {
  const { state, filters, setFilters, filtered, reset } = useTasks()
  const isTab = TABS.some((tab) => tab.value === (filters.status || "all"))
  const [more, setMore] = useState(
    !isTab || Boolean(filters.priority || filters.kind)
  )
  return (
    <Page
      title="Tasks"
      description="Everything you asked the agents to do."
      actions={<NewTaskButton onCreated={state.reload} />}
    >
      <Tabs
        value={isTab ? filters.status || "all" : ""}
        onValueChange={(tab) =>
          setFilters({ status: tab === "all" ? "" : tab })
        }
        className="max-w-full overflow-x-auto overflow-y-hidden"
      >
        <TabsList aria-label="Which tasks to show">
          {TABS.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <FilterBar active={filtered} onReset={reset}>
        <SearchFilter
          label="Title or number"
          value={filters.q}
          onChange={(q) => setFilters({ q })}
        />
        {!more && (
          <Button variant="outline" onClick={() => setMore(true)}>
            <SlidersHorizontalIcon data-icon="inline-start" />
            More filters
          </Button>
        )}
        {more && (
          <>
            <SelectFilter
              label="Status"
              value={isTab ? "" : filters.status}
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
          </>
        )}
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
                : "Press New task, or tell your agent what to build or fix."
            }
          />
        )}
      </AsyncView>
    </Page>
  )
}
