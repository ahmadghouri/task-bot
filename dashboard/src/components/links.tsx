import * as React from "react"
import { ExternalLinkIcon } from "lucide-react"
import { Link } from "react-router"

import { Button } from "@/components/ui/button"
import { useProjectHref } from "@/hooks/use-project"

type LinkedTask = { id: string; number: number | null; title?: string | null }

export function TaskLink({ task }: { task: LinkedTask }) {
  const href = useProjectHref()
  return (
    <Link
      to={href(`/tasks/${task.id}`)}
      className="font-medium wrap-break-word underline-offset-4 hover:underline"
    >
      TB-{task.number ?? "?"}
      {task.title && ` ${task.title}`}
    </Link>
  )
}

export function ProjectLink({
  project,
}: {
  project: { id: string; name: string | null }
}) {
  const href = useProjectHref()
  return (
    <Link
      to={href(`/projects/${project.id}`)}
      className="wrap-break-word underline-offset-4 hover:underline"
    >
      {project.name ?? "Unnamed project"}
    </Link>
  )
}

// Opens another site. Anything but a plain web address is shown as text.
export function ExternalLink({
  href,
  children,
}: {
  href: string | null | undefined
  children: React.ReactNode
}) {
  if (!href || !/^https?:\/\//i.test(href)) return <span>{children}</span>
  return (
    <Button variant="link" className="h-auto p-0" asChild>
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
        <ExternalLinkIcon data-icon="inline-end" />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    </Button>
  )
}
