import { useState } from "react"
import { InfoIcon } from "lucide-react"

import { DataTable } from "@/components/data-table"
import { DateRangeFilter, FilterBar, SelectFilter } from "@/components/filters"
import { AsyncView, Page } from "@/components/page"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

import { agentColumns, sessionColumns } from "./columns"
import type { AgentsResponse } from "./types"
import { agentPage, rangeText, useAgentActivity } from "./use-agent-activity"

const EMPTY_TITLE = "No recorded calls"
const EMPTY_TEXT = "No Task Bot calls were recorded for these filters."

export function AgentsPage() {
  const activity = useAgentActivity()
  const { agents, sessions, filters } = activity
  const range = agents.data?.range
  const truncated = agents.data?.truncated || sessions.data?.truncated

  return (
    <Page title="Agent activity" description="Task Bot calls made by coding agents in the selected project, or in all projects you can see.">
      <div className="flex flex-col gap-6">
        <Alert>
          <InfoIcon />
          <AlertTitle>Recorded calls, not working time</AlertTitle>
          <AlertDescription>
            <p>
              These numbers count recorded Task Bot calls. They do not show how long an agent worked or what it did
              outside Task Bot. Token usage is unavailable because it is not recorded.
            </p>
            {truncated && <p>The call limit was reached. Only the newest calls are counted, so all numbers are minimums.</p>}
          </AlertDescription>
        </Alert>

        <div className="flex flex-col gap-2">
          <FilterBar onReset={activity.reset} active={activity.active}>
            <SelectFilter
              label="Agent"
              allLabel="All agents"
              value={filters.agent}
              options={activity.agentOptions}
              onChange={activity.setAgent}
            />
            <DateRangeFilter from={filters.from} to={filters.to} onChange={activity.setRange} />
          </FilterBar>
          <p className="text-sm text-muted-foreground">
            {range && `${rangeText(range)}. `}The default is the last 30 days; the longest range is 92 days.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Agents</CardTitle>
            <CardDescription>Activity per coding agent, most recent call first.</CardDescription>
          </CardHeader>
          <CardContent>
            <AsyncView
              state={agents}
              isEmpty={(data) => data.total === 0}
              emptyTitle={EMPTY_TITLE}
              emptyText={EMPTY_TEXT}
            >
              {(data) => <AgentsTable data={data} agent={filters.agent} loading={agents.loading} />}
            </AsyncView>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Sessions</CardTitle>
            <CardDescription>
              Counts cover the selected dates only. An unknown session end means no end is available. It does not mean the
              agent is online.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <AsyncView
              state={sessions}
              isEmpty={(data) => data.total === 0}
              emptyTitle={EMPTY_TITLE}
              emptyText={EMPTY_TEXT}
            >
              {(data) => (
                <DataTable
                  columns={sessionColumns}
                  rows={data.items}
                  rowKey={(row) => row.id}
                  total={data.total}
                  page={data.page}
                  pageSize={data.pageSize}
                  onPageChange={activity.setPage}
                  onPageSizeChange={activity.setPageSize}
                  loading={sessions.loading}
                  truncated={data.truncated}
                  emptyTitle="No sessions on this page"
                  emptyText="Go back to an earlier page."
                />
              )}
            </AsyncView>
          </CardContent>
        </Card>
      </div>
    </Page>
  )
}

function AgentsTable({ data, agent, loading }: { data: AgentsResponse; agent: string; loading: boolean }) {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const visible = agentPage(data.items, agent, page, pageSize)

  return (
    <div className="flex flex-col gap-2">
      <DataTable
        columns={agentColumns}
        rows={visible.rows}
        rowKey={(row) => row.agent}
        total={visible.total}
        page={visible.page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size)
          setPage(1)
        }}
        loading={loading}
        truncated={data.truncated}
        emptyTitle={EMPTY_TITLE}
        emptyText={EMPTY_TEXT}
      />
      {data.total > data.items.length && (
        <p className="text-sm text-muted-foreground">
          Only the {data.items.length} most recently active of {data.total} agents are listed.
        </p>
      )}
    </div>
  )
}
