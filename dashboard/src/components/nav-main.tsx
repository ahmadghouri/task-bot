import * as React from "react"
import { ChevronRightIcon } from "lucide-react"
import { Link, useLocation } from "react-router"

import { findSection, menuFor, MORE, type AppPage } from "@/app/navigation"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import { useProjectHref } from "@/hooks/use-project"
import { hasRole, useSession } from "@/hooks/use-session"

function Pages({ pages, current }: { pages: AppPage[]; current?: AppPage }) {
  const { setOpenMobile } = useSidebar()
  const href = useProjectHref()
  return (
    <SidebarMenu>
      {pages.map((page) => (
        <SidebarMenuItem key={page.path}>
          <SidebarMenuButton
            asChild
            tooltip={page.title}
            isActive={page === current}
          >
            <Link
              to={href(page.path)}
              aria-current={page === current ? "page" : undefined}
              onClick={() => setOpenMobile(false)}
            >
              <page.icon />
              <span>{page.title}</span>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  )
}

function MoreGroup({
  pages,
  current,
}: {
  pages: AppPage[]
  current?: AppPage
}) {
  const [open, setOpen] = React.useState(false)
  // The page that is open stays visible in the menu.
  const holdsCurrent = pages.some((page) => page === current)
  return (
    <Collapsible
      open={open || holdsCurrent}
      onOpenChange={setOpen}
      className="group/more"
    >
      <SidebarGroup>
        <SidebarGroupLabel asChild>
          <CollapsibleTrigger>
            {MORE}
            <ChevronRightIcon className="ml-auto transition-transform group-data-[state=open]/more:rotate-90" />
          </CollapsibleTrigger>
        </SidebarGroupLabel>
        <CollapsibleContent>
          <Pages pages={pages} current={current} />
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  )
}

export function NavMain() {
  const { user } = useSession()
  const { section } = findSection(useLocation().pathname)
  return (
    <nav aria-label="Main">
      {menuFor(hasRole(user, "owner")).map(({ group, pages }) =>
        group === MORE ? (
          <MoreGroup key={group} pages={pages} current={section} />
        ) : (
          <SidebarGroup key={group}>
            <SidebarGroupLabel>{group}</SidebarGroupLabel>
            <Pages pages={pages} current={section} />
          </SidebarGroup>
        )
      )}
    </nav>
  )
}
