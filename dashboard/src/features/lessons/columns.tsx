import type { ColumnDef } from "@/components/data-table"
import { ProjectLink } from "@/components/links"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { formatNumber, formatRelative } from "@/lib/format"

import type { LessonRow } from "./types"
import { kindLabel } from "./use-lessons"

export const lessonColumns = (
  onOpen: (lesson: LessonRow) => void
): ColumnDef<LessonRow>[] => [
  {
    id: "text",
    header: "Lesson",
    className: "whitespace-normal",
    cell: ({ row: { original: lesson } }) => (
      <Button
        variant="link"
        className="h-auto max-w-prose justify-start p-0 text-left whitespace-normal"
        onClick={() => onOpen(lesson)}
      >
        <span className="line-clamp-3 min-w-0 wrap-anywhere">
          <span className="text-muted-foreground">L{lesson.number}</span>{" "}
          {lesson.text}
        </span>
      </Button>
    ),
  },
  {
    id: "kind",
    header: "Learned from",
    className: "hidden md:table-cell",
    cell: ({ row }) => (
      <Badge variant="outline">{kindLabel(row.original.kind)}</Badge>
    ),
  },
  {
    id: "repeats",
    header: "Tasks",
    className: "text-right",
    cell: ({ row }) => formatNumber(row.original.repeats),
  },
  {
    id: "project",
    header: "Project",
    className: "hidden lg:table-cell",
    cell: ({ row }) => <ProjectLink project={row.original.project} />,
  },
  {
    id: "lastSeenAt",
    header: "Last seen",
    className: "hidden sm:table-cell",
    cell: ({ row }) => formatRelative(row.original.lastSeenAt),
  },
]
