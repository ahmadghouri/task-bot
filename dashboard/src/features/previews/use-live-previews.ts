import { createContext, useContext } from "react"

import type { LivePreview } from "./types"

interface LivePreviewsValue {
  byTask: Map<string, LivePreview> // task id -> its running preview
  reload: () => void
}

export const LivePreviewsContext = createContext<LivePreviewsValue>({
  byTask: new Map(),
  reload: () => {},
})

export const useLivePreviews = () => useContext(LivePreviewsContext)
