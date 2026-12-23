import { useMemo } from "react"

import { DataTable } from "@/components/data-table"
import { FilterBar, SearchFilter } from "@/components/filters"
import { AsyncView, Page } from "@/components/page"
import { useApi } from "@/hooks/use-api"
import { useUrlState } from "@/hooks/use-url-state"

import { projectColumns } from "./columns"
import { listParams } from "./logic"
import type { ProjectList } from "./types"

export function ProjectsPage() {
  const [url, setUrl] = useUrlState({ page: "1", pageSize: "20", q: "" })
  const params = listParams(url)
  const projects = useApi<ProjectList>("/api/projects", params)
  const truncated = projects.data?.truncated ?? false
  const columns = useMemo(() => projectColumns(truncated), [truncated])
  const searching = params.search !== ""

  return (
    <Page title="Projects" description="Projects you can access, with their tasks and last activity.">
      <FilterBar active={searching} onReset={() => setUrl({ q: "" })}>
        <SearchFilter label="Search projects by name" value={url.q} onChange={(q) => setUrl({ q })} />
      </FilterBar>
      <AsyncView state={projects} emptyTitle="No projects">
        {(data) => (
          <div className="flex flex-col gap-2">
            <DataTable
              columns={columns}
              rows={data.items}
              rowKey={(project) => project.id}
              total={data.total}
              page={params.page}
              pageSize={params.pageSize}
              onPageChange={(page) => setUrl({ page: String(page) })}
              onPageSizeChange={(pageSize) => setUrl({ pageSize: String(pageSize) })}
              loading={projects.loading}
              emptyTitle={searching ? "No matching projects" : "No projects"}
              emptyText={searching ? "No project name contains this text." : "No project is registered, or you have no access to one."}
            />
            {data.truncated && (
              <p className="text-sm text-muted-foreground">
                Task counts marked with + are minimums: there are too many tasks to count them all.
              </p>
            )}
          </div>
        )}
      </AsyncView>
    </Page>
  )
}
