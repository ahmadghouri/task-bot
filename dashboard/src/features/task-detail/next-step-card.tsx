import { BotIcon, CircleCheckIcon, HandIcon } from "lucide-react"

import { StatusBadge } from "@/components/status"
import { Button } from "@/components/ui/button"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item"
import { nextStep } from "@/lib/next-step"

import type { TaskDetail } from "./types"

const WHO = {
  you: { title: "Your turn", icon: HandIcon },
  agent: { title: "Nothing to do for you", icon: BotIcon },
  nobody: { title: "Nothing to do for you", icon: CircleCheckIcon },
}

// The first thing on the page: what happens next, and the button for it.
export function NextStepCard({ task }: { task: TaskDetail }) {
  const url = task.pr?.url
  const { who, text } = nextStep({
    status: task.status,
    review: task.review,
    pr_url: url,
    reason: task.blocked_reason,
    ci_waiting: task.ci_checks.waiting,
  })
  const { title, icon: Icon } = WHO[who]
  return (
    <Item variant={who === "you" ? "outline" : "muted"} className="gap-4 p-4">
      <ItemMedia variant="icon" className="text-primary">
        <Icon className="size-6" aria-hidden />
      </ItemMedia>
      <ItemContent className="min-w-0 basis-48">
        <ItemTitle className="flex-wrap text-base">
          {title}
          <StatusBadge status={task.status} />
        </ItemTitle>
        <ItemDescription className="line-clamp-none wrap-break-word whitespace-pre-wrap text-foreground">
          {text}
        </ItemDescription>
      </ItemContent>
      {url && /^https?:\/\//i.test(url) && (
        <ItemActions>
          <Button variant={who === "you" ? "default" : "outline"} asChild>
            <a href={url} target="_blank" rel="noopener noreferrer">
              Open pull request
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </Button>
        </ItemActions>
      )}
    </Item>
  )
}
