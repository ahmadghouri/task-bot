import {
  BotIcon,
  FlaskConicalIcon,
  GitMergeIcon,
  MessageSquareIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

const STEPS = [
  {
    icon: MessageSquareIcon,
    title: "1. You ask",
    text: "Press New task here, or tell your agent directly.",
  },
  {
    icon: BotIcon,
    title: "2. The agent works",
    text: "It gets a GitHub issue, its own branch and a Discord ticket.",
  },
  {
    icon: FlaskConicalIcon,
    title: "3. Checks run",
    text: "Tests must pass before the work is ready for you.",
  },
  {
    icon: GitMergeIcon,
    title: "4. You merge",
    text: "Check the pull request on GitHub and press Merge.",
  },
]

export function HowItWorks({ onClose }: { onClose: () => void }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>How it works</h2>
        </CardTitle>
        <CardAction>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Got it
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <ol className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {STEPS.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex gap-3">
              <Icon
                className="mt-0.5 size-5 shrink-0 text-primary"
                aria-hidden
              />
              <div className="text-sm">
                <p className="font-medium">{title}</p>
                <p className="text-muted-foreground">{text}</p>
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  )
}
