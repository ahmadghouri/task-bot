import { Link, useLocation } from "react-router"

import { findSection, menuFor } from "@/app/navigation"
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

export function NavMain() {
  const { user } = useSession()
  const { section } = findSection(useLocation().pathname)
  const { setOpenMobile } = useSidebar()
  const href = useProjectHref()
  return (
    <nav aria-label="Main">
      {menuFor(hasRole(user, "owner")).map(({ group, pages }) => (
        <SidebarGroup key={group}>
          <SidebarGroupLabel>{group}</SidebarGroupLabel>
          <SidebarMenu>
            {pages.map((page) => (
              <SidebarMenuItem key={page.path}>
                <SidebarMenuButton
                  asChild
                  tooltip={page.title}
                  isActive={page === section}
                >
                  <Link
                    to={href(page.path)}
                    aria-current={page === section ? "page" : undefined}
                    onClick={() => setOpenMobile(false)}
                  >
                    <page.icon />
                    <span>{page.title}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
      ))}
    </nav>
  )
}
