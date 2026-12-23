import { BRAND_ICON as BrandIcon } from "@/app/navigation"
import { LoginForm } from "@/components/login-form"

// shadcn block login-03
export function LoginPage({ expired }: { expired: boolean }) {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted p-6 md:p-10">
      <title>Sign in · Task Bot</title>
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex items-center gap-2 self-center font-medium">
          <div className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <BrandIcon className="size-4" />
          </div>
          Task Bot
        </div>
        <LoginForm expired={expired} />
      </div>
    </main>
  )
}
