// Readable names for the actions and actors in the audit log.
import type { AuditActor } from "./types"

type Option = { value: string; label: string }

const ACTIONS: Record<string, string> = {
  start_task: "Start task",
  create_subtask: "Create subtask",
  claim_task: "Claim task",
  release_task: "Release task",
  update_task: "Update task",
  report_blocker: "Report blocker",
  resume_task: "Resume task",
  finish_task: "Finish task",
  cleanup_task: "Clean up task",
  task_status: "View task status",
  find_existing_task: "Find existing task",
  get_task_context: "Read task context",
  get_project_context: "Read project context",
  save_task_memory: "Save task memory",
  record_lesson: "Record lesson",
  run_task_checks: "Run checks",
  report_tests: "Report test results",
  setup_project: "Set up project",
  get_daily_report: "Daily report",
  get_weekly_report: "Weekly report",
  request_run: "Request agent run",
  run_approve: "Approve agent run",
  run_start: "Start agent run",
  run_status: "View agent run status",
  stop_run: "Request agent run stop",
  run_stop: "Stop agent run",
  run_finish: "Finish agent run",
  "dashboard:login": "Dashboard sign-in",
  "dashboard:logout": "Dashboard sign-out",
}

// The API matches the start of an action, so one option can cover a group.
const GROUPS: Option[] = [
  { value: "discord:/", label: "Discord commands" },
  { value: "dashboard:user.", label: "User account changes" },
  { value: "dashboard:incident.", label: "Incident changes" },
  { value: "dashboard:lesson.", label: "Lesson changes" },
  { value: "dashboard:GET", label: "Refused dashboard views" },
  { value: "dashboard:PATCH", label: "Refused dashboard changes" },
]

const ACTION_OPTIONS: Option[] = [
  ...GROUPS,
  ...Object.entries(ACTIONS)
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label)),
]

export const RESULT_OPTIONS: Option[] = [
  { value: "true", label: "Succeeded" },
  { value: "false", label: "Failed" },
]

function userChange(action: string) {
  const [, field, value] = action.match(/^dashboard:user\.([a-z]+)(?:=([^:]*))?:/) ?? []
  switch (field) {
    case "create":
      return "User created"
    case "password":
      return "User password changed"
    case "role":
      return `User role changed to ${value}`
    case "disabled":
      return value === "true" ? "User disabled" : "User enabled"
    case "projects":
      return `User access set to ${value} ${value === "1" ? "project" : "projects"}`
    default:
      return null
  }
}

const LESSON_CHANGES: Record<string, string> = { edit: "edited", archive: "archived", restore: "restored" }

function lessonChange(action: string) {
  const [, change, name] = action.match(/^dashboard:lesson\.([a-z]+)=(L\d+)$/) ?? []
  return Object.hasOwn(LESSON_CHANGES, change ?? "") ? `Lesson ${name} ${LESSON_CHANGES[change]}` : null
}

// null: there is no name for this action, so it is shown as it was recorded.
export function actionLabel(action: string): string | null {
  if (Object.hasOwn(ACTIONS, action)) return ACTIONS[action]
  if (action.startsWith("discord:/")) return `Discord command ${action.slice("discord:".length)}`
  if (action.startsWith("dashboard:GET ")) return "Dashboard view refused"
  if (action.startsWith("dashboard:PATCH ")) return "Dashboard change refused"
  return userChange(action) ?? lessonChange(action)
}

const SYSTEM_ACTORS: Record<string, string> = {
  cli: "Command line",
  "owner:terminal": "Owner (terminal)",
  runner: "Agent runner",
  recovery: "Run recovery",
}

const NOT_SIGNED_IN = "dashboard:anonymous"

// The value that the API's actor filter takes. An agent has no id of its own: "agent" means all of them.
export function actorValue({ type, id }: AuditActor): string | null {
  if (type === "unknown") return null
  return id ? `${type}:${id}` : type
}

function valueLabel(value: string) {
  if (value === NOT_SIGNED_IN) return "Not signed in"
  if (value.startsWith("discord:")) return `Discord user ${value.slice("discord:".length)}`
  if (value.startsWith("dashboard:")) return `Dashboard user ${value.slice("dashboard:".length)}`
  return Object.hasOwn(SYSTEM_ACTORS, value) ? SYSTEM_ACTORS[value] : value
}

export function actorLabel(actor: AuditActor) {
  if (actor.name) return actor.name
  if (actor.type === "agent") return "Unnamed agent"
  const value = actorValue(actor)
  return value ? valueLabel(value) : "Not recorded"
}

// A value from a link or a table row stays selectable even when it is not in the list.
const withSelected = (options: Option[], selected: string, label: (value: string) => string) =>
  !selected || options.some(({ value }) => value === selected) ? options : [...options, { value: selected, label: label(selected) }]

export const actionOptions = (selected: string) => withSelected(ACTION_OPTIONS, selected, (action) => actionLabel(action) ?? action)

export function actorOptions(users: { id: string; email: string }[], selected: string) {
  const options = [
    { value: "agent", label: "All agents" },
    ...users.map(({ id, email }) => ({ value: `dashboard:${id}`, label: email })),
    { value: NOT_SIGNED_IN, label: valueLabel(NOT_SIGNED_IN) },
    ...Object.entries(SYSTEM_ACTORS).map(([value, label]) => ({ value, label })),
  ]
  return withSelected(options, selected, valueLabel)
}
