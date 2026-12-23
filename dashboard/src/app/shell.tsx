import * as React from "react"
import { Link, Outlet, useLocation } from "react-router"

import { findSection } from "@/app/navigation"
import { AppSidebar } from "@/components/app-sidebar"
import { CommandPalette } from "@/components/command-palette"
import { ModeToggle } from "@/components/mode-toggle"
import { LoadingState } from "@/components/page"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Separator } from "@/components/ui/separator"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { ProjectProvider, useProjectHref } from "@/hooks/use-project"

function Breadcrumbs() {
  const { section, below } = findSection(useLocation().pathname)
  const href = useProjectHref()
  if (!section) return null
  return (
    <Breadcrumb>
      <BreadcrumbList>
        {below && (
          <>
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <Link to={href(section.path)}>{section.title}</Link>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
          </>
        )}
        <BreadcrumbItem>
          <BreadcrumbPage>{(below ?? section).title}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  )
}

// The sidebar component stores its state in this cookie but leaves reading it to the app.
const wasOpen = () => !document.cookie.includes("sidebar_state=false")

export function Shell() {
  return (
    <ProjectProvider>
      <SidebarProvider defaultOpen={wasOpen()}>
        <AppSidebar />
        <SidebarInset className="min-w-0">
          <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
            <SidebarTrigger className="-ml-1" />
            <Separator
              orientation="vertical"
              className="mr-2 data-vertical:h-4 data-vertical:self-auto"
            />
            <Breadcrumbs />
            <div className="ml-auto flex items-center gap-2">
              <CommandPalette />
              <ModeToggle />
            </div>
          </header>
          <div className="flex min-w-0 flex-1 flex-col p-4 md:p-6">
            <React.Suspense fallback={<LoadingState />}>
              <Outlet />
            </React.Suspense>
          </div>
        </SidebarInset>
      </SidebarProvider>
    </ProjectProvider>
  )
}
