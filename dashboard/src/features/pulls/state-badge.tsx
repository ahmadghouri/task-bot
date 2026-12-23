import { InferredBadge } from "@/components/status"
import { Badge } from "@/components/ui/badge"
import type { Issue, PullRequest } from "./types"

const LABEL = { open: "Open", closed: "Closed", merged: "Merged", unknown: "Unknown" }

export function StateBadge({ item }: { item: Issue | PullRequest }) {
  return (
    <div className="flex flex-wrap gap-1">
      <Badge variant={item.state === "open" ? "default" : item.state === "unknown" ? "outline" : "secondary"}>{LABEL[item.state]}</Badge>
      {"draft" in item && item.draft && <Badge variant="outline">Draft</Badge>}
      {item.state_from === "task_status" && <InferredBadge reason="Worked out from the task status, not seen on GitHub." />}
    </div>
  )
}
