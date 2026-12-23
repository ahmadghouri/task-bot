import * as React from "react"
import { useSearchParams } from "react-router"

import { useApi } from "@/hooks/use-api"
import type { Page } from "@/lib/types"

export type ProjectOption = { id: string; name: string }

const PARAM = "project"
const ProjectsContext = React.createContext<ProjectOption[] | null>(null)

export function ProjectProvider({ children }: { children: React.ReactNode }) {
  const { data } = useApi<Page<ProjectOption>>("/api/projects", {
    pageSize: 100,
  })
  const projects = React.useMemo(() => data?.items ?? [], [data])
  return <ProjectsContext value={projects}>{children}</ProjectsContext>
}

// The project chosen in the sidebar, kept in the URL. undefined = all projects the user may see.
export function useProject() {
  const projects = React.useContext(ProjectsContext)
  if (!projects) throw new Error("useProject needs a ProjectProvider")
  const [search, setSearch] = useSearchParams()

  const setProjectId = (id: string | undefined) =>
    setSearch((current) => {
      const next = new URLSearchParams(current)
      next.delete("page") // page 7 of another project means nothing
      if (id) next.set(PARAM, id)
      else next.delete(PARAM)
      return next
    })

  return { projectId: search.get(PARAM) || undefined, projects, setProjectId }
}

// Links inside the dashboard keep the chosen project.
export function useProjectHref() {
  const [search] = useSearchParams()
  const projectId = search.get(PARAM)
  return (path: string) => {
    if (!projectId) return path
    const [name, query] = path.split("?")
    const params = new URLSearchParams(query)
    if (!params.has(PARAM)) params.set(PARAM, projectId)
    return `${name}?${params}`
  }
}
