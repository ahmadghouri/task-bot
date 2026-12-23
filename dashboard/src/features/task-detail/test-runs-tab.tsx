import { DataTable, type ColumnDef } from "@/components/data-table"
import { AsyncView } from "@/components/page"
import { CheckBadge, UnverifiedBadge } from "@/components/status"
import { Badge } from "@/components/ui/badge"
import { useApi } from "@/hooks/use-api"
import { formatDateTime, formatDuration } from "@/lib/format"

import {
  checkResult,
  claimText,
  humanize,
  ORIGINS,
  runNotes,
  taskPath,
  testCounts,
} from "./model"
import { TestSummary } from "./test-summary"
import type { TestRun, TestRuns } from "./types"
import type { TaskTabs } from "./use-task-tabs"

const columns: ColumnDef<TestRun>[] = [
  {
    id: "at",
    header: "Time",
    cell: ({ row }) => formatDateTime(row.original.at),
  },
  {
    id: "check",
    header: "Check",
    cell: ({ row }) => (
      <div className="flex max-w-md min-w-48 flex-col gap-1 whitespace-normal">
        <span className="font-medium">{humanize(row.original.check)}</span>
        <code className="break-all text-muted-foreground">
          {row.original.command ?? "—"}
        </code>
      </div>
    ),
  },
  {
    id: "result",
    header: "Result",
    cell: ({ row }) => <Result run={row.original} />,
  },
  {
    id: "origin",
    header: "Source",
    cell: ({ row }) => <Origin run={row.original} />,
  },
  {
    id: "tests",
    header: "Tests",
    cell: ({ row }) => testCounts(row.original),
  },
  {
    id: "duration",
    header: "Duration",
    cell: ({ row }) => formatDuration(row.original.duration_ms),
  },
  {
    id: "commit",
    header: "Commit",
    cell: ({ row }) => <code>{row.original.commit?.slice(0, 7) ?? "—"}</code>,
  },
]

// A claim never gets the same badge as a run that really happened.
function Result({ run }: { run: TestRun }) {
  return (
    <div className="flex min-w-40 flex-col items-start gap-1 whitespace-normal">
      {run.origin === "reported" ? (
        <Badge variant="outline">{claimText(run.passed)}</Badge>
      ) : (
        <CheckBadge result={checkResult(run.passed)} />
      )}
      {!run.verified && <UnverifiedBadge reason={ORIGINS[run.origin].reason} />}
      {runNotes(run).map((note) => (
        <span key={note} className="break-words text-muted-foreground">
          {note}
        </span>
      ))}
    </div>
  )
}

function Origin({ run }: { run: TestRun }) {
  return (
    <div className="flex max-w-sm min-w-40 flex-col gap-1 whitespace-normal">
      <span>{ORIGINS[run.origin].label}</span>
      {run.reported_by && (
        <span className="text-muted-foreground">{run.reported_by}</span>
      )}
      {run.note && (
        <span className="break-words text-muted-foreground">{run.note}</span>
      )}
    </div>
  )
}

export function TestRunsTab({
  taskId,
  tabs,
}: {
  taskId: string
  tabs: TaskTabs
}) {
  const runs = useApi<TestRuns>(`${taskPath(taskId)}/test-runs`, tabs.paging)
  return (
    <AsyncView
      state={runs}
      isEmpty={(data) => data.total === 0}
      emptyTitle="No test runs"
      emptyText="No checks were run or reported for this task."
    >
      {(data) => (
        <div className="flex flex-col gap-4">
          <TestSummary summary={data.summary} />
          <DataTable
            columns={columns}
            rows={data.items}
            rowKey={(run) => run.id}
            total={data.total}
            page={data.page}
            pageSize={data.pageSize}
            loading={runs.loading}
            emptyTitle="Nothing on this page"
            {...tabs.tableProps}
          />
          <p className="text-sm text-muted-foreground">
            Command output is not stored, because it can contain secrets.
          </p>
        </div>
      )}
    </AsyncView>
  )
}
