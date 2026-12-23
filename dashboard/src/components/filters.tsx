import * as React from "react"
import { CalendarIcon, SearchIcon, XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { formatDate } from "@/lib/format"

export function FilterBar({
  onReset,
  active,
  children,
}: {
  onReset: () => void
  active: boolean
  children: React.ReactNode
}) {
  return (
    <div
      role="group"
      aria-label="Filters"
      className="flex flex-wrap items-center gap-2"
    >
      {children}
      {active && (
        <Button variant="ghost" onClick={onReset}>
          <XIcon data-icon="inline-start" />
          Reset
        </Button>
      )}
    </div>
  )
}

const TYPING_MS = 300

// Reports the text once typing pauses.
export function SearchFilter({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  const [text, setText] = React.useState(value)
  const [reported, setReported] = React.useState(value)
  const [seen, setSeen] = React.useState(value)
  if (value !== seen) {
    setSeen(value)
    // Changed from outside (reset, back button), not the echo of our own report.
    if (value !== reported) {
      setReported(value)
      setText(value)
    }
  }

  const report = React.useEffectEvent((next: string) => {
    setReported(next)
    onChange(next)
  })
  React.useEffect(() => {
    const next = text.trim()
    if (next === reported) return
    const timer = setTimeout(() => report(next), TYPING_MS)
    return () => clearTimeout(timer)
  }, [text, reported])

  return (
    <InputGroup className="w-full sm:w-64">
      <InputGroupAddon>
        <SearchIcon />
      </InputGroupAddon>
      <InputGroupInput
        type="search"
        aria-label={label}
        placeholder={label}
        maxLength={100}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
    </InputGroup>
  )
}

export type FilterOption = { value: string; label: string }

// Radix Select has no empty value, so "all" travels under this name and leaves as "".
const ALL = "__all__"

export function SelectFilter({
  label,
  value,
  options,
  onChange,
  allLabel = "All",
}: {
  label: string
  value: string
  options: FilterOption[]
  onChange: (value: string) => void
  allLabel?: string | null // null: there is no "all"
}) {
  // A value from an old link that is not offered any more stays visible instead of looking like "all".
  const known = !value || options.some((option) => option.value === value)
  const shown = known ? options : [{ value, label: value }, ...options]
  return (
    <Select
      value={value || (allLabel === null ? "" : ALL)}
      onValueChange={(next) => onChange(next === ALL ? "" : next)}
    >
      <SelectTrigger aria-label={label}>
        <span className="text-muted-foreground">{label}</span>
        <SelectValue placeholder="Choose" />
      </SelectTrigger>
      <SelectContent>
        {allLabel !== null && <SelectItem value={ALL}>{allLabel}</SelectItem>}
        {shown.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export type DateRange = { from: string; to: string } // YYYY-MM-DD or ""

// Calendar days without a time zone: "2026-01-31" is that day for everybody.
const toDate = (day: string) => {
  const [y, m, d] = day.split("-").map(Number)
  const date = new Date(y, m - 1, d)
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(date.getTime())
    ? date
    : undefined
}
const toDay = (date: Date | undefined) =>
  date
    ? [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0"),
      ].join("-")
    : ""

function rangeLabel(from: string, to: string) {
  if (from && to)
    return from === to
      ? formatDate(from)
      : `${formatDate(from)} – ${formatDate(to)}`
  if (from) return `From ${formatDate(from)}`
  if (to) return `Until ${formatDate(to)}`
  return "Dates"
}

export function DateRangeFilter({
  from,
  to,
  onChange,
}: DateRange & { onChange: (range: DateRange) => void }) {
  const today = new Date()
  const start = toDate(from)
  const end = toDate(to)
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">
          <CalendarIcon data-icon="inline-start" />
          <span className="sr-only">Date range:</span>
          {rangeLabel(start ? from : "", end ? to : "")}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="range"
          defaultMonth={end ?? start ?? today}
          selected={start || end ? { from: start ?? end, to: end } : undefined}
          onSelect={(range) =>
            onChange({ from: toDay(range?.from), to: toDay(range?.to) })
          }
          disabled={{ after: today }}
        />
      </PopoverContent>
    </Popover>
  )
}
