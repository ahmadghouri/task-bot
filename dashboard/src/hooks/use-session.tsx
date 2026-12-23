import * as React from "react"

import { api, ApiError, setCsrfToken, setSignedOutHandler } from "@/lib/api"

export type Role = "viewer" | "member" | "owner"
export type User = { id: string; email: string; role: Role }
type SessionBody = { user: User; csrf: string }

const ROLES: Role[] = ["viewer", "member", "owner"]
// Only hides what would be refused anyway: the server checks the role of every request.
export const hasRole = (user: User, role: Role) =>
  ROLES.indexOf(user.role) >= ROLES.indexOf(role)

type Session =
  | { state: "loading" }
  | { state: "signed-out"; expired: boolean }
  | { state: "error"; error: ApiError }
  | { state: "signed-in"; user: User }

type SessionContextValue = {
  session: Session
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  retry: () => void
}

const SessionContext = React.createContext<SessionContextValue | null>(null)

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = React.useState<Session>({ state: "loading" })

  const accept = React.useCallback((body: SessionBody) => {
    setCsrfToken(body.csrf)
    setSession({ state: "signed-in", user: body.user })
  }, [])

  const load = React.useCallback(
    () =>
      api.get<SessionBody>("/api/session").then(accept, (error: ApiError) => {
        if (error.status !== 401) setSession({ state: "error", error })
      }),
    [accept]
  )

  React.useEffect(() => {
    setSignedOutHandler(() => {
      setCsrfToken("")
      setSession((old) => ({
        state: "signed-out",
        expired: old.state === "signed-in",
      }))
    })
    void load()
  }, [load])

  const value = React.useMemo<SessionContextValue>(
    () => ({
      session,
      signIn: async (email, password) =>
        accept(await api.post<SessionBody>("/api/login", { email, password })),
      signOut: async () => {
        await api.post("/api/logout")
        setCsrfToken("")
        setSession({ state: "signed-out", expired: false })
      },
      retry: () => {
        setSession({ state: "loading" })
        void load()
      },
    }),
    [session, accept, load]
  )

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  )
}

export function useAuth() {
  const context = React.useContext(SessionContext)
  if (!context) throw new Error("useAuth needs a SessionProvider")
  return context
}

// For pages: they are only shown to a signed-in user.
export function useSession() {
  const { session } = useAuth()
  if (session.state !== "signed-in") throw new Error("Not signed in")
  return { user: session.user }
}
