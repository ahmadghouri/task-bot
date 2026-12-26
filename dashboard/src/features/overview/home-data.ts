// Turns the overview response into the two lists of the home page.
import { nextStep } from "@/lib/next-step"

import type { AttentionTask, Overview } from "./types"

export const LIMIT = 50 // the most the API returns
export const SHOWN = 6

export type TurnRow = { task: AttentionTask; text: string }

// Reviews first: they need only a click. A task is listed once.
export function yourTurn({ attention }: Overview): TurnRow[] {
  const { waiting_review, blocked, checks_failing } = attention
  return [
    ...waiting_review.items.map((task) => ({ task, reason: null })),
    ...checks_failing.items
      .filter((task) => task.status === "testing_failed")
      .map((task) => ({ task, reason: null })),
    ...blocked.items.map((task) => ({ task, reason: task.reason })),
  ].map(({ task, reason }) => ({
    task,
    text: nextStep({ ...task, reason }).text,
  }))
}

const sum = (statuses: Record<string, number>, names: string[]) =>
  names.reduce((n, name) => n + (statuses[name] ?? 0), 0)

// The same groups as the tabs of the task page (GROUPS in src/dashboard/data/tasks.js).
export const homeCounts = ({ tasks: { statuses } }: Overview) => ({
  needsYou: sum(statuses, ["review", "blocked", "testing_failed"]),
  working: sum(statuses, ["planning", "in_progress", "testing"]),
  done: sum(statuses, ["merged", "completed"]),
})

const EVENT_LABELS: Record<string, string> = {
  created: "Created",
  status: "Status changed",
  progress: "Progress",
  linked: "Issue and branch linked",
  imported: "Imported",
  cleanup: "Cleaned up",
  handover: "Handed to another agent",
  takeover: "Taken over",
  preview: "Preview",
  github: "GitHub",
}

export const eventLabel = (type: string | null) =>
  type ? (EVENT_LABELS[type] ?? type) : "Unknown"
