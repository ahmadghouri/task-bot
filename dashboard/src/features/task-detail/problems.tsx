import { BanIcon, CircleAlertIcon, ClockIcon } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { formatDateTime } from "@/lib/format"

import { problemsOf } from "./model"
import type { TaskDetail } from "./types"

export function Problems({ task }: { task: TaskDetail }) {
  const problems = problemsOf(task)
  const blocked = task.status === "blocked"
  if (!blocked && !problems.length) return null

  return (
    <div className="flex flex-col gap-3">
      {blocked && (
        <Alert variant="destructive">
          <BanIcon aria-hidden />
          <AlertTitle>This task is blocked</AlertTitle>
          <AlertDescription className="break-words whitespace-pre-wrap">
            {task.blocked_reason ?? "No reason was recorded."}
          </AlertDescription>
        </Alert>
      )}
      {problems.map((problem) => (
        <Alert
          key={problem.key}
          variant={problem.severe ? "destructive" : "default"}
        >
          {problem.severe ? (
            <CircleAlertIcon aria-hidden />
          ) : (
            <ClockIcon aria-hidden />
          )}
          <AlertTitle>{problem.title}</AlertTitle>
          <AlertDescription>
            <p className="break-words">{problem.text}</p>
            <p>{formatDateTime(problem.at)}</p>
          </AlertDescription>
        </Alert>
      ))}
      {task.operation_errors.truncated && (
        <p className="text-sm text-muted-foreground">
          Only the newest GitHub errors are shown.
        </p>
      )}
    </div>
  )
}
