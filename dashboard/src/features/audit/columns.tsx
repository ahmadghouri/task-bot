import type { ColumnDef } from "@/components/data-table"

import { ProjectLink, TaskLink } from "@/components/links"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { formatDateTime, formatDuration, formatRelative } from "@/lib/format"

import { actionLabel, actorLabel, actorValue } from "./labels"
import type { AuditActor, AuditEntry } from "./types"

const none = <span className="text-muted-foreground">—</span>

function TimeCell({ at }: { at: string | null }) {
  if (!at) return none
  return (
    <div className="flex flex-col gap-1 whitespace-nowrap">
      <time dateTime={at}>{formatDateTime(at)}</time>
      <span className="text-xs text-muted-foreground">{formatRelative(at)}</span>
    </div>
  )
}

function ActionCell({ entry: { action, target } }: { entry: AuditEntry }) {
  const label = actionLabel(action)
  return (
    <div className="flex min-w-48 max-w-sm flex-col gap-1 whitespace-normal">
      {label && <span className="font-medium">{label}</span>}
      {target && <span className="break-all">{target.email ?? "User not found"}</span>}
      <code className="text-xs break-all text-muted-foreground">{action}</code>
    </div>
  )
}

function ResultCell({ entry: { ok, code } }: { entry: AuditEntry }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge variant={ok ? "secondary" : "destructive"}>{ok ? "Succeeded" : "Failed"}</Badge>
      {code && <code className="text-xs text-muted-foreground">{code}</code>}
    </div>
  )
}

function ActorCell({ actor, onSelect }: { actor: AuditActor; onSelect: (value: string) => void }) {
  const label = actorLabel(actor)
  const value = actorValue(actor)
  // Agents cannot be filtered one by one, so their name is plain text.
  if (!value || actor.type === "agent") return <span className={value ? undefined : "text-muted-foreground"}>{label}</span>
  return (
    <Button variant="link" className="h-auto p-0" aria-label={`Show only entries by ${label}`} onClick={() => onSelect(value)}>
      {label}
    </Button>
  )
}

function TaskCell({ task }: { task: AuditEntry["task"] }) {
  if (!task) return none
  if (task.number === null) return <span className="text-muted-foreground">Task not found</span>
  return (
    <div className="min-w-40 whitespace-normal">
      <TaskLink task={{ id: task.id, number: task.number, title: task.title ?? undefined }} />
    </div>
  )
}

function ProjectCell({ project }: { project: AuditEntry["project"] }) {
  if (!project) return none
  if (project.name === null) return <span className="text-muted-foreground">Project not found</span>
  return <ProjectLink project={{ id: project.id, name: project.name }} />
}

export const auditColumns = (onActorSelect: (value: string) => void): ColumnDef<AuditEntry>[] => [
  { id: "at", header: "Time", cell: ({ row }) => <TimeCell at={row.original.at} /> },
  { id: "action", header: "Action", cell: ({ row }) => <ActionCell entry={row.original} /> },
  { id: "result", header: "Result", cell: ({ row }) => <ResultCell entry={row.original} /> },
  { id: "actor", header: "Actor", cell: ({ row }) => <ActorCell actor={row.original.actor} onSelect={onActorSelect} /> },
  { id: "task", header: "Task", cell: ({ row }) => <TaskCell task={row.original.task} /> },
  { id: "project", header: "Project", cell: ({ row }) => <ProjectCell project={row.original.project} /> },
  { id: "duration", header: "Duration", cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{formatDuration(row.original.duration_ms)}</span> },
]
