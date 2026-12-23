import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { formatDateTime, formatTotal } from "@/lib/format"

import { Fact } from "./facts"
import { humanize } from "./model"
import type { Notifications } from "./types"

export function NotificationsCard({
  notifications,
}: {
  notifications: Notifications
}) {
  const { state, card, truncated } = notifications
  const count = (value: number) => formatTotal(value, truncated)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Discord</CardTitle>
      </CardHeader>
      <CardContent>
        {state === "none" && !card ? (
          <p className="text-sm text-muted-foreground">
            No Discord messages were recorded for this task.
          </p>
        ) : (
          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            <Fact label="Messages">
              {state === "none" ? (
                "None"
              ) : (
                <Badge variant="outline">{humanize(state)}</Badge>
              )}
            </Fact>
            <Fact label="Message counts">
              {count(notifications.sent)} sent, {count(notifications.pending)}{" "}
              pending, {count(notifications.failed)} failed
            </Fact>
            <Fact label="Last message sent">
              {formatDateTime(notifications.last_sent_at)}
            </Fact>
            <Fact label="Next attempt">
              {formatDateTime(notifications.next_attempt_at)}
            </Fact>
            {card && (
              <>
                <Fact label="Task card update">
                  <Badge variant="outline">{humanize(card.status)}</Badge>
                </Fact>
                <Fact label="Task card last updated">
                  {formatDateTime(card.last_sent_at)}
                </Fact>
              </>
            )}
          </dl>
        )}
      </CardContent>
    </Card>
  )
}
