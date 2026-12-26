import { useState } from "react"
import { TriangleAlertIcon } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { formatDuration } from "@/lib/format"

import type { PreviewSettings } from "./types"

const minutes = (n: number) => formatDuration(n * 60_000)

export function StartForm({
  settings,
  blocked,
  busy,
  onStart,
}: {
  settings: PreviewSettings
  blocked: boolean
  busy: boolean
  onStart: (options: { hash: string; phone: boolean; public: boolean }) => void
}) {
  const [phone, setPhone] = useState(false)
  const [isPublic, setPublic] = useState(false)

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        onStart({ hash: settings.hash, phone, public: isPublic })
      }}
    >
      {settings.changed && (
        <Alert>
          <TriangleAlertIcon />
          <AlertTitle>The preview settings have changed</AlertTitle>
          <AlertDescription>
            They are not the same as at the last start. If you did not change
            .taskbot.json yourself, do not start.
          </AlertDescription>
        </Alert>
      )}
      <Commands settings={settings} />
      <FieldGroup>
        <Field orientation="horizontal">
          <Checkbox
            id="preview-phone"
            checked={phone}
            onCheckedChange={(value) => setPhone(value === true)}
          />
          <FieldContent>
            <FieldLabel htmlFor="preview-phone">Also on my phone</FieldLabel>
            <FieldDescription>
              Private link over Tailscale. Every device in your Tailscale
              network can open it, without a password.
            </FieldDescription>
          </FieldContent>
        </Field>
        {settings.allow_public && (
          <Field orientation="horizontal">
            <Checkbox
              id="preview-public"
              checked={isPublic}
              onCheckedChange={(value) => setPublic(value === true)}
            />
            <FieldContent>
              <FieldLabel htmlFor="preview-public">Public link</FieldLabel>
              <FieldDescription>Off unless you need it.</FieldDescription>
            </FieldContent>
          </Field>
        )}
      </FieldGroup>
      {isPublic && (
        <Alert variant="destructive">
          <TriangleAlertIcon />
          <AlertTitle>Anyone on the internet can open it</AlertTitle>
          <AlertDescription>
            The link has no password and is written on the pull request. Use
            test data only, and stop the preview when you are done.
          </AlertDescription>
        </Alert>
      )}
      <Button type="submit" className="self-start" disabled={busy || blocked}>
        {busy ? "Starting…" : "Start preview"}
      </Button>
    </form>
  )
}

function Commands({ settings }: { settings: PreviewSettings }) {
  const rows = [
    ...(settings.setup ? [{ name: "setup", command: settings.setup }] : []),
    ...settings.services,
  ]
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p>
        This runs the code of commit <code>{settings.commit.slice(0, 7)}</code>{" "}
        on the Task Bot computer:
      </p>
      <dl className="flex flex-col gap-2">
        {rows.map((row) => (
          <div key={row.name} className="flex min-w-0 flex-col">
            <dt className="text-muted-foreground">{row.name}</dt>
            <dd>
              <code className="break-all">{row.command ?? "—"}</code>
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-muted-foreground">
        {settings.env_file
          ? `Test values from ${settings.env_file}. `
          : "No file with test values. "}
        Stops after {minutes(settings.idle_minutes)} without use, at the latest
        after {minutes(settings.max_minutes)}.
      </p>
    </div>
  )
}
