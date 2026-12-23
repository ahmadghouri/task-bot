import { useState } from "react"
import { CircleAlertIcon } from "lucide-react"
import { toast } from "sonner"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { api, ApiError } from "@/lib/api"

export interface ChannelTarget {
  id: string
  name: string
  isSet: boolean
}

const ERRORS: Record<string, string> = {
  WEBHOOK_INVALID:
    "This is not a Discord webhook URL. It starts with https://discord.com/api/webhooks/.",
  WEBHOOK_REJECTED:
    "Discord does not know this webhook. Copy the URL from Discord again.",
  DISCORD_UNREACHABLE: "Discord did not answer. Try again in a moment.",
  SETTING_LOCKED:
    "This value is set as an environment variable on the computer, so it cannot be changed here.",
}

export function ChannelDialog({
  target,
  onClose,
  onSaved,
}: {
  target: ChannelTarget
  onClose: () => void
  onSaved: () => void
}) {
  const [url, setUrl] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(value: string | null) {
    setError(null)
    setSaving(true)
    try {
      const { webhook } = await api.patch<{ webhook: string | null }>(
        `/api/discord-channels/${target.id}`,
        { url: value }
      )
      toast.success(
        value === null
          ? `Webhook removed from ${target.name}`
          : `${target.name} now uses the webhook "${webhook}"`
      )
    } catch (e) {
      setError(
        (e instanceof ApiError && (ERRORS[e.code] ?? e.message)) ||
          "The webhook could not be saved. Try again."
      )
      setSaving(false)
      return
    }
    onSaved()
    onClose()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Discord webhook</DialogTitle>
          <DialogDescription className="break-all">
            {target.name}
          </DialogDescription>
        </DialogHeader>
        <form
          id="channel"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            void save(url.trim())
          }}
        >
          <Field data-invalid={Boolean(error)}>
            <FieldLabel htmlFor="webhook-url">Webhook URL</FieldLabel>
            <Input
              id="webhook-url"
              type="password"
              autoComplete="off"
              placeholder="https://discord.com/api/webhooks/…"
              value={url}
              aria-invalid={Boolean(error)}
              onChange={(event) => setUrl(event.target.value)}
            />
            <FieldDescription>
              In Discord: channel settings, Integrations, Webhooks, New Webhook,
              Copy Webhook URL. It is checked with Discord, saved on this
              computer and never shown again. Tickets of running tasks stay in
              the old channel, so finish those first.
            </FieldDescription>
          </Field>
        </form>
        {error && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Not saved</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          {target.isSet && (
            <Button
              variant="destructive"
              className="sm:mr-auto"
              disabled={saving}
              onClick={() => void save(null)}
            >
              Remove webhook
            </Button>
          )}
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="channel" disabled={saving || !url.trim()}>
            {saving ? "Checking…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
