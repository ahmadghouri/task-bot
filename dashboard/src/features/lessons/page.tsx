import { useMemo, useState } from "react"

import { DataTable } from "@/components/data-table"
import { FilterBar, SearchFilter, SelectFilter } from "@/components/filters"
import { AsyncView, Page } from "@/components/page"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

import { lessonColumns } from "./columns"
import { LessonSheet } from "./lesson-sheet"
import type { LessonRow } from "./types"
import { KIND_OPTIONS, SORT_OPTIONS, TABS, useLessons } from "./use-lessons"

export function LessonsPage() {
  const { state, filters, setFilters, filtered, reset } = useLessons()
  const [open, setOpen] = useState<LessonRow | null>(null)
  const columns = useMemo(() => lessonColumns(setOpen), [])
  const archived = filters.status === "archived"

  return (
    <Page
      title="Lessons"
      description="What past tasks taught. Agents see the few that fit their task, as notes to check."
    >
      <Tabs
        value={filters.status}
        onValueChange={(status) => setFilters({ status })}
      >
        <TabsList aria-label="Which lessons to show">
          {TABS.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <FilterBar active={filtered} onReset={reset}>
        <SearchFilter
          label="Text, file or number"
          value={filters.q}
          onChange={(q) => setFilters({ q })}
        />
        <SelectFilter
          label="Learned from"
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
            columns={columns}
            rows={data.items}
            rowKey={(lesson) => lesson.id}
            total={data.total}
            truncated={data.truncated}
            page={data.page}
            pageSize={data.pageSize}
            onPageChange={(page) => setFilters({ page: String(page) })}
            onPageSizeChange={(size) => setFilters({ pageSize: String(size) })}
            loading={state.loading}
            emptyTitle={
              filtered
                ? "No matching lessons"
                : archived
                  ? "Nothing archived"
                  : "No lessons yet"
            }
            emptyText={
              filtered
                ? "Change or reset the filters."
                : archived
                  ? "Lessons you archive are kept here."
                  : "They appear by themselves when a task finishes: checks that failed first, solved blockers, bugs and their fixes."
            }
          />
        )}
      </AsyncView>
      {open && (
        <LessonSheet
          key={open.id}
          lesson={open}
          onClose={() => setOpen(null)}
          onChanged={state.reload}
        />
      )}
    </Page>
  )
}
