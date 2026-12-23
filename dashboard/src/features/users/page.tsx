import { useMemo, useState } from "react"
import { LockIcon, TerminalIcon } from "lucide-react"

import { DataTable } from "@/components/data-table"
import { AsyncView, Page } from "@/components/page"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { useApi } from "@/hooks/use-api"
import { useSession } from "@/hooks/use-session"
import { useUrlState } from "@/hooks/use-url-state"

import { userColumns } from "./columns"
import { EditUserDialog } from "./edit-user-dialog"
import type { User, UserList } from "./types"

function NewUserHelp() {
  return (
    <Alert>
      <TerminalIcon />
      <AlertTitle>Add a user or reset a password</AlertTitle>
      <AlertDescription>
        <p>
          For safety this works only on the computer that runs Task Bot. In the
          Task Bot folder, run this command; it asks for the password:
        </p>
        <code className="break-all">
          npm run dashboard:user -- name@example.com --role viewer
        </code>
        <p>
          Then choose the allowed projects here. For an existing user, leave out
          --role to set a new password.
        </p>
      </AlertDescription>
    </Alert>
  )
}

function OwnersOnly() {
  return (
    <Alert>
      <LockIcon />
      <AlertTitle>Owners only</AlertTitle>
      <AlertDescription>
        Only an enabled owner can see and change users. Ask an owner if you need
        different access.
      </AlertDescription>
    </Alert>
  )
}

export function UsersPage() {
  const { user: self } = useSession()
  const [query, setQuery] = useUrlState({ page: "1", pageSize: "20" })
  const [editing, setEditing] = useState<User | null>(null)
  const isOwner = self.role === "owner"
  const users = useApi<UserList>(isOwner ? "/api/users" : null, query)
  const columns = useMemo(() => userColumns(self.id, setEditing), [self.id])

  if (!isOwner || users.error?.code === "FORBIDDEN")
    return (
      <Page title="Users">
        <OwnersOnly />
      </Page>
    )

  return (
    <Page
      title="Users"
      description="Who can sign in, and which projects they see."
    >
      <div className="flex flex-col gap-4">
        <NewUserHelp />
        <AsyncView state={users} emptyTitle="No users">
          {(data) => (
            <DataTable
              columns={columns}
              rows={data.items}
              rowKey={(user) => user.id}
              total={data.total}
              page={data.page}
              pageSize={data.pageSize}
              onPageChange={(page) => setQuery({ page: String(page) })}
              onPageSizeChange={(size) => setQuery({ pageSize: String(size) })}
              loading={users.loading}
              emptyTitle="No users on this page"
            />
          )}
        </AsyncView>
      </div>
      {editing && (
        <EditUserDialog
          key={editing.id}
          user={editing}
          isSelf={editing.id === self.id}
          onClose={() => setEditing(null)}
          onSaved={users.reload}
        />
      )}
    </Page>
  )
}
