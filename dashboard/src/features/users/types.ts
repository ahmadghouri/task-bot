export const ROLES = ["viewer", "member", "owner"] as const
export type Role = (typeof ROLES)[number]

export type User = {
  id: string
  email: string
  role: Role
  disabled: boolean
  projects: { id: string; name: string | null }[]
  created_at: string | null
}

export type UserList = {
  items: User[]
  total: number
  page: number
  pageSize: number
}

export type UserPatch = {
  role?: Role
  projects?: string[]
  disabled?: boolean
}

export type UserUpdate = { user: User; changed: (keyof UserPatch)[] }
