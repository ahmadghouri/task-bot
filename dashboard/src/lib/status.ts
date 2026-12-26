// The one place that says how a recorded value is named, coloured and pictured. Unknown values keep their own name.
import {
  ArrowUpIcon,
  BanIcon,
  CheckCheckIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CircleHelpIcon,
  CircleXIcon,
  ClockIcon,
  EyeIcon,
  FlaskConicalIcon,
  GitMergeIcon,
  ListTodoIcon,
  MessageSquareWarningIcon,
  MinusIcon,
  OctagonAlertIcon,
  type LucideIcon,
} from "lucide-react"

export type Look = {
  label: string
  variant: "default" | "secondary" | "outline" | "destructive"
  icon?: LucideIcon
}
type Looks = Record<string, Look>

export const STATUS: Looks = {
  backlog: { label: "Waiting", variant: "outline", icon: CircleDashedIcon },
  planning: { label: "Planning", variant: "outline", icon: ListTodoIcon },
  in_progress: {
    label: "In progress",
    variant: "secondary",
    icon: CircleDotIcon,
  },
  testing: { label: "Testing", variant: "secondary", icon: FlaskConicalIcon },
  testing_failed: {
    label: "Tests failed",
    variant: "destructive",
    icon: CircleXIcon,
  },
  blocked: { label: "Blocked", variant: "destructive", icon: OctagonAlertIcon },
  review: { label: "Ready for review", variant: "default", icon: EyeIcon },
  merged: { label: "Merged", variant: "secondary", icon: GitMergeIcon },
  completed: { label: "Completed", variant: "secondary", icon: CheckCheckIcon },
  cancelled: { label: "Cancelled", variant: "outline", icon: BanIcon },
}

export const PRIORITY: Looks = {
  high: { label: "High", variant: "secondary", icon: ArrowUpIcon },
  medium: { label: "Medium", variant: "outline" },
  low: { label: "Low", variant: "outline" },
}

export const REVIEW: Looks = {
  none: { label: "No review", variant: "outline", icon: MinusIcon },
  approved: { label: "Approved", variant: "secondary", icon: CircleCheckIcon },
  changes_requested: {
    label: "Changes requested",
    variant: "destructive",
    icon: MessageSquareWarningIcon,
  },
}

export const CI: Looks = {
  pending: { label: "CI running", variant: "outline", icon: ClockIcon },
  passed: { label: "CI passed", variant: "secondary", icon: CircleCheckIcon },
  failed: { label: "CI failed", variant: "destructive", icon: CircleXIcon },
  none: { label: "No check ran", variant: "outline", icon: MinusIcon },
  unknown: { label: "CI unknown", variant: "outline", icon: CircleHelpIcon },
}

export const CHECK: Looks = {
  passed: { label: "Passed", variant: "secondary", icon: CircleCheckIcon },
  failed: { label: "Failed", variant: "destructive", icon: CircleXIcon },
  unknown: { label: "Unknown", variant: "outline", icon: CircleHelpIcon },
}

export const INCIDENT: Looks = {
  open: { label: "Open", variant: "destructive", icon: CircleDotIcon },
  resolved: { label: "Resolved", variant: "secondary", icon: CircleCheckIcon },
  ignored: { label: "Ignored", variant: "outline", icon: BanIcon },
}

export const KIND: Record<string, string> = {
  feat: "Feature",
  fix: "Bug fix",
  hotfix: "Hotfix",
  chore: "Chore",
  docs: "Docs",
  refactor: "Refactor",
}

// "some_new_value" -> "Some new value"
export function humanize(value: string) {
  const text = value.replaceAll("_", " ").trim()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export const lookOf = (looks: Looks, value: string): Look =>
  Object.hasOwn(looks, value)
    ? looks[value]
    : { label: humanize(value), variant: "outline", icon: CircleHelpIcon }

export const kindLabel = (kind: string | null | undefined) =>
  !kind ? "—" : Object.hasOwn(KIND, kind) ? KIND[kind] : humanize(kind)

// Choices for a SelectFilter
export const optionsOf = (looks: Looks) =>
  Object.entries(looks).map(([value, { label }]) => ({ value, label }))
