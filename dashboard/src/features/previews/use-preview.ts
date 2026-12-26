import { useEffect, useState } from "react"
import { toast } from "sonner"

import { useApi } from "@/hooks/use-api"
import { api, ApiError } from "@/lib/api"

import { reasonText } from "./model"
import type { PreviewDetail } from "./types"

const FAST_MS = 2000
export const SLOW_MS = 15_000

// A preview changes by itself while it runs, so it is asked for again as long as the page is visible.
export function useRefresh(reload: () => void, ms: number | null) {
  useEffect(() => {
    if (ms === null) return
    const timer = setInterval(() => {
      if (!document.hidden) reload()
    }, ms)
    return () => clearInterval(timer)
  }, [reload, ms])
}

export function usePreview(taskId: string) {
  const path = `/api/tasks/${encodeURIComponent(taskId)}/preview`
  const state = useApi<PreviewDetail>(path)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const preview = state.data?.preview
  const settled = preview?.state === "running" && !preview.stopping
  useRefresh(state.reload, preview?.live ? (settled ? SLOW_MS : FAST_MS) : null)

  async function send(action: "start" | "stop", body: object) {
    setBusy(true)
    setError(null)
    try {
      await api.post(`${path}/${action}`, body)
      toast.success(
        action === "start" ? "The preview is starting" : "The preview is ending"
      )
    } catch (e) {
      setError(
        e instanceof ApiError
          ? reasonText(e.code, e.message)
          : "This did not work. Try again."
      )
    }
    setBusy(false)
    state.reload()
  }

  return {
    state,
    busy,
    error,
    start: (options: { hash: string; phone: boolean; public: boolean }) =>
      send("start", options),
    stop: () => send("stop", {}),
  }
}

export type PreviewControl = ReturnType<typeof usePreview>
