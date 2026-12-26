// Response types of src/dashboard/data/lessons.js
import type { Page } from "@/lib/types"

export type LessonRow = {
  id: string
  number: number
  kind: string
  text: string
  status: string
  project: { id: string; name: string | null }
  repeats: number
  lastSeenAt: string | null
  revision: number
}

export type LessonList = Page<LessonRow>

export type LessonEvidence = {
  id: string
  source: string
  note: string | null
  agent: string | null
  commit: string | null
  at: string | null
  withdrawn: boolean
  task: { id: string; number: number; title: string } | null
}

export type LessonChange = {
  at: string | null
  by: string
  action: string
  reason: string | null
  textBefore: string | null
}

export type LessonDetail = LessonRow & {
  files: string[]
  taskKinds: string[]
  createdAt: string | null
  evidence: LessonEvidence[]
  evidenceTotal: number
  history: LessonChange[]
}

export type LessonPatch = { revision: number; text?: string; status?: string }
