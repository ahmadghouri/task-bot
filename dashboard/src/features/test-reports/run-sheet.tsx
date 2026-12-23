import type { ReactNode } from "react"
import { Eye, EyeOff, TriangleAlert } from "lucide-react"

import { ProjectLink, TaskLink } from "@/components/links"
import { AsyncView } from "@/components/page"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { formatDateTime, formatDuration } from "@/lib/format"

import { OriginBadge, ResultBadge } from "./badges"
import { checkLabel, ORIGIN_TEXT, testsText } from "./labels"
import type { TestRun, TestRunDetails } from "./types"
import { useTestRun } from "./use-test-reports"

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-3 sm:gap-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm break-words sm:col-span-2">{children}</dd>
    </div>
  )
}

function RunDetails({ run }: { run: TestRunDetails }) {
  const reported = run.origin === "reported"
  const origin = ORIGIN_TEXT[run.origin]
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <ResultBadge run={run} />
          <OriginBadge origin={run.origin} />
        </div>
        <p className="text-sm text-muted-foreground">
          {origin.title}. {origin.text}
        </p>
      </div>

      {run.allowed_failure && (
        <Alert>
          <TriangleAlert />
          <AlertTitle>Failure allowed by the user</AlertTitle>
          <AlertDescription>
            {run.allowed_failure} The run still counts as failed.
          </AlertDescription>
        </Alert>
      )}

      <dl className="flex flex-col gap-4">
        <Detail label="Project">
          {run.project ? <ProjectLink project={run.project} /> : "—"}
        </Detail>
        <Detail label="Task">
          {run.task ? (
            <TaskLink task={{ ...run.task, title: run.task.title ?? undefined }} />
          ) : (
            "—"
          )}
        </Detail>
        <Detail label={reported ? "Reported" : "Recorded"}>
          {formatDateTime(run.created_at)}
        </Detail>
        {reported && (
          <Detail label="Reported by">{run.reported_by ?? "Not recorded"}</Detail>
        )}
        {reported && run.note && <Detail label="Agent's note">{run.note}</Detail>}
        <Detail label={reported ? "Claimed command" : "Command"}>
          {run.command ? (
            <code className="break-all">{run.command}</code>
          ) : (
            "Not recorded"
          )}
        </Detail>
        <Detail label="Commit">
          {run.commit ? (
            <code className="break-all">{run.commit}</code>
          ) : (
            "Not tied to a commit"
          )}
        </Detail>
        <Detail label={reported ? "Claimed tests" : "Tests"}>{testsText(run)}</Detail>
        {!reported && (
          <>
            <Detail label="Duration">{formatDuration(run.duration_ms)}</Detail>
            <Detail label="Exit code">{run.exit_code ?? "Not recorded"}</Detail>
            <Detail label="Timed out">{run.timed_out ? "Yes" : "No"}</Detail>
          </>
        )}
      </dl>

      <Alert>
        <EyeOff />
        <AlertTitle>Command output is not stored</AlertTitle>
        <AlertDescription>
          {reported
            ? "Task Bot ran nothing for this report, so it has no output. It never stores command output, because output can contain secrets."
            : "This is deliberate: output can contain secrets. Run the command again to see it."}
        </AlertDescription>
      </Alert>
    </div>
  )
}

// Mounted only while the sheet is open, so a run is fetched when it is asked for.
function LoadedRun({ id }: { id: string }) {
  const state = useTestRun(id)
  return (
    <AsyncView state={state} emptyTitle="Check run not found">
      {(run: TestRunDetails) => <RunDetails run={run} />}
    </AsyncView>
  )
}

export function RunSheet({ run }: { run: TestRun }) {
  const label = checkLabel(run.check)
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`View ${label} run of ${formatDateTime(run.created_at)}`}
        >
          <Eye />
        </Button>
      </SheetTrigger>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{label} run</SheetTitle>
          <SheetDescription>Details of one check run.</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-4">
          <LoadedRun id={run.id} />
        </div>
      </SheetContent>
    </Sheet>
  )
}
