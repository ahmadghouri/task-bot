// Every page of the dashboard: its address, menu entry and code. Pages load only when they are opened.
import * as React from "react"
import {
  ActivityIcon,
  BotIcon,
  BugIcon,
  ChartColumnIcon,
  FileTextIcon,
  FlaskConicalIcon,
  FolderGit2Icon,
  GitPullRequestIcon,
  HouseIcon,
  LightbulbIcon,
  ListTodoIcon,
  SettingsIcon,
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

// Pages for a closer look. The menu keeps them closed until they are needed.
export const MORE = "More"

export const PAGES: AppPage[] = [
  {
    path: "/",
    title: "Home",
    group: "Main",
    icon: HouseIcon,
    component: page(() => import("@/features/overview/page"), "OverviewPage"),
  },
  {
    path: "/tasks",
    title: "Tasks",
    group: "Main",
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
    group: "Main",
    icon: SquareKanbanIcon,
    component: page(() => import("@/features/board/page"), "BoardPage"),
  },
  {
    path: "/incidents",
    title: "Incidents",
    group: "Main",
    icon: BugIcon,
    component: page(() => import("@/features/incidents/page"), "IncidentsPage"),
  },
  {
    path: "/incidents/:id",
    title: "Incident",
    icon: BugIcon,
    component: page(
      () => import("@/features/incidents/incident-page"),
      "IncidentPage"
    ),
  },
  {
    path: "/projects",
    title: "Projects",
    group: "Main",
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
    path: "/lessons",
    title: "Lessons",
    group: "Main",
    icon: LightbulbIcon,
    ownerOnly: true,
    component: page(() => import("@/features/lessons/page"), "LessonsPage"),
  },
  {
    path: "/integrations",
    title: "Discord and settings",
    group: "Settings",
    icon: SettingsIcon,
    ownerOnly: true,
    component: page(
      () => import("@/features/integrations/page"),
      "IntegrationsPage"
    ),
  },
  {
    path: "/users",
    title: "Users",
    group: "Settings",
    icon: UsersIcon,
    ownerOnly: true,
    component: page(() => import("@/features/users/page"), "UsersPage"),
  },
  {
    path: "/pulls",
    title: "Issues and PRs",
    group: MORE,
    icon: GitPullRequestIcon,
    component: page(() => import("@/features/pulls/page"), "PullsPage"),
  },
  {
    path: "/test-reports",
    title: "Test results",
    group: MORE,
    icon: FlaskConicalIcon,
    component: page(
      () => import("@/features/test-reports/page"),
      "TestReportsPage"
    ),
  },
  {
    path: "/reports",
    title: "Reports",
    group: MORE,
    icon: FileTextIcon,
    component: page(() => import("@/features/reports/page"), "ReportsPage"),
  },
  {
    path: "/analytics",
    title: "Charts",
    group: MORE,
    icon: ChartColumnIcon,
    component: page(() => import("@/features/analytics/page"), "AnalyticsPage"),
  },
  {
    path: "/agents",
    title: "Agent activity",
    group: MORE,
    icon: BotIcon,
    component: page(() => import("@/features/agents/page"), "AgentsPage"),
  },
  {
    path: "/errors",
    title: "Errors",
    group: MORE,
    icon: TriangleAlertIcon,
    component: page(() => import("@/features/errors/page"), "ErrorsPage"),
  },
  {
    path: "/audit",
    title: "Audit log",
    group: MORE,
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
