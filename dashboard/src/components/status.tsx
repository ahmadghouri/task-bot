import * as React from "react"
import { CircleHelpIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { EMPTY } from "@/lib/format"
import {
  CHECK,
  CI,
  INCIDENT,
  lookOf,
  PRIORITY,
  REVIEW,
  STATUS,
  type Look,
} from "@/lib/status"

type Value = string | null | undefined

function LookBadge({
  looks,
  value,
}: {
  looks: Record<string, Look>
  value: Value
}) {
  if (!value) return <span className="text-muted-foreground">{EMPTY}</span>
  const { label, variant, icon: Icon } = lookOf(looks, value)
  return (
    <Badge variant={variant}>
      {Icon && <Icon data-icon="inline-start" />}
      {label}
    </Badge>
  )
}

export const statusLabel = (status: Value) =>
  status ? lookOf(STATUS, status).label : EMPTY

export const StatusBadge = ({ status }: { status: Value }) => (
  <LookBadge looks={STATUS} value={status} />
)
export const PriorityBadge = ({ priority }: { priority: Value }) => (
  <LookBadge looks={PRIORITY} value={priority} />
)
export const ReviewBadge = ({ review }: { review: Value }) => (
  <LookBadge looks={REVIEW} value={review} />
)
export const CiBadge = ({ state }: { state: Value }) => (
  <LookBadge looks={CI} value={state} />
)
export const CheckBadge = ({ result }: { result: Value }) => (
  <LookBadge looks={CHECK} value={result || "unknown"} />
)
export const IncidentBadge = ({ state }: { state: Value }) => (
  <LookBadge looks={INCIDENT} value={state} />
)

// The reason is a tooltip that also opens with the keyboard.
function ReasonBadge({
  reason,
  children,
}: {
  reason?: React.ReactNode
  children: string
}) {
  const badge = (
    <Badge variant="outline" tabIndex={reason ? 0 : undefined}>
      <CircleHelpIcon data-icon="inline-start" />
      {children}
    </Badge>
  )
  if (!reason) return badge
  return (
    <Tooltip>
      <TooltipTrigger asChild>{badge}</TooltipTrigger>
      <TooltipContent>{reason}</TooltipContent>
    </Tooltip>
  )
}

export const UnverifiedBadge = ({ reason }: { reason?: React.ReactNode }) => (
  <ReasonBadge reason={reason}>Unverified</ReasonBadge>
)
export const InferredBadge = ({ reason }: { reason?: React.ReactNode }) => (
  <ReasonBadge reason={reason}>Inferred</ReasonBadge>
)
