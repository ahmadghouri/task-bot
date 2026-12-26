import { useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { ArchiveIcon, ArchiveRestoreIcon, CircleAlertIcon } from "lucide-react"
import { Controller, useForm } from "react-hook-form"
import { toast } from "sonner"

import { ProjectLink } from "@/components/links"
import { AsyncView } from "@/components/page"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"

import { LessonFacts } from "./lesson-facts"
import type { LessonDetail, LessonPatch, LessonRow } from "./types"
import {
  kindLabel,
  lessonSchema,
  saveErrorText,
  saveLesson,
  useLesson,
  type LessonValues,
} from "./use-lessons"

export function LessonSheet({
  lesson,
  onClose,
  onChanged,
}: {
  lesson: LessonRow
  onClose: () => void
  onChanged: () => void
}) {
  const state = useLesson(lesson.id)
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>Lesson L{lesson.number}</SheetTitle>
          <SheetDescription>
            <ProjectLink project={lesson.project} />
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-6 px-4 pb-4">
          <AsyncView state={state} emptyTitle="Lesson not found">
            {(data) => (
              <>
                {/* A new revision starts the form again with what was saved. */}
                <LessonForm
                  key={data.revision}
                  lesson={data}
                  onSaved={() => {
                    state.reload()
                    onChanged()
                  }}
                />
                <LessonFacts lesson={data} />
              </>
            )}
          </AsyncView>
        </div>
      </SheetContent>
    </Sheet>
  )
}

function LessonForm({
  lesson,
  onSaved,
}: {
  lesson: LessonDetail
  onSaved: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const form = useForm<LessonValues>({
    resolver: zodResolver(lessonSchema),
    defaultValues: { text: lesson.text },
  })
  const archived = lesson.status === "archived"
  const { isDirty } = form.formState

  async function save(patch: Omit<LessonPatch, "revision">, done: string) {
    setError(null)
    setSaving(true)
    try {
      await saveLesson(lesson.id, { revision: lesson.revision, ...patch })
      toast.success(`Lesson L${lesson.number} ${done}`)
      onSaved()
    } catch (e) {
      setError(saveErrorText(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={form.handleSubmit(({ text }) => save({ text }, "saved"))}
      noValidate
    >
      <div className="flex flex-wrap gap-2">
        <Badge variant="outline">{kindLabel(lesson.kind)}</Badge>
        <Badge variant={archived ? "outline" : "secondary"}>
          {archived ? "Archived" : "In use"}
        </Badge>
      </div>
      <Controller
        control={form.control}
        name="text"
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor="lesson-text">What agents read</FieldLabel>
            <Textarea
              {...field}
              id="lesson-text"
              rows={6}
              disabled={saving}
              aria-invalid={fieldState.invalid}
            />
            <FieldDescription>
              Correct it if it is wrong or unclear. Archive it if it does not
              help.
            </FieldDescription>
            <FieldError errors={[fieldState.error]} />
          </Field>
        )}
      />
      {error && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>Not saved</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving || !isDirty}>
          {saving ? "Saving…" : "Save text"}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={saving || isDirty}
          onClick={() =>
            void save(
              { status: archived ? "active" : "archived" },
              archived ? "is in use again" : "archived"
            )
          }
        >
          {archived ? (
            <ArchiveRestoreIcon data-icon="inline-start" />
          ) : (
            <ArchiveIcon data-icon="inline-start" />
          )}
          {archived ? "Use again" : "Archive"}
        </Button>
      </div>
    </form>
  )
}
