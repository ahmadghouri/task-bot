// Every page of the dashboard: its address, menu entry and code. Pages load only when they are opened.
import * as React from "react"
import {
  ActivityIcon,
  BotIcon,
  ChartColumnIcon,
  FileTextIcon,
  FlaskConicalIcon,
  FolderGit2Icon,
  GitPullRequestIcon,
  LayoutDashboardIcon,
  ListTodoIcon,
  PlugIcon,
  ScrollTextIcon,
  SquareKanbanIcon,
  TriangleAlertIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react"

type PageModule = Record<string, React.ComponentType>
const page = (load: () => Promise<PageModule>, name: string) =>
  React.lazy(async () => ({ default: (await load())[name] }))

export type AppPage = {
  path: string
  title: string
  group?: string // no group = not in the menu
  icon: LucideIcon
  ownerOnly?: boolean
  component: React.ComponentType
}

export const PAGES: AppPage[] = [
  {
    path: "/",
    title: "Overview",
    group: "Work",
    icon: LayoutDashboardIcon,
    component: page(() => import("@/features/overview/page"), "OverviewPage"),
  },
  {
    path: "/projects",
    title: "Projects",
    group: "Work",
    icon: FolderGit2Icon,
    component: page(() => import("@/features/projects/page"), "ProjectsPage"),
  },
  {
    path: "/projects/:id",
    title: "Project",
    icon: FolderGit2Icon,
    component: page(() => import("@/features/projects/page"), "ProjectPage"),
  },
  {
    path: "/tasks",
    title: "Tasks",
    group: "Work",
    icon: ListTodoIcon,
    component: page(() => import("@/features/tasks/page"), "TasksPage"),
  },
  {
    path: "/tasks/:id",
    title: "Task",
    icon: ListTodoIcon,
    component: page(() => import("@/features/task-detail/page"), "TaskPage"),
  },
  {
    path: "/board",
    title: "Board",
    group: "Work",
    icon: SquareKanbanIcon,
    component: page(() => import("@/features/board/page"), "BoardPage"),
  },
  {
    path: "/pulls",
    title: "Issues and PRs",
    group: "Work",
    icon: GitPullRequestIcon,
    component: page(() => import("@/features/pulls/page"), "PullsPage"),
  },
  {
    path: "/test-reports",
    title: "Test reports",
    group: "Insights",
    icon: FlaskConicalIcon,
    component: page(
      () => import("@/features/test-reports/page"),
      "TestReportsPage"
    ),
  },
  {
    path: "/analytics",
    title: "Analytics",
    group: "Insights",
    icon: ChartColumnIcon,
    component: page(() => import("@/features/analytics/page"), "AnalyticsPage"),
  },
  {
    path: "/agents",
    title: "Agent activity",
    group: "Insights",
    icon: BotIcon,
    component: page(() => import("@/features/agents/page"), "AgentsPage"),
  },
  {
    path: "/errors",
    title: "Errors",
    group: "Insights",
    icon: TriangleAlertIcon,
    component: page(() => import("@/features/errors/page"), "ErrorsPage"),
  },
  {
    path: "/reports",
    title: "Reports",
    group: "Insights",
    icon: FileTextIcon,
    component: page(() => import("@/features/reports/page"), "ReportsPage"),
  },
  {
    path: "/integrations",
    title: "Integrations",
    group: "Administration",
    icon: PlugIcon,
    ownerOnly: true,
    component: page(
      () => import("@/features/integrations/page"),
      "IntegrationsPage"
    ),
  },
  {
    path: "/users",
    title: "Users",
    group: "Administration",
    icon: UsersIcon,
    ownerOnly: true,
    component: page(() => import("@/features/users/page"), "UsersPage"),
  },
  {
    path: "/audit",
    title: "Audit log",
    group: "Administration",
    icon: ScrollTextIcon,
    ownerOnly: true,
    component: page(() => import("@/features/audit/page"), "AuditPage"),
  },
]

export const BRAND_ICON = ActivityIcon

// The menu entry of an address, and whether the address is a page below it ("/tasks/42").
export function findSection(pathname: string) {
  const root = `/${pathname.split("/")[1]}`
  const section = PAGES.find((p) => p.path === root)
  const below = PAGES.find((p) => p.path === `${root}/:id`)
  return { section, below: pathname.length > root.length ? below : undefined }
}

// [group, its pages], without the pages this user may not open
export function menuFor(isOwner: boolean) {
  const visible = PAGES.filter((p) => p.group && (isOwner || !p.ownerOnly))
  const groups = [...new Set(visible.map((p) => p.group as string))]
  return groups.map((group) => ({
    group,
    pages: visible.filter((p) => p.group === group),
  }))
}
