import { MessageSquareQuote, ShieldCheck } from "lucide-react"

import { CheckBadge, UnverifiedBadge } from "@/components/status"
import { Badge } from "@/components/ui/badge"

import { ORIGIN_TEXT } from "./labels"
import type { Origin, TestRun } from "./types"

export function OriginBadge({ origin }: { origin: Origin }) {
  if (origin === "project_check")
    return (
      <Badge>
        <ShieldCheck aria-hidden />
        Verified
      </Badge>
    )
  if (origin === "agent_command")
    return <UnverifiedBadge reason={ORIGIN_TEXT.agent_command.text} />
  return (
    <Badge variant="outline">
      <MessageSquareQuote aria-hidden />
      Claimed
    </Badge>
  )
}

// A claimed result never gets the badge of a result that Task Bot saw.
export function ResultBadge({ run }: { run: Pick<TestRun, "origin" | "result"> }) {
  if (run.origin === "reported")
    return <Badge variant="outline">Claimed {run.result}</Badge>
  return <CheckBadge result={run.result} />
}
