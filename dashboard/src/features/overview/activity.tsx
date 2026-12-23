import { DataTable } from "@/components/data-table"
import { AsyncView } from "@/components/page"
import { useApi } from "@/hooks/use-api"
import { useProject } from "@/hooks/use-project"
import { useUrlState } from "@/hooks/use-url-state"

import { activityColumns } from "./activity-columns"
import { positiveInt } from "./overview-data"
import type { ActivityPage } from "./types"

export function Activity() {
  const { projectId } = useProject()
  const [url, setUrl] = useUrlState({ page: "1", pageSize: "20" })
  const page = positiveInt(url.page, 1)
  const pageSize = positiveInt(url.pageSize, 20)
  const activity = useApi<ActivityPage>("/api/activity", { project: projectId, page, pageSize })

  return (
    <section aria-labelledby="activity-title" className="flex flex-col gap-4">
      <h2 id="activity-title" className="text-lg font-semibold">
        Recent activity
      </h2>
      <AsyncView state={activity} emptyTitle="No activity yet">
        {(data) => (
          <DataTable
            columns={activityColumns}
            rows={data.items}
            rowKey={(event) => event.id}
            total={data.total}
            page={page}
            pageSize={pageSize}
            onPageChange={(next) => setUrl({ page: String(next) })}
            onPageSizeChange={(next) => setUrl({ pageSize: String(next) })}
            loading={activity.loading}
            truncated={data.truncated}
            emptyTitle="No activity"
            emptyText={data.total > 0 ? "This page is past the end of the list." : "Changes to tasks will be listed here."}
          />
        )}
      </AsyncView>
    </section>
  )
}
