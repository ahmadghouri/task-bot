import { useUrlState } from "@/hooks/use-url-state"

const TABS = ["history", "test-runs", "memory"]

// Open tab, page and filter live in the URL, so a link opens the same view.
export function useTaskTabs() {
  const [values, set] = useUrlState({
    tab: "history",
    page: "1",
    pageSize: "20",
    kind: "",
  })
  return {
    tab: TABS.includes(values.tab) ? values.tab : "history",
    kind: values.kind,
    paging: {
      page: Number(values.page) || 1,
      pageSize: Number(values.pageSize) || 20,
    },
    openTab: (tab: string) => set({ tab, kind: "" }),
    setKind: (kind: string) => set({ kind }),
    tableProps: {
      onPageChange: (page: number) => set({ page: String(page) }),
      onPageSizeChange: (size: number) => set({ pageSize: String(size) }),
    },
  }
}

export type TaskTabs = ReturnType<typeof useTaskTabs>
