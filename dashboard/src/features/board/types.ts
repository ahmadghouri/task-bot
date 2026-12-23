// Responses of /api/board, /api/board/column and /api/board/options.
export type BoardCard = {
  id: string
  number: number
  title: string
  status: string
  kind: string | null
  priority: string | null
  agent: string | null
  project: { id: string; name: string | null }
  issue: number | null
  issueUrl: string | null
  prUrl: string | null
  prDraft: boolean | null
  review: string | null
  ci: { state: string; sha: string | null } | null
  startedAt: string | null
  updatedAt: string | null
  closedAt: string | null
}

export type BoardColumnData = {
  status: string
  closed: boolean
  items: BoardCard[]
  total: number
  page: number
  pageSize: number
}

export type Board = {
  columns: BoardColumnData[]
  total: number
  closedSince: string
  truncated: boolean
}

export type BoardColumnPage = Omit<BoardColumnData, "closed"> & {
  closedSince: string
  truncated: boolean
}

export type BoardOptions = {
  projects: { id: string; name: string; repo: string | null }[]
  kinds: string[]
  priorities: string[]
  agents: string[]
  truncated: boolean
}

// The filters both board requests share.
export type BoardParams = {
  project?: string
  kind?: string
  priority?: string
  agent?: string
  text?: string
  closedDays: string
}
