import { useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { CircleAlertIcon, CopyIcon, PlusIcon } from "lucide-react"
import { Controller, useForm } from "react-hook-form"
import { toast } from "sonner"
import { z } from "zod"

import { TextField } from "@/components/form-field"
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
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { useProject } from "@/hooks/use-project"
import { hasRole, useSession } from "@/hooks/use-session"
import { api, ApiError } from "@/lib/api"
import { NEXT_TASK_PHRASE } from "@/lib/next-step"

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.replace(/^\s*[-*•]?\s*/, "").trim())
    .filter(Boolean)

const schema = z.object({
  project: z.string().min(1, "Choose a project."),
  title: z.string().trim().min(1, "Write a short title.").max(200),
  description: z.string().trim().max(5000, "Too long: 5000 characters."),
  steps: z
    .string()
    .refine((text) => lines(text).length <= 15, "At most 15 steps.")
    .refine(
      (text) => lines(text).every((line) => line.length <= 300),
      "A step can have 300 characters."
    ),
  kind: z.string(),
  priority: z.string(),
})
type Values = z.infer<typeof schema>

const KINDS = [
  { value: "feat", label: "Something new" },
  { value: "fix", label: "A bug" },
  { value: "refactor", label: "Clean up code" },
  { value: "docs", label: "Documentation" },
  { value: "chore", label: "Other" },
]
const PRIORITIES = [
  { value: "high", label: "High" },
  { value: "medium", label: "Normal" },
  { value: "low", label: "Low" },
]

interface Created {
  id: string
  number: number
  issue: number | null
  problem: string | null
}

// Shown only to owners; the server refuses everybody else anyway.
export function NewTaskButton({ onCreated }: { onCreated: () => void }) {
  const { user } = useSession()
  const { projects } = useProject()
  const [open, setOpen] = useState(false)
  if (!hasRole(user, "owner") || projects.length === 0) return null
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <PlusIcon data-icon="inline-start" />
        New task
      </Button>
      {open && (
        <NewTaskDialog onClose={() => setOpen(false)} onCreated={onCreated} />
      )}
    </>
  )
}

function NewTaskDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: () => void
}) {
  const { projects, projectId } = useProject()
  const [created, setCreated] = useState<Created | null>(null)
  const [error, setError] = useState<string | null>(null)
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      project: projectId ?? (projects.length === 1 ? projects[0].id : ""),
      title: "",
      description: "",
      steps: "",
      kind: "feat",
      priority: "medium",
    },
  })
  const saving = form.formState.isSubmitting

  async function submit({ steps, ...values }: Values) {
    setError(null)
    try {
      setCreated(
        await api.post<Created>("/api/tasks", {
          ...values,
          checklist: lines(steps),
        })
      )
      onCreated()
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === "DUPLICATE_TASK"
          ? "An open task with this title already exists."
          : e instanceof ApiError
            ? e.message
            : "The task could not be saved. Try again."
      )
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        {created ? (
          <Done
            task={created}
            project={
              projects.find((p) => p.id === form.getValues("project"))?.name
            }
            onClose={onClose}
          />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>New task</DialogTitle>
              <DialogDescription>
                Write what you want. An agent starts when you tell it to.
              </DialogDescription>
            </DialogHeader>
            <form id="new-task" onSubmit={form.handleSubmit(submit)} noValidate>
              <FieldGroup>
                <Choice
                  form={form}
                  name="project"
                  label="Project"
                  options={projects.map((p) => ({
                    value: p.id,
                    label: p.name,
                  }))}
                />
                <TextField
                  control={form.control}
                  name="title"
                  label="What should be done?"
                  placeholder="Add a search box to the products page"
                  maxLength={200}
                  autoComplete="off"
                />
                <LongText
                  form={form}
                  name="description"
                  label="Details"
                  help="Optional. How it should work, and why you need it."
                />
                <LongText
                  form={form}
                  name="steps"
                  label="Steps"
                  help="Optional. One per line. They become the checklist."
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Choice
                    form={form}
                    name="kind"
                    label="Type"
                    options={KINDS}
                  />
                  <Choice
                    form={form}
                    name="priority"
                    label="Priority"
                    options={PRIORITIES}
                  />
                </div>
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
              <Button type="submit" form="new-task" disabled={saving}>
                {saving ? "Creating ticket…" : "Create task"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Done({
  task,
  project,
  onClose,
}: {
  task: Created
  project?: string
  onClose: () => void
}) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          Task {task.issue ? `#${task.issue}` : `TB-${task.number}`} is waiting
        </DialogTitle>
        <DialogDescription>
          {task.problem
            ? "GitHub could not be reached. The issue and the Discord ticket are made when an agent starts."
            : "The GitHub issue is made."}
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2 text-sm">
        <p>To start it, open Claude in {project ?? "the project"} and say:</p>
        <div className="flex items-center justify-between gap-2 rounded-md border bg-muted px-3 py-2">
          <code>{NEXT_TASK_PHRASE}</code>
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              void navigator.clipboard
                .writeText(NEXT_TASK_PHRASE)
                .then(() => toast.success("Copied"))
                .catch(() => toast.error("Could not copy"))
            }
          >
            <CopyIcon data-icon="inline-start" />
            Copy
          </Button>
        </div>
      </div>
      <DialogFooter>
        <Button onClick={onClose}>Done</Button>
      </DialogFooter>
    </>
  )
}

type FormProps = {
  form: ReturnType<typeof useForm<Values>>
  name: keyof Values
  label: string
}

function Choice({
  form,
  name,
  label,
  options,
}: FormProps & { options: { value: string; label: string }[] }) {
  return (
    <Controller
      control={form.control}
      name={name}
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid}>
          <FieldLabel htmlFor={`task-${name}`}>{label}</FieldLabel>
          <Select value={field.value} onValueChange={field.onChange}>
            <SelectTrigger
              id={`task-${name}`}
              ref={field.ref}
              onBlur={field.onBlur}
              aria-invalid={fieldState.invalid}
            >
              <SelectValue placeholder="Choose" />
            </SelectTrigger>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldError errors={[fieldState.error]} />
        </Field>
      )}
    />
  )
}

function LongText({ form, name, label, help }: FormProps & { help: string }) {
  return (
    <Controller
      control={form.control}
      name={name}
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid}>
          <FieldLabel htmlFor={`task-${name}`}>{label}</FieldLabel>
          <Textarea
            {...field}
            id={`task-${name}`}
            rows={3}
            aria-invalid={fieldState.invalid}
          />
          <FieldDescription>{help}</FieldDescription>
          <FieldError errors={[fieldState.error]} />
        </Field>
      )}
    />
  )
}
