import { useState } from "react"
import { toast } from "sonner"

import { AsyncView } from "@/components/page"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useApi } from "@/hooks/use-api"
import { api, ApiError } from "@/lib/api"

const ERRORS: Record<string, string> = {
  MENTION_INVALID:
    "This is not a Discord user ID. It is a number with 17 to 20 digits, not your name.",
  SETTING_LOCKED:
    "This value is set as an environment variable on the computer, so it cannot be changed here.",
}

interface Mention {
  user: string | null
}

export function MentionCard() {
  const mention = useApi<Mention>("/api/discord-mention")
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Call me in Discord</h2>
        </CardTitle>
        <CardDescription>
          You are mentioned when a pull request is ready, tests fail, work is
          blocked, or a task was forgotten. All other messages arrive without a
          sound.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <AsyncView state={mention}>
          {(data) => (
            <MentionForm
              key={data.user ?? ""}
              saved={data.user}
              onSaved={mention.reload}
            />
          )}
        </AsyncView>
      </CardContent>
    </Card>
  )
}

function MentionForm({
  saved,
  onSaved,
}: {
  saved: string | null
  onSaved: () => void
}) {
  const [user, setUser] = useState(saved ?? "")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(value: string | null) {
    setError(null)
    setSaving(true)
    try {
      await api.patch<Mention>("/api/discord-mention", { user: value })
      toast.success(value ? "Discord will mention you" : "Mentions are off")
      onSaved()
    } catch (e) {
      setError(
        (e instanceof ApiError && (ERRORS[e.code] ?? e.message)) ||
          "The ID could not be saved. Try again."
      )
    }
    setSaving(false)
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void save(user.trim())
      }}
    >
      <Field data-invalid={Boolean(error)}>
        <FieldLabel htmlFor="mention-user">Your Discord user ID</FieldLabel>
        <div className="flex flex-wrap gap-2">
          <Input
            id="mention-user"
            className="max-w-xs"
            inputMode="numeric"
            autoComplete="off"
            placeholder="123456789012345678"
            value={user}
            aria-invalid={Boolean(error)}
            onChange={(event) => setUser(event.target.value)}
          />
          <Button
            type="submit"
            disabled={saving || !user.trim() || user.trim() === saved}
          >
            {saving ? "Saving…" : "Save"}
          </Button>
          {saved && (
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => void save(null)}
            >
              Turn off
            </Button>
          )}
        </div>
        {error && <FieldError>{error}</FieldError>}
        <FieldDescription>
          In Discord: User Settings, Advanced, turn on Developer Mode. Then
          right-click your own name and choose Copy User ID.
        </FieldDescription>
      </Field>
    </form>
  )
}
