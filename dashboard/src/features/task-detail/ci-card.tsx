import { ExternalLink } from "@/components/links"
import { CiBadge } from "@/components/status"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

import { ciNote } from "./model"
import type { TaskDetail } from "./types"

// The checks GitHub ran for the pull request. Only shown once there is one.
export function CiCard({ task }: { task: TaskDetail }) {
  if (!task.pr) return null
  const { required, failed, missing } = task.ci_checks
  return (
    <Card>
      <CardHeader>
        <CardTitle>Checks on GitHub (CI)</CardTitle>
        <CardDescription>{ciNote(task)}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <CiBadge state={task.ci?.state ?? "none"} />
          {required && (
            <Badge variant="outline">Must pass before merging</Badge>
          )}
          {task.ci?.sha && (
            <span className="text-muted-foreground">
              Commit <code>{task.ci.sha.slice(0, 7)}</code>
            </span>
          )}
        </div>
        {failed.length > 0 && (
          <ul className="flex flex-col gap-2" aria-label="Failed checks">
            {failed.map((check, i) => (
              <li key={i} className="min-w-0 wrap-break-word">
                <ExternalLink href={check.url}>{check.name}</ExternalLink>
              </li>
            ))}
          </ul>
        )}
        {missing.length > 0 && (
          <p className="wrap-break-word">
            Required but not passed yet: {missing.join(", ")}
          </p>
        )}
      </CardContent>
    </Card>
  )
}
