import { CircleCheckIcon, CircleIcon, MinusIcon } from "lucide-react"

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

import { Progress } from "@/components/ui/progress"

import { checklistSummary } from "./model"
import type { TaskDetail } from "./types"

export function DescriptionCard({ task }: { task: TaskDetail }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>What was asked</CardTitle>
        {task.description_truncated && (
          <CardDescription>
            Only the beginning of a long description is shown.
          </CardDescription>
        )}
      </CardHeader>
      <CardContent>
        {task.description ? (
          <p
            className="max-h-96 overflow-y-auto text-sm break-words whitespace-pre-wrap"
            tabIndex={0}
            role="region"
            aria-label="Task description"
          >
            {task.description}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            No description was recorded.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

export function ChecklistCard({ task }: { task: TaskDetail }) {
  const summary = checklistSummary(task)
  const done = task.checklist_done?.filter(Boolean).length
  return (
    <Card>
      <CardHeader>
        <CardTitle>Checklist</CardTitle>
        {summary && <CardDescription>{summary}</CardDescription>}
        {done !== undefined && task.checklist.length > 0 && (
          <Progress
            value={(done / task.checklist.length) * 100}
            aria-label="Checklist progress"
          />
        )}
      </CardHeader>
      <CardContent>
        {task.checklist.length ? (
          <ul className="flex flex-col gap-2 text-sm">
            {task.checklist.map((item, i) => (
              <li key={i} className="flex items-start gap-2">
                <Tick done={task.checklist_done?.[i]} />
                <span className="min-w-0 break-words">{item}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            This task has no checklist.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

// Without recorded progress an item gets a neutral dash, not an open circle.
function Tick({ done }: { done?: boolean }) {
  const Icon =
    done === undefined ? MinusIcon : done ? CircleCheckIcon : CircleIcon
  return (
    <>
      <Icon
        aria-hidden
        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
      />
      {done !== undefined && (
        <span className="sr-only">{done ? "Done:" : "Not done:"}</span>
      )}
    </>
  )
}
