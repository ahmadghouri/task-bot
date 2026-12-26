import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { hasRole, useSession } from "@/hooks/use-session"

import { PreviewPanel } from "./preview-panel"

// Starting code on the computer is the owner's decision, so nobody else sees this.
export function PreviewCard({ taskId }: { taskId: string }) {
  const { user } = useSession()
  if (!hasRole(user, "owner")) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Preview</h2>
        </CardTitle>
        <CardDescription>
          Try the app of this task before you merge it.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <PreviewPanel taskId={taskId} />
      </CardContent>
    </Card>
  )
}
