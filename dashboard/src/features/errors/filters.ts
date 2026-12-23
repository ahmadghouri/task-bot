// The state of the errors page as it is kept in the URL.
export type ErrorFilters = {
  tab: string
  page: string
  pageSize: string
  state: string
  days: string
  code: string
}

export const DEFAULT_FILTERS: ErrorFilters = { tab: "operations", page: "1", pageSize: "20", state: "", days: "30", code: "" }

export interface PanelProps {
  filters: ErrorFilters
  setFilters: (patch: Partial<ErrorFilters>) => void
}

export const TABS = [
  { value: "operations", label: "GitHub operations", ownerOnly: false },
  { value: "discord", label: "Discord messages", ownerOnly: false },
  { value: "calls", label: "Tool calls", ownerOnly: false },
  { value: "webhooks", label: "Webhook events", ownerOnly: true },
]

export const tabsFor = (role: string) => TABS.filter((tab) => !tab.ownerOnly || role === "owner")

export const STATE_OPTIONS = [
  { value: "waiting", label: "Waiting" },
  { value: "failed", label: "Failed" },
]

export const DAY_OPTIONS = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
]
