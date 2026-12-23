import * as React from "react"
import {
  tableFeatures,
  useTable,
  type ColumnDef as TanStackColumnDef,
  type RowData,
} from "@tanstack/react-table"
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
} from "lucide-react"

import { EmptyState } from "@/components/page"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatNumber, formatTotal } from "@/lib/format"

// The server filters, sorts and pages, so the table needs no feature of its own.
const features = tableFeatures({})

// `className` is for layout, such as "hidden md:table-cell" or "text-right".
export type { RowData }

export type ColumnDef<T extends RowData> = TanStackColumnDef<
  typeof features,
  T
> & { className?: string }

const PAGE_SIZES = [10, 20, 50, 100]
const SKELETON_ROWS = 5

export type DataTableProps<T extends RowData> = {
  columns: ColumnDef<T>[]
  rows: T[]
  rowKey: (row: T) => string
  total: number
  page: number
  pageSize: number
  onPageChange: (page: number) => void
  onPageSizeChange?: (pageSize: number) => void
  loading?: boolean
  truncated?: boolean // the total stopped at a limit
  emptyTitle?: string
  emptyText?: React.ReactNode
}

export function DataTable<T extends RowData>({
  columns,
  rows,
  rowKey,
  loading = false,
  emptyTitle,
  emptyText,
  ...paging
}: DataTableProps<T>) {
  const table = useTable({ features, data: rows, columns, getRowId: rowKey })
  const classOf = (column: { columnDef: object }) =>
    (column.columnDef as { className?: string }).className

  if (!loading && !rows.length && paging.page === 1)
    return <EmptyState title={emptyTitle} text={emptyText} />

  return (
    <div className="flex min-w-0 flex-col gap-4" aria-busy={loading}>
      <div className="overflow-hidden rounded-md border">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => (
                  <TableHead key={header.id} className={classOf(header.column)}>
                    {!header.isPlaceholder && (
                      <table.FlexRender header={header} />
                    )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody className={loading && rows.length ? "opacity-60" : ""}>
            {table.getRowModel().rows.map((row) => (
              <TableRow key={row.id}>
                {row.getAllCells().map((cell) => (
                  <TableCell key={cell.id} className={classOf(cell.column)}>
                    <table.FlexRender cell={cell} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
            {!rows.length &&
              (loading ? (
                Array.from({ length: SKELETON_ROWS }, (_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={columns.length}>
                      <Skeleton className="h-5 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell
                    colSpan={columns.length}
                    className="h-24 text-center"
                  >
                    This page has no rows.
                  </TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>
      </div>
      <Pager {...paging} rowCount={rows.length} />
    </div>
  )
}

function Pager({
  total,
  page,
  pageSize,
  rowCount,
  truncated,
  onPageChange,
  onPageSizeChange,
}: Pick<
  DataTableProps<RowData>,
  | "total"
  | "page"
  | "pageSize"
  | "truncated"
  | "onPageChange"
  | "onPageSizeChange"
> & { rowCount: number }) {
  const sizeId = React.useId()
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const first = (page - 1) * pageSize + 1
  const buttons = [
    { label: "First page", icon: ChevronsLeftIcon, to: 1, off: page <= 1 },
    {
      label: "Previous page",
      icon: ChevronLeftIcon,
      to: Math.min(page - 1, pages),
      off: page <= 1,
    },
    {
      label: "Next page",
      icon: ChevronRightIcon,
      to: page + 1,
      off: page >= pages,
    },
    {
      label: "Last page",
      icon: ChevronsRightIcon,
      to: pages,
      off: page >= pages,
    },
  ]

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 text-sm">
      <p className="text-muted-foreground" aria-live="polite">
        {rowCount
          ? `${formatNumber(first)}–${formatNumber(first + rowCount - 1)} of ${formatTotal(total, truncated)}`
          : `${formatTotal(total, truncated)} in total`}
      </p>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        {onPageSizeChange && (
          <div className="flex items-center gap-2">
            <span id={sizeId}>Rows</span>
            <Select
              value={String(pageSize)}
              onValueChange={(value) => onPageSizeChange(Number(value))}
            >
              <SelectTrigger size="sm" aria-labelledby={sizeId}>
                <SelectValue>{pageSize}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {PAGE_SIZES.map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="flex items-center gap-2">
          <span>
            Page {formatNumber(page)} of {formatTotal(pages, truncated)}
          </span>
          {buttons.map(({ label, icon: Icon, to, off }) => (
            <Button
              key={label}
              variant="outline"
              size="icon-sm"
              aria-label={label}
              disabled={off}
              onClick={() => onPageChange(to)}
            >
              <Icon />
            </Button>
          ))}
        </div>
      </div>
    </div>
  )
}
