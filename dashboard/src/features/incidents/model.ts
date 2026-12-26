// What an incident means for the reader, and what an owner can do about it.
import type { Incident } from "./types"

export type Action = "resolve" | "ignore" | "reopen"

export const CLOSED_WITHOUT_FIX = "cancelled"

// Why there is a ticket or none, in one sentence.
export function explain(incident: Incident) {
  const { state, task, held, resolved_how } = incident
  if (state === "ignored")
    return "Ignored: reports are counted, but no ticket is made."
  if (state === "resolved")
    return resolved_how === "merged"
      ? "The fix is merged. If the error comes back in a new version, a new ticket is made."
      : "Marked as resolved. The next report makes a new ticket."
  if (held)
    return "No ticket yet: the limit for new tickets was reached. It gets one when it happens again and there is room."
  if (!task) return "No ticket yet. The next report makes one."
  if (task.status === CLOSED_WITHOUT_FIX)
    return "The ticket was closed without a fix, so reports are only counted. Resolve it to get a new ticket if it happens again."
  return "An agent can fix this: the ticket is in the task list."
}

type Choice = {
  action: Action
  label: string
  title: string
  text: string
  done: string
}

const CHOICES: Record<Action, Choice> = {
  resolve: {
    action: "resolve",
    label: "Resolve",
    title: "Mark as resolved?",
    text: "Do this when the error is really fixed. The next report counts as a return and makes a new ticket. The current ticket is not changed.",
    done: "Incident resolved",
  },
  ignore: {
    action: "ignore",
    label: "Ignore",
    title: "Ignore this error?",
    text: "It is still counted, but never gets a ticket again. A ticket that exists stays open until you close it on GitHub.",
    done: "Incident ignored",
  },
  reopen: {
    action: "reopen",
    label: "Reopen",
    title: "Watch this error again?",
    text: "If its old ticket is closed, the next report makes a new one.",
    done: "Incident reopened",
  },
}

export const choicesFor = ({ state }: Incident): Choice[] =>
  ({
    open: [CHOICES.resolve, CHOICES.ignore],
    resolved: [CHOICES.reopen, CHOICES.ignore],
    ignored: [CHOICES.reopen, CHOICES.resolve],
  })[state]
