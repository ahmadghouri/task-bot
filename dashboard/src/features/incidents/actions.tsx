import { useState } from "react"
import { toast } from "sonner"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { hasRole, useSession } from "@/hooks/use-session"
import { api, ApiError } from "@/lib/api"

import { choicesFor, type Action } from "./model"
import type { Incident } from "./types"

export function IncidentActions({
  incident,
  onChanged,
}: {
  incident: Incident
  onChanged: () => void
}) {
  const { user } = useSession()
  const [saving, setSaving] = useState(false)
  if (!hasRole(user, "owner")) return null

  async function change(action: Action, done: string) {
    setSaving(true)
    try {
      await api.patch(`/api/incidents/${incident.id}`, { action })
      toast.success(done)
    } catch (e) {
      toast.error(
        e instanceof ApiError
          ? e.message
          : "This could not be saved. Try again."
      )
    }
    setSaving(false)
    onChanged() // also after a refusal: the page was out of date
  }

  return choicesFor(incident).map(({ action, label, title, text, done }) => (
    <AlertDialog key={action}>
      <AlertDialogTrigger asChild>
        <Button variant="outline" disabled={saving}>
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => void change(action, done)}>
            {label}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  ))
}
