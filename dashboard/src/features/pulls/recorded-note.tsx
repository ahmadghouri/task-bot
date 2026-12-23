import { InfoIcon } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { formatDateTime } from "@/lib/format"

export function RecordedNote({ at }: { at: string | null }) {
  return (
    <Alert>
      <InfoIcon />
      <AlertTitle>Recorded data, not live from GitHub</AlertTitle>
      <AlertDescription>
        <p>
          {at ? `Task Bot last recorded a change in the selected projects on ${formatDateTime(at)}.` : "Task Bot has not recorded any changes yet."} GitHub may have changed since then.
          States marked “Inferred” are worked out from the task status.
        </p>
      </AlertDescription>
    </Alert>
  )
}
