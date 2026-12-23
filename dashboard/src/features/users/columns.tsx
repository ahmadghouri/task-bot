import type { ColumnDef } from "@/components/data-table"
import { PencilIcon } from "lucide-react"

import { ProjectLink } from "@/components/links"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { formatDate } from "@/lib/format"

import type { User } from "./types"
import { ROLE_LABELS } from "./user-changes"

const SHOWN_PROJECTS = 3

function AllowedProjects({ user }: { user: User }) {
  if (user.role === "owner") return "All projects"
  if (user.projects.length === 0)
    return <span className="text-muted-foreground">None</span>
  const more = user.projects.length - SHOWN_PROJECTS
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1">
      {user.projects.slice(0, SHOWN_PROJECTS).map((project) => (
        <ProjectLink
          key={project.id}
          project={{ id: project.id, name: project.name ?? "Unknown project" }}
        />
      ))}
      {more > 0 && <span className="text-muted-foreground">+{more} more</span>}
    </div>
  )
}

export const userColumns = (
  ownId: string,
  onEdit: (user: User) => void
): ColumnDef<User>[] => [
  {
    accessorKey: "email",
    header: "Email",
    cell: ({ row: { original: user } }) => (
      <div className="flex items-center gap-2">
        <span>{user.email}</span>
        {user.id === ownId && <Badge variant="outline">You</Badge>}
      </div>
    ),
  },
  {
    accessorKey: "role",
    header: "Role",
    cell: ({ row: { original: user } }) => ROLE_LABELS[user.role] ?? user.role,
  },
  {
    id: "projects",
    header: "Allowed projects",
    cell: ({ row }) => <AllowedProjects user={row.original} />,
  },
  {
    accessorKey: "disabled",
    header: "Account",
    cell: ({ row: { original: user } }) => (
      <Badge variant={user.disabled ? "destructive" : "secondary"}>
        {user.disabled ? "Disabled" : "Enabled"}
      </Badge>
    ),
  },
  {
    accessorKey: "created_at",
    header: "Created",
    cell: ({ row }) => formatDate(row.original.created_at),
  },
  {
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    cell: ({ row: { original: user } }) => (
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Edit ${user.email}`}
        onClick={() => onEdit(user)}
      >
        <PencilIcon />
      </Button>
    ),
  },
]
