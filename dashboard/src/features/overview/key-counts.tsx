import {
  BotIcon,
  CircleCheckBigIcon,
  HandIcon,
  type LucideIcon,
} from "lucide-react"
import { Link } from "react-router"

import {
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item"
import { useProjectHref } from "@/hooks/use-project"
import { formatTotal } from "@/lib/format"

function Count({
  icon: Icon,
  value,
  label,
  to,
}: {
  icon: LucideIcon
  value: string
  label: string
  to: string
}) {
  return (
    <Item variant="outline" className="gap-4 p-3 sm:p-4" asChild>
      <Link to={to}>
        <ItemMedia variant="icon" className="text-primary max-sm:hidden">
          <Icon className="size-6" aria-hidden />
        </ItemMedia>
        <ItemContent>
          <ItemTitle className="text-2xl font-semibold tabular-nums">
            {value}
          </ItemTitle>
          <ItemDescription>{label}</ItemDescription>
        </ItemContent>
      </Link>
    </Item>
  )
}

export function KeyCounts({
  counts: { needsYou, working, done },
  truncated,
}: {
  counts: { needsYou: number; working: number; done: number }
  truncated: boolean
}) {
  const href = useProjectHref()
  const show = (n: number) => formatTotal(n, truncated)
  return (
    <section aria-label="Tasks at a glance" className="grid grid-cols-3 gap-3">
      <Count
        icon={HandIcon}
        value={show(needsYou)}
        label="Need you"
        to={href("/tasks?status=needs_you")}
      />
      <Count
        icon={BotIcon}
        value={show(working)}
        label="Agents working"
        to={href("/tasks?status=working")}
      />
      <Count
        icon={CircleCheckBigIcon}
        value={show(done)}
        label="Done"
        to={href("/tasks?status=done")}
      />
    </section>
  )
}
