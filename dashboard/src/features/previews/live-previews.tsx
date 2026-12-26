import { useMemo, type ReactNode } from "react"

import { useApi } from "@/hooks/use-api"

import type { LivePreview } from "./types"
import { LivePreviewsContext } from "./use-live-previews"
import { SLOW_MS, useRefresh } from "./use-preview"

// One request for all rows of a table. A context, because new columns would close an open dialog at every refresh.
export function LivePreviews({
  enabled,
  children,
}: {
  enabled: boolean
  children: ReactNode
}) {
  const { data, reload } = useApi<{ items: LivePreview[] }>(
    enabled ? "/api/previews" : null
  )
  useRefresh(reload, enabled ? SLOW_MS : null)
  const value = useMemo(
    () => ({
      byTask: new Map(data?.items.map((item) => [item.task, item])),
      reload,
    }),
    [data, reload]
  )
  return (
    <LivePreviewsContext.Provider value={value}>
      {children}
    </LivePreviewsContext.Provider>
  )
}
