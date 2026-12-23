// Turns the overview response into what the screen shows. The order is the order of urgency.
import { formatNumber, formatRelative } from "@/lib/format"

import type { AttentionTask, FailingCheck, Overview } from "./types"

export const SHORT_LIST = 5
export const LONG_LIST = 50 // the most the API returns

export type KeyCount = { label: string; value: string; hint: string }
export type AttentionRow = { task: AttentionTask; detail: string }
export type AttentionSection = {
  key: string
  title: string
  description: string
  count: string
  total: number
  rows: AttentionRow[]
}

const atLeast = (n: number, more: boolean) => `${formatNumber(n)}${more ? "+" : ""}`

export function keyCounts({ tasks, attention }: Overview): KeyCount[] {
  const { blocked, checks_failing: failing, waiting_review: review } = attention
  return [
    { label: "Blocked", value: formatNumber(blocked.total), hint: "Cannot continue" },
    { label: "Checks failing", value: atLeast(failing.total, failing.truncated), hint: "Newest result failed" },
    { label: "Waiting for review", value: formatNumber(review.total), hint: "Status is review" },
    { label: "Open tasks", value: atLeast(tasks.active, tasks.truncated), hint: `${atLeast(tasks.total, tasks.truncated)} recorded in total` },
  ]
}

const describeCheck = ({ check, at, timed_out }: FailingCheck) =>
  `${check ?? "Unknown check"} ${timed_out ? "timed out" : "failed"}${at ? ` ${formatRelative(at)}` : ""}`

const updated = (task: AttentionTask) => `Last updated ${formatRelative(task.updated_at)}`

// Only the lists that hold something.
export function attentionSections({ attention }: Overview): AttentionSection[] {
  const { blocked, checks_failing: failing, waiting_review: review, stale } = attention
  const sections: AttentionSection[] = [
    {
      key: "blocked",
      title: "Blocked",
      description: "Longest without an update first",
      count: formatNumber(blocked.total),
      total: blocked.total,
      rows: blocked.items.map((task) => ({
        task,
        detail: `${task.reason ?? "No reason recorded"}${task.blocked_since ? ` (blocked ${formatRelative(task.blocked_since)})` : ""}`,
      })),
    },
    {
      key: "checks_failing",
      title: "Checks failing",
      description: failing.truncated ? "Only the most recently updated open tasks were searched" : "Most recently updated first",
      count: atLeast(failing.total, failing.truncated),
      total: failing.total,
      rows: failing.items.map((task) => ({
        task,
        detail: task.failing_checks.map(describeCheck).join(", ") || "Marked as failing, no failed run recorded",
      })),
    },
    {
      key: "waiting_review",
      title: "Waiting for review",
      description: "Longest without an update first",
      count: formatNumber(review.total),
      total: review.total,
      rows: review.items.map((task) => ({ task, detail: updated(task) })),
    },
    {
      key: "stale",
      title: "Stale",
      description: `No update for ${stale.days} days or more, backlog not included`,
      count: formatNumber(stale.total),
      total: stale.total,
      rows: stale.items.map((task) => ({ task, detail: updated(task) })),
    },
  ]
  return sections.filter((section) => section.total > 0)
}

const EVENT_LABELS: Record<string, string> = {
  created: "Created",
  status: "Status changed",
  progress: "Progress",
  linked: "Linked",
  imported: "Imported",
  cleanup: "Cleanup",
  github: "GitHub",
}

export const eventLabel = (type: string | null) => (type ? (EVENT_LABELS[type] ?? type) : "Unknown")

// A page number typed into the URL can be anything.
export function positiveInt(value: string, fallback: number) {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? n : fallback
}
