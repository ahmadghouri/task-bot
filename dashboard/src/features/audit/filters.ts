// Filter values as they are in the URL, and the API params made from them.
export type AuditFilters = {
  page: string
  pageSize: string
  action: string
  ok: string
  actor: string
  from: string // first local day, YYYY-MM-DD
  to: string // last local day, included
}

export const NO_FILTERS = { action: "", ok: "", actor: "", from: "", to: "" }
export const DEFAULTS: AuditFilters = { page: "1", pageSize: "20", ...NO_FILTERS }

export const hasFilters = (f: AuditFilters) => Boolean(f.action || f.ok || f.actor || f.from || f.to)

// Midnight in the browser's time zone, `addDays` after the given day. The Date constructor takes care of
// month ends and of days that are 23 or 25 hours long. null: not a real date.
function startOfDay(day: string, addDays = 0): Date | null {
  const [, year, month, date] = (day.match(/^(\d{4})-(\d{2})-(\d{2})$/) ?? []).map(Number)
  if (!year || !month || !date) return null
  const start = new Date(year, month - 1, date)
  if (start.getFullYear() !== year || start.getMonth() !== month - 1 || start.getDate() !== date) return null
  return new Date(year, month - 1, date + addDays)
}

export function rangeProblem({ from, to }: Pick<AuditFilters, "from" | "to">): string | null {
  const start = from ? startOfDay(from) : null
  const end = to ? startOfDay(to) : null
  if ((from && !start) || (to && !end)) return "A date is not valid. Choose the dates again."
  if (start && end && start > end) return "The start date is after the end date."
  return null
}

export function toParams(f: AuditFilters, project?: string) {
  return {
    page: f.page,
    pageSize: f.pageSize,
    action: f.action,
    ok: f.ok === "true" || f.ok === "false" ? f.ok : undefined,
    actor: f.actor,
    project,
    from: startOfDay(f.from)?.toISOString(),
    // The API leaves `to` itself out, so the last chosen day ends at the next midnight.
    to: startOfDay(f.to, 1)?.toISOString(),
  }
}
