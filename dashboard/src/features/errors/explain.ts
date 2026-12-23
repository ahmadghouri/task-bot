// Says in plain words what a failure means and what Task Bot does next.
import { formatDateTime } from "@/lib/format"
import type { Explanation, FailedOperation, FailedWebhookEvent, NotificationProblem } from "./types"

const CLOSED = ["merged", "completed", "cancelled"]

const OPERATIONS: Record<string, { label: string; thing: string; again: string }> = {
  issue_create: { label: "Create issue", thing: "issue", again: "starts this task again" },
  pr_create: { label: "Create pull request", thing: "pull request", again: "finishes this task again" },
}

const operation = (type: string) => OPERATIONS[type] ?? { label: type, thing: "item", again: "runs this step again" }

export const operationLabel = (type: string) => operation(type).label

export function explainOperation(row: FailedOperation): Explanation {
  const { thing, again } = operation(row.type)
  const meaning =
    row.state === "failed"
      ? `The ${thing} could not be created on GitHub.`
      : `The agent stopped halfway. The ${thing} may or may not exist on GitHub.`
  if (row.retrying) return { meaning, next: "An agent is trying again right now." }
  if (row.task?.status && CLOSED.includes(row.task.status)) return { meaning, next: "The task is closed, so no retry is expected." }
  return { meaning, next: `Not retried automatically. When an agent ${again}, Task Bot first looks for an existing ${thing}, then creates one if needed.` }
}

export const notificationLabel = (kind: string) => (kind === "card" ? "Task card update" : "Message")

function discordMeaning(row: NotificationProblem) {
  if (row.state === "failed") return "Discord refused it, for example because the content was not accepted or the ticket was deleted."
  if (!row.error) return row.attempts ? "It has not been delivered yet." : "It is in the queue and has not been tried yet."
  const status = row.error.match(/^Discord error (\d+)/)?.[1]
  if (!status) return "The last try did not reach Discord."
  if (["401", "403", "404"].includes(status)) return "Discord did not accept the webhook. It may have been deleted or changed."
  return `Discord answered with error ${status}.`
}

export function explainNotification(row: NotificationProblem, now = Date.now()): Explanation {
  const meaning = discordMeaning(row)
  if (row.state === "failed")
    return { meaning, next: row.kind === "card" ? "This update will not be sent again. The next change to the task queues a new one." : "It will not be sent again." }
  const due = !row.next_retry_at || Date.parse(row.next_retry_at) <= now
  const when = due ? "as soon as Task Bot is running" : `at ${formatDateTime(row.next_retry_at)}`
  if (row.behind_earlier) return { meaning, next: `Waits for an earlier message of this task, which is due ${when}.` }
  return { meaning, next: row.attempts ? `Retried ${when}.` : `Sent ${when}.` }
}

export function explainWebhook(row: FailedWebhookEvent): Explanation {
  const tries = row.attempts ? ` after ${row.attempts} ${row.attempts === 1 ? "try" : "tries"}` : ""
  return {
    meaning: `GitHub reported a change, but Task Bot could not process it${tries}.`,
    next: "It will not be tried again. The task may show an old state until the next GitHub event for it.",
  }
}
