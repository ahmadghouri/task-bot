import { z } from "zod"

import { useApi } from "@/hooks/use-api"
import { useProject } from "@/hooks/use-project"
import { useUrlState } from "@/hooks/use-url-state"
import { api, ApiError } from "@/lib/api"
import { humanize } from "@/lib/status"

import type { LessonDetail, LessonList, LessonPatch } from "./types"

const KIND_LABELS: Record<string, string> = {
  check: "Failed check",
  bug: "Bug and fix",
  blocker: "Solved blocker",
  review: "Code review",
  agent: "Agent's note",
}
export const kindLabel = (kind: string) =>
  Object.hasOwn(KIND_LABELS, kind) ? KIND_LABELS[kind] : humanize(kind)
export const KIND_OPTIONS = Object.entries(KIND_LABELS).map(
  ([value, label]) => ({ value, label })
)

export const TABS = [
  { value: "active", label: "In use" },
  { value: "archived", label: "Archived" },
]
export const SORT_OPTIONS = [
  { value: "recent", label: "Last seen" },
  { value: "repeated", label: "Seen most often" },
]

const FILTERS = { q: "", kind: "" }
const DEFAULTS = {
  ...FILTERS,
  status: "active",
  sort: "recent",
  page: "1",
  pageSize: "20",
}

export function useLessons() {
  const { projectId } = useProject()
  const [filters, setFilters] = useUrlState(DEFAULTS)
  const state = useApi<LessonList>("/api/lessons", {
    ...filters,
    project: projectId,
  })
  return {
    state,
    filters,
    setFilters,
    filtered: Boolean(filters.q || filters.kind),
    reset: () => setFilters(FILTERS),
  }
}

const lessonPath = (id: string) => `/api/lessons/${encodeURIComponent(id)}`
export const useLesson = (id: string) => useApi<LessonDetail>(lessonPath(id))
export const saveLesson = (id: string, patch: LessonPatch) =>
  api.patch<LessonDetail>(lessonPath(id), patch)

const MAX_TEXT = 800 // the limit of the API
export const lessonSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Write the lesson.")
    .max(MAX_TEXT, `Too long: ${MAX_TEXT} characters.`),
})
export type LessonValues = z.infer<typeof lessonSchema>

const ERRORS: Record<string, string> = {
  LESSON_CHANGED:
    "Somebody changed this lesson in the meantime. Close it and open it again.",
  LESSON_DUPLICATE: "Another lesson of this project already says this.",
  LESSON_INVALID:
    "Write at least one full sentence. Code and secrets are removed.",
  LESSONS_FULL: "This project has too many lessons. Archive another one first.",
}

export function saveErrorText(error: unknown) {
  if (!(error instanceof ApiError))
    return "The change could not be saved. Try again."
  return Object.hasOwn(ERRORS, error.code) ? ERRORS[error.code] : error.message
}
