// Turns the API's values into what the screen shows.
import { formatNumber } from "@/lib/format"

import type {
  DeliveryError,
  LinkedTasks,
  MemoryEntry,
  OperationError,
  RunOrigin,
  TaskDetail,
  TestRun,
} from "./types"

export const taskPath = (id: string) => `/api/tasks/${encodeURIComponent(id)}`

// "issue_create" -> "Issue create"
export function humanize(value: string | null) {
  if (!value) return "—"
  const words = value.replaceAll("_", " ").toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export interface Problem {
  key: string
  severe: boolean
  title: string
  text: string
  at: string | null
}

const OPERATIONS: Record<string, string> = {
  issue_create: "Creating the GitHub issue",
  pr_create: "Creating the pull request",
}

const attemptsText = (attempts: number | null) =>
  attempts ? ` Attempts: ${formatNumber(attempts)}.` : ""

function operationProblem(op: OperationError): Problem {
  const name = OPERATIONS[op.type ?? ""] ?? humanize(op.type)
  const failed = op.status === "failed"
  const fallback = failed
    ? "No error text was recorded."
    : "It was started, but no result is recorded yet."
  return {
    key: op.id,
    severe: failed,
    title: failed ? `${name} failed` : `${name} is not confirmed`,
    text: (op.error ?? fallback) + attemptsText(op.attempts),
    at: op.at,
  }
}

function deliveryProblem(
  key: string,
  subject: string,
  error: DeliveryError
): Problem {
  const waiting = error.status === "pending"
  return {
    key,
    severe: !waiting,
    title: waiting
      ? `${subject} is delayed and will be retried`
      : `${subject} was not delivered`,
    text:
      (error.error ?? "No error text was recorded.") +
      attemptsText(error.attempts),
    at: error.at,
  }
}

export function problemsOf(task: TaskDetail): Problem[] {
  const { last_error, card } = task.notifications
  return [
    ...task.operation_errors.items.map(operationProblem),
    ...(last_error
      ? [deliveryProblem("message", "A Discord message", last_error)]
      : []),
    ...(card?.last_error
      ? [deliveryProblem("card", "The Discord card update", card.last_error)]
      : []),
  ]
}

const isFinished = (status: string | null) =>
  status === "merged" || status === "completed"

// "2 of 5 finished". A cut list has no known total, so it gets no progress.
export function progressOf({ items, truncated }: LinkedTasks) {
  if (truncated) return `First ${formatNumber(items.length)} shown`
  const done = items.filter((task) => isFinished(task.status)).length
  return `${formatNumber(done)} of ${formatNumber(items.length)} finished`
}

export function checklistSummary(task: TaskDetail) {
  const { checklist, checklist_done, checklist_truncated } = task
  if (!checklist.length) return null
  const shown = formatNumber(checklist.length)
  if (!checklist_done) {
    const cut = checklist_truncated
      ? ` Only the first ${shown} items are shown.`
      : ""
    return `Progress was not recorded for this task.${cut}`
  }
  const done = formatNumber(checklist_done.filter(Boolean).length)
  return `${done} of ${checklist_truncated ? "the first " : ""}${shown} items done`
}

export const ORIGINS: Record<RunOrigin, { label: string; reason?: string }> = {
  project_check: { label: "Project check" },
  agent_command: {
    label: "Agent command",
    reason:
      "Task Bot ran it, but an agent chose the command. It is not one of the project's own checks.",
  },
  reported: {
    label: "Reported by agent",
    reason: "An agent reported this result. Task Bot did not run it.",
  },
}

export function checkResult(passed: boolean | null) {
  if (passed === null) return "unknown"
  return passed ? "passed" : "failed"
}

export const claimText = (passed: boolean | null) =>
  passed === null
    ? "Reported without a result"
    : `Reported as ${passed ? "passed" : "failed"}`

// Why a run failed, and whether the failure was allowed.
export function runNotes(run: TestRun) {
  return [
    run.timed_out ? "Timed out" : null,
    run.exit_code ? `Exit code ${run.exit_code}` : null,
    run.exception ? `Failure allowed: ${run.exception}` : null,
  ].filter((note) => note !== null)
}

export function testCounts(run: TestRun) {
  if (run.tests_passed === null && run.tests_failed === null) return "—"
  const count = (value: number | null) =>
    value === null ? "?" : formatNumber(value)
  return `${count(run.tests_passed)} passed, ${count(run.tests_failed)} failed`
}

export const MEMORY_KINDS = [
  { value: "requirement", label: "Requirement" },
  { value: "decision", label: "Decision" },
  { value: "architecture", label: "Architecture" },
  { value: "plan", label: "Plan" },
  { value: "bug", label: "Bug" },
  { value: "root_cause", label: "Root cause" },
  { value: "fix", label: "Fix" },
  { value: "pending", label: "Pending work" },
  { value: "blocker", label: "Blocker" },
  { value: "next_step", label: "Next step" },
]

export const memoryKind = (kind: string | null) =>
  MEMORY_KINDS.find((k) => k.value === kind)?.label ?? humanize(kind)

export const memoryState = (entry: MemoryEntry) =>
  humanize(entry.state) + (entry.closed_by ? ` by M${entry.closed_by}` : "")

export const isClosed = (entry: MemoryEntry) =>
  entry.state === "superseded" || entry.state === "resolved"

const CI_NOTES: Record<string, string> = {
  passed: "All checks of the newest commit passed.",
  failed: "These checks failed. An agent can read why with the tool ci_status.",
  pending: "The checks of the newest commit have not finished.",
  unknown: "GitHub did not say how the checks went. This is not a pass.",
}

export const ciNote = ({ ci }: Pick<TaskDetail, "ci">) =>
  CI_NOTES[ci?.state ?? ""] ??
  "No check has run for this commit. This is not a pass."
