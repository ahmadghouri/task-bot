import * as React from "react"

import { api, ApiError, withParams, type Params } from "@/lib/api"

export type ApiState<T> = {
  data?: T
  error?: ApiError
  loading: boolean
  reload: () => void
}

type Result = { url: string; round: number; data?: unknown; error?: ApiError }

// Loads JSON and keeps the old data while new data is on its way. null = do not fetch.
export function useApi<T>(path: string | null, params?: Params): ApiState<T> {
  const url = path === null ? null : withParams(path, params)
  const [round, setRound] = React.useState(0)
  const [result, setResult] = React.useState<Result | null>(null)

  React.useEffect(() => {
    if (url === null) return
    const controller = new AbortController()
    api.get<T>(url, undefined, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setResult({ url, round, data })
      },
      (e: unknown) => {
        if (controller.signal.aborted) return
        const error = e instanceof ApiError ? e : new ApiError(500, "UNKNOWN")
        setResult({ url, round, error })
      }
    )
    return () => controller.abort()
  }, [url, round])

  const reload = React.useCallback(() => setRound((n) => n + 1), [])

  // Old data of another endpoint (another task, for example) must not appear under the new address.
  const same = url !== null && result?.url.split("?")[0] === url.split("?")[0]
  const current = same ? result : null
  return {
    data: current?.data as T | undefined,
    error: current?.error,
    loading: url !== null && (result?.url !== url || result.round !== round),
    reload,
  }
}
