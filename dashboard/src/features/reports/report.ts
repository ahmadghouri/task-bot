import { formatNumber } from "@/lib/format"
import type { ProjectReport, ReportPeriod } from "./types"

export type TaskListKey =
  | "completed"
  | "merged"
  | "prs_opened"
  | "in_progress"
  | "pending"
  | "blocked"
  | "cancelled"

export interface TaskList {
  key: TaskListKey
  title: string
  none: string
  elapsed?: string // what elapsed_ms measures in this list
}

export const TASK_LISTS: TaskList[] = [
  {
    key: "completed",
    title: "Completed",
    none: "No tasks were completed in this period.",
  },
  {
    key: "merged",
    title: "Merged",
    none: "No changes were merged in this period.",
    elapsed: "from start to review or merge",
  },
  {
    key: "prs_opened",
    title: "PRs opened",
    none: "No pull requests were opened in this period.",
  },
  {
    key: "in_progress",
    title: "In progress",
    none: "No tasks were in progress.",
    elapsed: "since start",
  },
  {
    key: "pending",
    title: "Pending",
    none: "No tasks were waiting to start.",
  },
  { key: "blocked", title: "Blocked", none: "No tasks were blocked." },
  {
    key: "cancelled",
    title: "Cancelled",
    none: "No tasks were cancelled in this period.",
  },
]

export const hasActivity = ({ activity }: ProjectReport) =>
  activity.status_changes > 0 ||
  activity.progress_updates > 0 ||
  activity.agents.length > 0

export const isQuiet = (project: ProjectReport) =>
  TASK_LISTS.every(({ key }) => project[key].length === 0) &&
  project.tests.runs === 0 &&
  !hasActivity(project)

export const totals = (projects: ProjectReport[]) =>
  TASK_LISTS.map(({ key, title }) => ({
    key,
    title,
    count: projects.reduce((sum, project) => sum + project[key].length, 0),
  }))

// A truncated report holds only part of the tasks, so every task count is a minimum.
export const formatCount = (count: number, truncated: boolean) =>
  formatNumber(count) + (truncated ? "+" : "")

// The period is made of calendar days in the server's zone. UTC on both sides keeps the browser from shifting them.
const DAY = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  weekday: "short",
  day: "numeric",
  month: "long",
  year: "numeric",
})
const day = (date: string) => DAY.format(new Date(`${date}T00:00:00Z`))

export const periodLabel = ({ kind, from, to }: ReportPeriod) =>
  kind === "weekly" ? `${day(from)} to ${day(to)}` : day(from)

export function pullRequestLabel(url: string) {
  const number = /\/pull\/(\d+)/.exec(url)?.[1]
  return number ? `PR #${number}` : "Pull request"
}
