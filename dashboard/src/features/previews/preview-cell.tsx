import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"

import { linkFor } from "./model"
import { PreviewBadge } from "./preview-badge"
import { PreviewPanel } from "./preview-panel"
import { useLivePreviews } from "./use-live-previews"

// State, link and controls in one row of the pull request list.
export function PreviewCell({
  task,
}: {
  task: { id: string; number: number }
}) {
  const { byTask, reload } = useLivePreviews()
  const preview = byTask.get(task.id)
  const link = preview && linkFor(preview)
  return (
    <div className="flex flex-wrap items-center gap-2">
      {preview && <PreviewBadge preview={preview} />}
      {link && (
        <Button size="sm" asChild>
          <a href={link} target="_blank" rel="noopener noreferrer">
            Open
            <span className="sr-only">
              preview of TB-{task.number} (opens in a new tab)
            </span>
          </a>
        </Button>
      )}
      <Dialog onOpenChange={(open) => !open && reload()}>
        <DialogTrigger asChild>
          <Button size="sm" variant="outline">
            {preview ? "Manage" : "Preview"}
            <span className="sr-only"> TB-{task.number}</span>
          </Button>
        </DialogTrigger>
        <DialogContent className="max-h-[90svh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Preview of TB-{task.number}</DialogTitle>
            <DialogDescription>
              Try the app of this pull request before you merge it.
            </DialogDescription>
          </DialogHeader>
          <PreviewPanel taskId={task.id} />
        </DialogContent>
      </Dialog>
    </div>
  )
}
