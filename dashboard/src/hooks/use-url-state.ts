import * as React from "react"
import { useSearchParams } from "react-router"

// Filters and page number live in the URL, so a view can be bookmarked and "back" works.
// Values are strings; a value equal to its default is left out of the URL.
export function useUrlState<T extends Record<string, string>>(defaults: T) {
  const [search, setSearch] = useSearchParams()
  const [initial] = React.useState(defaults)

  const values = React.useMemo(
    () =>
      Object.fromEntries(
        Object.entries(initial).map(([name, fallback]) => [
          name,
          search.get(name) ?? fallback,
        ])
      ) as { [K in keyof T]: string },
    [initial, search]
  )

  const set = React.useCallback(
    (patch: Partial<{ [K in keyof T]: string }>) => {
      setSearch(
        (current) => {
          const next = new URLSearchParams(current)
          const changes: Record<string, string | undefined> = { ...patch }
          const onlyPage = Object.keys(changes).every((name) => name === "page")
          if (!onlyPage && !("page" in changes)) next.delete("page")
          for (const [name, value] of Object.entries(changes)) {
            if (value === undefined || value === (initial[name] ?? ""))
              next.delete(name)
            else next.set(name, value)
          }
          return next
        },
        { replace: true }
      )
    },
    [initial, setSearch]
  )

  return [values, set] as const
}
