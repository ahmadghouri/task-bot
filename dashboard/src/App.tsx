import { RouterProvider } from "react-router"

import { router } from "@/app/router"
import { LoginPage } from "@/components/login-page"
import { ErrorAlert } from "@/components/page"
import { useTheme } from "@/components/theme-provider"
import { Toaster } from "@/components/ui/sonner"
import { Spinner } from "@/components/ui/spinner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { SessionProvider, useAuth } from "@/hooks/use-session"

function Screen() {
  const { session, retry } = useAuth()
  switch (session.state) {
    case "loading":
      return (
        <div className="flex min-h-svh items-center justify-center">
          <Spinner aria-label="Loading" />
        </div>
      )
    case "error":
      return (
        <div className="mx-auto flex min-h-svh w-full max-w-md items-center p-6">
          <ErrorAlert error={session.error} onRetry={retry} />
        </div>
      )
    case "signed-out":
      return <LoginPage expired={session.expired} />
    case "signed-in":
      return <RouterProvider router={router} />
  }
}

export default function App() {
  const { theme } = useTheme()
  return (
    <TooltipProvider>
      <SessionProvider>
        <Screen />
      </SessionProvider>
      <Toaster theme={theme} />
    </TooltipProvider>
  )
}
