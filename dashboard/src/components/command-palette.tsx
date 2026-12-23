import * as React from "react"
import { FolderGit2Icon, SearchIcon } from "lucide-react"
import { useNavigate } from "react-router"

import { menuFor } from "@/app/navigation"
import { Button } from "@/components/ui/button"
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { useProject, useProjectHref } from "@/hooks/use-project"
import { hasRole, useSession } from "@/hooks/use-session"

// Ctrl+K / Cmd+K: jump to a page or choose a project.
export function CommandPalette() {
  const [open, setOpen] = React.useState(false)
  const navigate = useNavigate()
  const href = useProjectHref()
  const { user } = useSession()
  const { projects, setProjectId } = useProject()

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.metaKey || e.ctrlKey)) return
      e.preventDefault()
      setOpen((old) => !old)
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [])

  const run = (action: () => void) => () => {
    setOpen(false)
    action()
  }

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Search pages and projects (Ctrl+K)"
        onClick={() => setOpen(true)}
      >
        <SearchIcon />
      </Button>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Go to"
        description="Search pages and projects"
      >
        <Command>
          <CommandInput placeholder="Search pages and projects" />
          <CommandList>
            <CommandEmpty>No results.</CommandEmpty>
            {menuFor(hasRole(user, "owner")).map(({ group, pages }) => (
              <CommandGroup key={group} heading={group}>
                {pages.map((page) => (
                  <CommandItem
                    key={page.path}
                    value={page.title}
                    onSelect={run(() => void navigate(href(page.path)))}
                  >
                    <page.icon />
                    {page.title}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
            {projects.length > 0 && (
              <CommandGroup heading="Show project">
                {projects.map((project) => (
                  <CommandItem
                    key={project.id}
                    value={`project ${project.name} ${project.id}`}
                    onSelect={run(() => setProjectId(project.id))}
                  >
                    <FolderGit2Icon />
                    {project.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  )
}
