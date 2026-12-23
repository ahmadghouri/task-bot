import { z } from "zod"

import { ApiError } from "@/lib/api"

import { ROLES, type Role, type User, type UserPatch } from "./types"

export const ROLE_LABELS: Record<Role, string> = {
  viewer: "Viewer",
  member: "Member",
  owner: "Owner",
}

const MAX_PROJECTS = 200 // the limit of the API

export const userFormSchema = z.object({
  role: z.enum(ROLES),
  projects: z
    .array(z.string())
    .max(MAX_PROJECTS, `Choose at most ${MAX_PROJECTS} projects.`),
  enabled: z.boolean(),
})
export type UserFormValues = z.infer<typeof userFormSchema>

export const toFormValues = (user: User): UserFormValues => ({
  role: user.role,
  projects: user.projects.map((project) => project.id),
  enabled: !user.disabled,
})

// Only what differs, so a change another owner makes to the other fields is kept.
export function toPatch(user: User, values: UserFormValues): UserPatch {
  const before = new Set(user.projects.map((project) => project.id))
  const sameProjects =
    before.size === values.projects.length &&
    values.projects.every((id) => before.has(id))
  return {
    ...(values.role !== user.role && { role: values.role }),
    ...(!sameProjects && { projects: values.projects }),
    ...(values.enabled === user.disabled && { disabled: !values.enabled }),
  }
}

export const losesOwnAccess = (patch: UserPatch) =>
  patch.disabled === true ||
  (patch.role !== undefined && patch.role !== "owner")

export type Confirmation = {
  title: string
  consequences: string[]
  action: string
}

// null: the change can be saved without asking.
export function confirmationFor(
  user: User,
  patch: UserPatch,
  isSelf: boolean
): Confirmation | null {
  const disables = patch.disabled === true
  const newRole =
    user.role === "owner" && patch.role !== "owner" ? patch.role : undefined
  if (!disables && !newRole) return null

  const who = isSelf ? "You" : user.email
  const consequences: string[] = []
  if (disables)
    consequences.push(
      `${who} will be signed out everywhere and cannot sign in again until an owner enables the account.`
    )
  if (newRole)
    consequences.push(
      `${who} will become a ${newRole}, can no longer manage users, and will see only the allowed projects.`
    )
  if (isSelf)
    consequences.push(
      "This is your own account. You cannot undo this yourself; another owner has to."
    )

  const account = isSelf ? "your own account" : user.email
  if (disables && newRole)
    return {
      title: `Disable ${account} and remove the owner role?`,
      consequences,
      action: "Disable and remove role",
    }
  if (disables)
    return { title: `Disable ${account}?`, consequences, action: "Disable" }
  return {
    title: `Remove the owner role from ${account}?`,
    consequences,
    action: "Remove owner role",
  }
}

const ERRORS: Record<string, string> = {
  LAST_OWNER:
    "This is the last enabled owner. Make another user an owner first, then try again.",
  FORBIDDEN:
    "Only an enabled owner can change users. Your own access may have changed; reload the page.",
  CSRF_FAILED: "This page is out of date. Reload it and try again.",
  USER_NOT_FOUND: "This user no longer exists. Reload the page.",
  PROJECT_NOT_FOUND:
    "One of the chosen projects no longer exists. Remove it and try again.",
}

export function saveErrorText(error: unknown) {
  const code = error instanceof ApiError ? error.code : undefined
  return (
    (code && ERRORS[code]) ||
    `The change could not be saved${code ? ` (${code})` : ""}. Try again.`
  )
}
