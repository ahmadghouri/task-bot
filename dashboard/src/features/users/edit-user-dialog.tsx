import { useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { CircleAlertIcon, TriangleAlertIcon } from "lucide-react"
import { Controller, useForm, useWatch } from "react-hook-form"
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
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { useProject } from "@/hooks/use-project"
import { api } from "@/lib/api"

import { ConfirmDialog } from "./confirm-dialog"
import { ProjectPicker } from "./project-picker"
import { ROLES, type User, type UserPatch, type UserUpdate } from "./types"
import {
  confirmationFor,
  losesOwnAccess,
  ROLE_LABELS,
  saveErrorText,
  toFormValues,
  toPatch,
  userFormSchema,
  type UserFormValues,
} from "./user-changes"

type EditUserDialogProps = {
  user: User
  isSelf: boolean
  onClose: () => void
  onSaved: () => void
}

export function EditUserDialog({
  user,
  isSelf,
  onClose,
  onSaved,
}: EditUserDialogProps) {
  const { projects } = useProject()
  const [pending, setPending] = useState<UserPatch | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const form = useForm<UserFormValues>({
    resolver: zodResolver(userFormSchema),
    defaultValues: toFormValues(user),
  })
  const role = useWatch({ control: form.control, name: "role" })
  const chosen = useWatch({ control: form.control, name: "projects" })
  const confirmation = pending && confirmationFor(user, pending, isSelf)

  // A project the user already has stays removable when it is missing from the list.
  const names = new Map([
    ...user.projects.map((p) => [p.id, p.name ?? "Unknown project"] as const),
    ...projects.map((p) => [p.id, p.name] as const),
  ])

  async function save(patch: UserPatch) {
    setPending(null)
    setError(null)
    setSaving(true)
    try {
      await api.patch<UserUpdate>(`/api/users/${user.id}`, patch)
    } catch (e) {
      setError(saveErrorText(e))
      setSaving(false)
      return
    }
    // This page is no longer theirs: load the dashboard again with the new rights.
    if (isSelf && losesOwnAccess(patch)) {
      window.location.assign("/")
      return
    }
    toast.success(`${user.email} updated`)
    onSaved()
    onClose()
  }

  function submit(values: UserFormValues) {
    const patch = toPatch(user, values)
    if (Object.keys(patch).length === 0) onClose()
    else if (confirmationFor(user, patch, isSelf)) setPending(patch)
    else void save(patch)
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onEscapeKeyDown={(event) => {
          // Escape first closes an open project list.
          if (
            event.target instanceof Element &&
            event.target.getAttribute("aria-expanded") === "true"
          )
            event.preventDefault()
        }}
      >
        <DialogHeader>
          <DialogTitle>Edit user</DialogTitle>
          <DialogDescription className="break-all">
            {user.email}
          </DialogDescription>
        </DialogHeader>

        {isSelf && (
          <Alert>
            <TriangleAlertIcon />
            <AlertTitle>This is your own account</AlertTitle>
            <AlertDescription>
              If you disable it or give up the owner role, only another owner
              can restore your access.
            </AlertDescription>
          </Alert>
        )}

        <form id="edit-user" onSubmit={form.handleSubmit(submit)} noValidate>
          <FieldGroup>
            <Controller
              name="role"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="user-role">Role</FieldLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger
                      id="user-role"
                      ref={field.ref}
                      onBlur={field.onBlur}
                      aria-invalid={fieldState.invalid}
                    >
                      <SelectValue placeholder="Choose a role" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {ROLES.map((value) => (
                          <SelectItem key={value} value={value}>
                            {ROLE_LABELS[value]}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <FieldDescription>
                    Owners see every project and manage users.
                  </FieldDescription>
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />

            {role !== "owner" && (
              <Controller
                name="projects"
                control={form.control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="user-projects">
                      Allowed projects
                    </FieldLabel>
                    <ProjectPicker
                      id="user-projects"
                      names={names}
                      value={field.value}
                      onChange={field.onChange}
                      invalid={fieldState.invalid}
                    />
                    <FieldDescription>
                      {chosen.length
                        ? "Data of other projects stays hidden."
                        : "Without a project this user sees no data."}
                    </FieldDescription>
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
            )}

            <Controller
              name="enabled"
              control={form.control}
              render={({ field }) => (
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="user-enabled">
                      Account enabled
                    </FieldLabel>
                    <FieldDescription>
                      Turning this off signs the user out and blocks sign-in.
                    </FieldDescription>
                  </FieldContent>
                  <Switch
                    id="user-enabled"
                    ref={field.ref}
                    checked={field.value}
                    onCheckedChange={field.onChange}
                    onBlur={field.onBlur}
                  />
                </Field>
              )}
            />
          </FieldGroup>
        </form>

        {error && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Not saved</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="edit-user"
            disabled={saving || !form.formState.isDirty}
          >
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </DialogFooter>

        {pending && confirmation && (
          <ConfirmDialog
            confirmation={confirmation}
            onConfirm={() => void save(pending)}
            onCancel={() => setPending(null)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
