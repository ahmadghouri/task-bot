import { LockIcon, RefreshCwIcon, SearchXIcon } from "lucide-react"
import { createBrowserRouter, Link } from "react-router"

import { PAGES, type AppPage } from "@/app/navigation"
import { Shell } from "@/app/shell"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { hasRole, useSession } from "@/hooks/use-session"

function OwnersOnly() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LockIcon />
        </EmptyMedia>
        <EmptyTitle>Only owners can see this page</EmptyTitle>
        <EmptyDescription>
          Ask an owner if you need this information.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}

function PageRoute({ page }: { page: AppPage }) {
  const { user } = useSession()
  if (page.ownerOnly && !hasRole(user, "owner")) return <OwnersOnly />
  return <page.component />
}

function NotFound() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <SearchXIcon />
        </EmptyMedia>
        <EmptyTitle>Page not found</EmptyTitle>
        <EmptyDescription>This address does not exist.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button asChild>
          <Link to="/">Go to overview</Link>
        </Button>
      </EmptyContent>
    </Empty>
  )
}

// A page that fails to load or to draw leaves the rest of the dashboard usable.
function PageCrash() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <RefreshCwIcon />
        </EmptyMedia>
        <EmptyTitle>This page could not be shown</EmptyTitle>
        <EmptyDescription>
          The dashboard may have been updated. Reload to try again.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button onClick={() => window.location.reload()}>Reload</Button>
      </EmptyContent>
    </Empty>
  )
}

export const router = createBrowserRouter([
  {
    element: <Shell />,
    errorElement: <PageCrash />,
    children: [
      ...PAGES.map((page) => ({
        path: page.path,
        element: <PageRoute page={page} />,
        errorElement: <PageCrash />,
      })),
      { path: "*", element: <NotFound /> },
    ],
  },
])
