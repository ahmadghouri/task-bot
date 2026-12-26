import type { ColumnDef } from "@/components/data-table"
import { ProjectLink, TaskLink } from "@/components/links"
import { CiBadge, ReviewBadge, StatusBadge } from "@/components/status"
import { PreviewCell } from "@/features/previews/preview-cell"
import { formatDateTime } from "@/lib/format"
import { GithubLink } from "./github-link"
import { StateBadge } from "./state-badge"
import type { IssueRow, PullRequestRow } from "./types"

const none = <span className="text-muted-foreground">—</span>

function Title({ title, detail }: { title: string | null; detail?: string | null }) {
  return (
    <div className="min-w-48 max-w-md whitespace-normal break-words">
      <div>{title ?? none}</div>
      {detail && <div className="text-muted-foreground">{detail}</div>}
    </div>
  )
}

// Columns that both tables end with. The project is left out when one is selected in the sidebar.
function sharedColumns<T extends PullRequestRow | IssueRow>(showProject: boolean): ColumnDef<T>[] {
  const project: ColumnDef<T> = {
    id: "project",
    header: "Project",
    cell: ({ row }) => (row.original.project ? <ProjectLink project={row.original.project} /> : none),
  }
  return [
    {
      id: "task",
      header: "Task",
      cell: ({ row }) => (
        <div className="flex flex-wrap items-center gap-2">
          <TaskLink task={{ id: row.original.task.id, number: row.original.task.number }} />
          <StatusBadge status={row.original.task.status} />
        </div>
      ),
    },
    ...(showProject ? [project] : []),
    { id: "recorded", header: "Last recorded", cell: ({ row }) => formatDateTime(row.original.recorded_at) },
  ]
}

const branches = (pr: PullRequestRow) => (pr.branch && pr.base ? `${pr.branch} into ${pr.base}` : pr.branch)

export const pullRequestColumns = (showProject: boolean, showPreview: boolean): ColumnDef<PullRequestRow>[] => [
  { id: "number", header: "PR", cell: ({ row }) => <GithubLink kind="Pull request" item={row.original} /> },
  { id: "title", header: "Title", cell: ({ row }) => <Title title={row.original.title} detail={branches(row.original)} /> },
  { id: "state", header: "State", cell: ({ row }) => <StateBadge item={row.original} /> },
  { id: "review", header: "Review", cell: ({ row }) => <ReviewBadge review={row.original.review} /> },
  { id: "ci", header: "CI", cell: ({ row }) => <CiBadge state={row.original.ci?.state ?? null} /> },
  ...(showPreview ? [{ id: "preview", header: "Preview", cell: ({ row }) => <PreviewCell task={row.original.task} /> } satisfies ColumnDef<PullRequestRow>] : []),
  { id: "issue", header: "Issue", cell: ({ row }) => <GithubLink kind="Issue" item={row.original.issue} /> },
  ...sharedColumns<PullRequestRow>(showProject),
]

export const issueColumns = (showProject: boolean): ColumnDef<IssueRow>[] => [
  { id: "number", header: "Issue", cell: ({ row }) => <GithubLink kind="Issue" item={row.original} /> },
  { id: "title", header: "Title", cell: ({ row }) => <Title title={row.original.title} /> },
  { id: "state", header: "State", cell: ({ row }) => <StateBadge item={row.original} /> },
  { id: "pull_request", header: "PR", cell: ({ row }) => <GithubLink kind="Pull request" item={row.original.pull_request} /> },
  ...sharedColumns<IssueRow>(showProject),
]
