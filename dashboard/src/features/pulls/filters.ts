// Filter values as they are in the URL, and the API params made from them.
export type Tab = "pull-requests" | "issues"

export type PullsUrlState = {
  tab: string
  q: string
  state: string
  draft: string
  page: string
  pageSize: string
}

export const DEFAULTS: PullsUrlState = { tab: "pull-requests", q: "", state: "", draft: "", page: "1", pageSize: "20" }
export const NO_FILTERS = { q: "", state: "", draft: "" }

export const DRAFT_OPTIONS = [
  { value: "true", label: "Draft" },
  { value: "false", label: "Not draft" },
]

const OPEN = { value: "open", label: "Open" }
const CLOSED = { value: "closed", label: "Closed" }
const UNKNOWN = { value: "unknown", label: "Unknown" }

export const STATE_OPTIONS: Record<Tab, { value: string; label: string }[]> = {
  "pull-requests": [OPEN, { value: "merged", label: "Merged" }, CLOSED, UNKNOWN],
  issues: [OPEN, CLOSED, UNKNOWN],
}

export const tabOf = (value: string): Tab => (value === "issues" ? "issues" : "pull-requests")
export const hasFilters = (f: PullsUrlState) => Boolean(f.q || f.state || f.draft)

const known = (options: { value: string }[], value: string) => (options.some((o) => o.value === value) ? value : undefined)

// "#12" looks for that number, anything else is searched in the title.
function searchParams(search: string) {
  const text = search.trim()
  const number = text.match(/^#([1-9]\d{0,8})$/)?.[1]
  return number ? { number } : { q: text.slice(0, 100) || undefined }
}

// A state or draft value that the tab does not have (an old link) is left out instead of failing.
export function toParams(tab: Tab, f: PullsUrlState, project?: string) {
  return {
    ...searchParams(f.q),
    project,
    state: known(STATE_OPTIONS[tab], f.state),
    draft: tab === "pull-requests" ? known(DRAFT_OPTIONS, f.draft) : undefined,
    page: f.page,
    pageSize: f.pageSize,
  }
}
