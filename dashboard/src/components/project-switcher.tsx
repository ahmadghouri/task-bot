import { ChevronsUpDownIcon } from "lucide-react"

import { BRAND_ICON as BrandIcon } from "@/app/navigation"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import { useProject } from "@/hooks/use-project"

const ALL = "all"

export function ProjectSwitcher() {
  const { isMobile } = useSidebar()
  const { projectId, projects, setProjectId } = useProject()
  const selected = projects.find((project) => project.id === projectId)
  const name = projectId
    ? (selected?.name ?? "Selected project")
    : "All projects"

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            >
              <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                <BrandIcon className="size-4" />
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">Task Bot</span>
                <span className="truncate text-xs">
                  <span className="sr-only">Project: </span>
                  {name}
                </span>
              </div>
              <ChevronsUpDownIcon className="ml-auto" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="max-h-96 min-w-56"
            align="start"
            side={isMobile ? "bottom" : "right"}
            sideOffset={4}
          >
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              Show project
            </DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={projectId ?? ALL}
              onValueChange={(id) => setProjectId(id === ALL ? undefined : id)}
            >
              <DropdownMenuRadioItem value={ALL}>
                All projects
              </DropdownMenuRadioItem>
              {projects.map((project) => (
                <DropdownMenuRadioItem key={project.id} value={project.id}>
                  {project.name}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
